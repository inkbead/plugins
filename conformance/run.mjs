#!/usr/bin/env node
// Plays the cases and the vectors against the app, over its socket and over HTTP, and against the cloud. Every answer is
// also held against open/schema/openapi.yaml, so what the file promises is what the servers say.
//   INKBEAD_APP=<debug build with a test mode> INKBEAD_CLOUD=<backend folder> node conformance/run.mjs [socket] [http] [cloud]
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import http from "node:http";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";
import { check, schema } from "../tools/schema/check.mjs";
import { differences, openapi } from "../tools/schema/source/api.mjs";

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const cases = ["requests", "events", "cloud"].flatMap((file) => read(`cases/${file}.json`).cases);
const vectors = read("vectors/activities.json"), edges = read("vectors/edges.json").cases.filter(({ kind }) => kind === "activity"), { limits } = differences();

// What the servers may say ----------------------------------------------------------------------------------------------

/** One schema that holds all the others, because the checker follows no reference into another file. */
const files = Object.fromEntries(["activity", "event", "error", "widget"].map((name) => [`file-${name}`, schema(name)]));
const rebased = (part) => JSON.parse(JSON.stringify(part).replaceAll("#/components/schemas/", "#/$defs/").replace(/\.\/(\w+)\.schema\.json/g, "#/$defs/file-$1"));
const $defs = rebased({ ...files["file-activity"].$defs, ...files, ...openapi.components.schemas });
const resolve = (part) => (part?.$ref ? part.$ref.slice(2).split("/").reduce((node, key) => node[key], openapi) : part);

/** Why an answer is not one that the OpenAPI file describes for this server. */
function undescribed(target, { method, path }, { status, body }) {
  const parts = path.split("?")[0].split("/");
  const known = Object.entries(openapi.paths).find(([pattern]) => pattern.split("/").length === parts.length && pattern.split("/").every((part, i) => part === parts[i] || part.startsWith("{")));
  const operation = known?.[1][method.toLowerCase()];
  if (!operation || (known[1].servers ?? openapi.servers).every(({ url }) => url !== target.server)) return;
  const answer = resolve(operation.responses[status]);
  if (!answer) return `openapi.yaml has no ${status} for ${method} ${known[0]}`;
  const { errors: [wrong] } = check({ ...rebased(answer.content["application/json"].schema), $defs }, body);
  return wrong && `openapi.yaml: ${wrong.path || "the body"} ${wrong.message}`;
}

/** Where `actual` departs from `expected`: objects are a subset, null means absent, lists match entry by entry. */
function mismatch(expected, actual, at = "") {
  if (expected === null) return actual == null ? undefined : `${at} should be absent, but is ${JSON.stringify(actual)}`;
  if (typeof expected !== "object") return actual === expected ? undefined : `${at} should be ${JSON.stringify(expected)}, but is ${JSON.stringify(actual)}`;
  if (Array.isArray(expected) && expected.length !== actual?.length) return `${at} should have ${expected.length} entries, but is ${JSON.stringify(actual)}`;
  for (const [key, value] of Object.entries(expected)) {
    const found = mismatch(value, actual?.[key], Array.isArray(expected) ? `${at}[${key}]` : `${at}${at && "."}${key}`);
    if (found) return found;
  }
}

// The servers -----------------------------------------------------------------------------------------------------------

function ask(target, { method, path, headers = {}, body, raw_body, auth }, isStream) {
  const text = raw_body ?? (body === undefined ? "" : JSON.stringify(body));
  return new Promise((done, fail) => {
    const request = http.request({ ...target.address, method, path: target.prefix + path, agent: false, headers: {
      connection: "keep-alive",
      ...(target.token && auth !== false && { authorization: `Bearer ${target.token}` }),
      ...(text && { "content-type": "application/json", "content-length": Buffer.byteLength(text) }),
      ...Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])),
    } }, async (response) => {
      const { statusCode: status, headers } = response;
      if (isStream && status === 200) return done(new Stream(request, response));
      const text = (await response.setEncoding("utf8").toArray()).join("");
      if (isStream) return fail(new Error(`the stream was refused with ${status}: ${text}`));
      done({ status, headers, body: text ? JSON.parse(text) : undefined });
    });
    // A body that is too large is refused before all of it was read, and then the answer counts, not the broken pipe.
    request.on("error", fail).end(text);
  });
}

/** One sender may not ask faster than its limit, so a wait that the server asks for is kept. */
async function send(target, request) {
  const answer = await ask(target, request);
  if (answer.body?.error?.code !== "rate_limited") return answer;
  await pause(answer.headers["retry-after"] * 1000);
  return send(target, request);
}

class Stream {
  #messages = [];
  #more = Promise.withResolvers();
  constructor(request, response) {
    this.close = () => request.destroy();
    let message = {};
    createInterface(response).on("error", () => {}).on("line", (line) => {
      if (line) return void (message[line.slice(0, line.indexOf(":"))] = line.slice(line.indexOf(":") + 2));
      if (message.data) { this.#messages.push(message); this.#more.resolve(); }
      message = {};
    });
    response.on("error", () => {});
  }

  async next() {
    const late = setTimeout(() => this.#more.reject(new Error("no event came within 5 seconds")), 5000);
    while (!this.#messages.length) { await this.#more.promise; this.#more = Promise.withResolvers(); }
    clearTimeout(late);
    const { id, event, data } = this.#messages.shift();
    return { id, event, data: JSON.parse(data) };
  }
}

const helper = spawn(process.execPath, [new URL("../clients/js/test/world.js", import.meta.url).pathname], { stdio: ["pipe", "pipe", "inherit"] });
// An app without a test mode opens its window and says nothing, so do not leave it there.
const [line] = await Promise.race([once(createInterface(helper.stdout), "line", { signal: AbortSignal.timeout(20_000) }), once(helper, "exit").then(() => { throw new Error("it stopped"); })]).catch(() => {
  helper.stdin.end();
  console.error("The app and the cloud did not start. INKBEAD_APP must be a program that runs TestMode, and INKBEAD_CLOUD the backend's folder.");
  process.exit(2);
});
const world = JSON.parse(line);
const control = (path, body = {}) => ask({ address: { host: "127.0.0.1", port: new URL(world.control).port }, prefix: "" }, { method: "POST", path, body });
const [LOCAL, CLOUD] = openapi.servers.map(({ url }) => url);
const socket = { server: LOCAL, address: { socketPath: world.socket }, prefix: "/api", vars: { source: "cli" } };

/** Every case starts as a sender with no cards: a new token, a new key, or the one sender of the socket after a clean-up. */
let made = 0;
const start = {
  async socket() {
    const { body } = await send(socket, { method: "GET", path: "/activities" });
    for (const { id } of body.activities) await send(socket, { method: "DELETE", path: `/activities/${id}?state=none` });
    return socket;
  },
  async http() {
    const { body: { name, token } } = await ask(socket, { method: "POST", path: "/tokens", body: { name: `case-${++made}` } }), { port } = new URL(world.http);
    return { server: LOCAL, address: { host: "127.0.0.1", port }, prefix: "/api", token, vars: { source: `token:${name}`, token, port } };
  },
  async cloud(scopes) {
    const { body: { key, source } } = await control("/key", { scopes }), { hostname, port } = new URL(world.cloud);
    return { server: CLOUD, address: { hostname, port }, prefix: "", token: key, vars: { source, device: world.macs[0] }, tap: (body) => control("/tap", { to: "cloud", ...body }) };
  },
};

// The checks ------------------------------------------------------------------------------------------------------------

async function play({ steps, scopes }, name) {
  const target = await start[name](scopes), vars = { ...target.vars }, streams = {};
  const fill = (value) => value && JSON.parse(JSON.stringify(value).replace(/\{\{([\w.]+)\}\}/g, (all, key) => vars[key] ?? all));
  const one = async (step) => {
    const { request, expect = {}, stream, read, expect_events = [] } = fill(step);
    if (stream) {
      streams[stream] = await ask(target, request, true);
      const { event, data } = await streams[stream].next();
      vars[`${stream}.stream`] = data.stream;
      return mismatch("hello", event, "the first event") ?? shape(data);
    }
    for (const wanted of expect_events) {
      const found = await streams[read].next();
      vars[`${read}.last_event_id`] = found.id;
      const wrong = mismatch(wanted, found) ?? shape(found.data);
      if (wrong) return wrong;
    }
    if (!request) return;
    const answer = request.path === "/_test/tap" && target.tap ? await target.tap(request.body) : await send(target, request);
    return (expect.status && answer.status !== expect.status ? `status should be ${expect.status}, but is ${answer.status}: ${JSON.stringify(answer.body)}` : undefined) ?? mismatch(expect.body ?? {}, answer.body) ?? mismatch(expect.headers ?? {}, answer.headers) ?? undescribed(target, request, answer);
  };
  try {
    for (const [index, step] of steps.entries()) {
      const wrong = await one(step);
      if (wrong) return `step ${index + 1}: ${wrong}`;
    }
  } finally { for (const stream of Object.values(streams)) stream.close(); }
}
const shape = (data) => { const { errors: [wrong] } = check("event", data); return wrong && `event.schema.json: ${wrong.path} ${wrong.message}`; };

/** The golden activities, sent by somebody who listens to nothing. */
async function playVectors(name) {
  const target = await start[name](["push"]), found = [];
  const push = async (activity) => { const request = { method: "POST", path: "/activities", body: activity }, answer = await send(target, request); return { answer, wrong: undescribed(target, request, answer) }; };
  for (const { name: what, activity, expect = {}, warnings = [] } of vectors.valid) {
    const { answer: { status, body }, wrong } = await push(activity), expected = JSON.parse(JSON.stringify(expect).replace("{{source}}", target.vars.source));
    const bad = mismatch(200, status, "status") ?? mismatch(expected, body) ?? mismatch(warnings, body.warnings.map(({ code }) => code), "warnings") ?? wrong;
    if (bad) found.push(`${what}: ${bad}`);
    else await send(target, { method: "DELETE", path: `/activities/${encodeURIComponent(body.id)}?state=none` });
  }
  for (const { name: what, activity, status, field, code } of vectors.invalid) {
    const { answer, wrong } = await push(activity), bad = mismatch({ status, body: { error: { field, code } } }, answer) ?? wrong;
    if (bad) found.push(`${what}: ${bad}`);
  }
  return found;
}

/** The cards that a program made: where they are refused, and what is only warned about. */
async function playEdges(name) {
  const found = [], once = (list) => [...new Set(list)].sort();
  for (const hears of [false, true]) {
    let target, stream;
    for (const [index, { value, text = JSON.stringify(value), errors, warnings = [] }] of edges.filter(({ route = true }) => route === hears).entries()) {
      // A cloud key may ask sixty times a minute.
      if (index % 50 === 0) {
        target = await start[name](hears ? undefined : ["push"]);
        stream?.close();
        if (hears && name !== "cloud") stream = await ask(target, { method: "GET", path: "/events" }, true);
      }
      const request = { method: "POST", path: "/activities", raw_body: text }, answer = await send(target, request), { error } = answer.body;
      const said = error ? { errors: once((error.errors ?? [error]).map(({ field }) => field ?? "body")) } : { warnings: once(answer.body.warnings.map(({ code, field }) => `${code} ${field}`)) };
      const wrong = mismatch(errors ? { errors } : { warnings }, said) ?? undescribed(target, request, answer);
      if (wrong) found.push(`${text}: ${wrong}`);
    }
    stream?.close();
  }
  return found;
}

/** What /health says and what is refused, against differences.yaml. */
async function playLimits(name) {
  const wanted = limits[name === "cloud" ? "cloud" : "local"], target = await start[name](), found = [];
  const say = (what, wrong) => wrong && found.push(`${what}: ${wrong}`);
  const push = (body) => send(target, { method: "POST", path: "/activities", ...body });
  say("limits in /health", mismatch(wanted, (await send(target, { method: "GET", path: "/health" })).body.limits));
  say("a body too large", mismatch({ status: 413, body: { error: { code: "payload_too_large", limit: wanted.payload_bytes } } }, await push({ raw_body: JSON.stringify({ title: "x".repeat(wanted.payload_bytes) }) })));
  // The cloud leaves this one to the Mac, and the Mac of world.js counts the cloud's cards as those of any local sender.
  if (name === "cloud") return found;
  for (let i = 0; i < wanted.live_per_source; i++) say(`card ${i + 1}`, mismatch(200, (await push({ body: { title: `Job ${i}` } })).status, "status"));
  say("one card too many", mismatch({ status: 429, body: { error: { code: "too_many_live" } }, headers: { "retry-after": null } }, await push({ body: { title: "One more" } })));
  return found;
}

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(start);
try {
  for (const name of names) {
    const own = cases.filter(({ targets }) => targets.includes(name)), found = [];
    for (const one of own) {
      const wrong = await play(one, name).catch((error) => error.message);
      if (wrong) found.push(`${one.name}: ${wrong}`);
    }
    found.push(...await playVectors(name), ...await playEdges(name), ...await playLimits(name));
    console.log(`${name}: ${own.length} cases, ${vectors.valid.length + vectors.invalid.length} golden and ${edges.length} generated activities, and the limits: ${found.length ? `${found.length} wrong` : "all as they should be"}`);
    for (const wrong of found) console.log(`  ${wrong}`);
    if (found.length) process.exitCode = 1;
  }
} finally { helper.stdin.end(); }
