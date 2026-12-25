// The library against the app in test mode and the local cloud (see world.js), driven by the kit's conformance files.
// `npm test`; also `HOME=$(mktemp -d) bun test --timeout 30000 ./test/client.test.js` and `deno test -A --no-check test/client.test.js`.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { VERSION } from "../src/brand.js";
import { Inkbead, InkbeadError, InkbeadUnavailableError, verifyCallback } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const read = (path) => JSON.parse(readFileSync(join(here, path), "utf8"));
const vectors = read("../../../conformance/vectors/activities.json");
const cases = ["requests", "events"].flatMap((name) => read(`../../../conformance/cases/${name}.json`).cases);

// Counted, because the cloud's stream has a fallback that would hide one that never opens.
let webSockets = 0;
globalThis.WebSocket = class extends globalThis.WebSocket {
  constructor(...given) {
    super(...given);
    this.addEventListener("open", () => webSockets++);
  }
};

const helper = spawn("node", [join(here, "world.js")], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
const line = await new Promise((done, fail) => {
  createInterface(helper.stdout).once("line", done);
  helper.once("exit", () => fail(new Error("the test world did not start")));
});
const world = JSON.parse(line);
const home = mkdtempSync(join(tmpdir(), "home-"));
after(() => {
  helper.stdin.end();
  rmSync(home, { recursive: true, force: true });
});

// Nothing here may find the app of whoever runs this.
Object.assign(process.env, { HOME: home, INKBEAD_SOCKET: world.socket });
delete process.env.INKBEAD_LOCAL_TOKEN;
assert(!existsSync(join(homedir(), "Library")), "bun reads HOME only when it starts: HOME=$(mktemp -d) bun test …");

const control = async (path, body = {}) => {
  const response = await fetch(world.control + path, { method: "POST", body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
};
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
/** A client for one target with no activities yet. In the cloud that is a new key, and `scopes` are what it may do. */
async function connect(name, scopes) {
  if (name === "cloud") {
    const { key, source } = (await control("/key", { scopes })).body;
    return { inkbead: new Inkbead(key, { baseUrl: world.cloud }), source };
  }
  const inkbead = name === "socket" ? new Inkbead() : new Inkbead(world.token, { baseUrl: world.http });
  await clear(inkbead);
  return { inkbead, source: name === "socket" ? "cli" : "token:default" };
}
const approval = (id) => ({ id, title: id, state: "needs_action", actions: [{ id: "no", label: "No" }, { id: "ok", label: "OK" }] });
const clear = async (inkbead) => {
  for (const { id } of await inkbead.list()) await inkbead.end(id, { state: "none" });
};

function subset(actual, expected, source, at = "") {
  if (Array.isArray(expected)) assert.equal(actual?.length, expected.length, at);
  if (expected === null || typeof expected !== "object") return assert.equal(actual ?? null, expected === "{{source}}" ? source : expected ?? null, at); // null: absent
  for (const key of Object.keys(expected)) subset(actual?.[key], expected[key], source, `${at}.${key}`);
}

const failure = async (work) => {
  try {
    await work;
  } catch (error) {
    assert(error instanceof InkbeadError, String(error?.stack));
    return error;
  }
  assert.fail("it did not throw");
};

/** A step of a case as a call of the library; undefined when the library has no words for it. */
function call(inkbead, name, { method, path, body, headers = {}, raw_body, auth }) {
  if (path === "/_test/tap") {
    return async () => {
      const answer = await control("/tap", { to: name, ...body });
      if (answer.status >= 400) throw new InkbeadError("", { status: answer.status, details: answer.body.error });
    };
  }
  const [known, id, query = ""] = /^\/activities(?:\/([^?]+))?(?:\?(.*))?$/.exec(path) ?? [];
  if (!known || raw_body !== undefined || auth === false || query.includes("strict") || Object.keys(headers).some((h) => h !== "Inkbead-Hold")) return undefined;
  return {
    POST: () => inkbead.push(body), PATCH: () => inkbead.update(id, body),
    DELETE: () => inkbead.end(id, { state: new URLSearchParams(query).get("state") ?? undefined }),
    GET: async () => (id ? inkbead.get(id) : { activities: await inkbead.list() }),
  }[method];
}

for (const name of ["socket", "http", "cloud"]) {
  test(`${name}: every vector`, async () => {
    // One of them has buttons and no way to hear a tap. In the cloud that is a key without the permission.
    const { inkbead, source } = await connect(name, ["push"]);
    for (const { activity, expect, warnings = [] } of vectors.valid) {
      const written = await inkbead.push(activity);
      subset(written, expect ?? {}, source, activity.title);
      assert.deepEqual(written.warnings.map((w) => w.code), warnings, activity.title);
      await inkbead.end(written.id, { state: "none" });
    }
    for (const { name: what, activity, status, field, code } of vectors.invalid) {
      const error = await failure(inkbead.push(activity));
      assert.deepEqual([error.status, error.field, error.code], [status, field, code], what);
    }
  });

  test(`${name}: the cases a library can express`, async () => {
    let played = 0;
    for (const { name: what, steps } of cases) {
      const { inkbead, source } = await connect(name, what.includes("no delivery route") ? ["push"] : undefined);
      if (!steps.every((step) => step.read || (step.stream && !step.request.headers) || (!step.stream && call(inkbead, name, step.request)))) continue;
      played++;
      const streams = {};
      for (const { request, expect, stream, read: from, expect_events } of steps) {
        if (stream) streams[stream] = inkbead.events({ activity: new URLSearchParams(request.path.split("?")[1]).get("activity") ?? undefined });
        for (const { data } of expect_events ?? []) subset((await streams[from].next()).value, data, source, what);
        if (!expect) continue;
        const work = call(inkbead, name, request)();
        if (expect.status >= 400) {
          const { status, details } = await failure(work);
          assert.equal(status, expect.status, what);
          subset(details, expect.body.error, source, what);
        } else {
          const answer = await work;
          if (answer && request.path !== "/_test/tap") subset(answer, expect.body ?? {}, source, what);
        }
      }
      for (const stream of Object.values(streams)) await stream.return();
    }
    assert.equal(played, 5);
  });

  test(`${name}: ask, answered and not`, async () => {
    const { inkbead } = await connect(name);
    const question = async () => {
      for (;;) {
        const card = (await inkbead.list()).find(({ id, state }) => id.startsWith("ask-") && state === "needs_action");
        if (card) return card;
        await pause(100);
      }
    };
    const answer = inkbead.ask({ title: "Deploy", question: "To production?", detail: "git push", timeoutMs: 20_000 });
    const card = await question();
    subset(card, { template: "approval", title: "Deploy", subtitle: "To production?", detail: "git push", ttl: 20, actions: [{ id: "deny" }, { id: "allow" }] });
    await control("/tap", { to: name, activity: card.id, action: "deny" });
    assert.equal(await answer, "deny");

    assert.equal(await inkbead.ask({ title: "Deploy", question: "Nobody there?", actions: [{ id: "ok", label: "OK" }], timeoutMs: 300 }), null);
    assert.deepEqual((await inkbead.list()).filter(({ state }) => state === "needs_action"), []); // withdrawn
  });

  test(`${name}: waitFor`, async () => {
    const { inkbead } = await connect(name);
    const taps = inkbead.events();
    await inkbead.push(approval("release"));
    const waiting = inkbead.waitFor("release");
    await inkbead.get("release");
    await control("/tap", { to: name, activity: "release", action: "ok" });
    subset(await waiting, { type: "action", activity: "release", action: "ok" });
    await inkbead.push(approval("again"));
    const gone = inkbead.waitFor("again");
    await inkbead.get("again");
    await inkbead.end("again");
    assert.equal(await gone, null);
    assert.equal(await inkbead.waitFor("again"), null); // finished, still on screen
    assert.equal((await failure(inkbead.waitFor("nothing"))).code, "not_found");
    await inkbead.push(approval("silent"));
    assert.equal(await inkbead.waitFor("silent", { timeoutMs: 100 }), null);
    await taps.return();
    // The app keeps a tap that nobody heard for the next stream. It is no answer to a newer activity with the same id.
    await pause(300);
    await control("/tap", { to: name, activity: "silent", action: "ok" });
    await inkbead.push({ id: "silent", title: "New" });
    assert.equal(await inkbead.waitFor("silent", { timeoutMs: 300 }), null);
    await inkbead.end("silent");
  });

  test(`${name}: run`, async () => {
    const { inkbead } = await connect(name);
    let seen;
    const result = await inkbead.run("Nightly import", async ({ id, update }) => {
      await update({ progress: 0.5 });
      seen = await inkbead.get(id);
      assert.equal((await failure(update({ progress: 7 }))).field, "progress");
      return 7;
    });
    assert.equal(result, 7);
    subset(seen, { title: "Nightly import", status: "Running", progress: 0.5 });
    assert.match(seen.id, /^run-nightly-import-[0-9a-f]{4}$/);
    subset(await inkbead.get(seen.id), { state: "done", status: "Done" });

    let failed;
    await assert.rejects(inkbead.run("Broken", ({ id }) => {
      failed = id;
      throw new RangeError("line 7\nof a long story");
    }), RangeError);
    // What went wrong stays on this Mac.
    subset(await inkbead.get(failed), { state: "failed", status: "Failed", detail: name === "cloud" ? undefined : "line 7" });
  });

  test(`${name}: writes nobody awaited arrive in order, and a body too large is refused`, async () => {
    const { inkbead } = await connect(name);
    inkbead.push({ id: "order", title: "Order" });
    for (let i = 0; i < 9; i++) inkbead.update("order", { value: String(i) });
    assert.equal((await inkbead.get("order")).value, "8");
    assert.equal((await failure(inkbead.push({ title: "Big", subtitle: "x".repeat(70_000) }))).code, "payload_too_large");
    await inkbead.end("order");
  });
}

for (const name of ["http", "cloud"]) {
  test(`${name}: a lost stream is opened again and misses nothing`, async () => {
    const key = name === "cloud" ? (await control("/key")).body.key : world.token;
    const inkbead = new Inkbead(key, { baseUrl: world[`${name}_proxied`] });
    const taps = inkbead.events({ types: ["action"] });
    for (const id of ["one", "two", "three"]) await inkbead.push(approval(id));
    const tap = (activity) => control("/tap", { to: name, activity, action: "ok" });
    const next = async () => (await taps.next()).value.activity;
    await tap("one");
    assert.equal(await next(), "one");
    await control("/cut");
    await tap("two");
    await pause(600); // long enough for a refused try
    await control("/mend");
    assert.equal(await next(), "two");
    await tap("three");
    assert.equal(await next(), "three"); // and not "two" again
    await taps.return();
    await clear(inkbead);
  });
}

test("http: a question goes away with whoever asked", async () => {
  const { inkbead: owner } = await connect("http");
  const answer = new Inkbead(world.token, { baseUrl: world.http_proxied }).ask({ title: "Deploy", question: "Still there?", timeoutMs: 60_000 });
  while ((await owner.list()).length === 0) await pause(50);
  await control("/cut"); // what the app sees of a killed process
  const since = performance.now();
  while ((await owner.list()).some(({ state }) => state === "needs_action")) await pause(200);
  assert(performance.now() - since < 20_000, "and not by its `ttl`");
  await control("/mend");
  assert.equal(await answer, null);
});

test("cloud: taps from every Mac the key reaches, over WebSockets", async () => {
  const before = webSockets;
  const inkbead = new Inkbead(world.both_key, { baseUrl: world.cloud });
  const taps = inkbead.events();
  const { results } = await inkbead.push(approval("shared"));
  assert.deepEqual(results.map((r) => r.device).sort(), [...world.macs].sort());
  await control("/tap", { to: "second", activity: "shared", action: "ok" });
  subset((await taps.next()).value, { type: "action", activity: "shared", device: world.macs[1] });
  await control("/tap", { to: "cloud", activity: "shared", action: "no" });
  subset((await taps.next()).value, { type: "action", action: "no", device: world.macs[0] });
  assert.equal(webSockets - before, 2);
  await taps.return();
  await inkbead.end("shared");
});

test("cloud: a Mac that joins later is heard, and one that leaves ends nothing", async () => {
  const { key, id, source } = (await control("/key")).body; // for the first Mac alone
  const inkbead = new Inkbead(key, { baseUrl: world.cloud_proxied });
  const reach = (...macs) => control("/reach", { id, macs });
  const tap = (to, activity) => control("/tap", { to, source, activity, action: "ok" });
  const taps = inkbead.events({ types: ["action"] });
  const heard = async (activity) => {
    for await (const event of { [Symbol.asyncIterator]: () => ({ next: () => taps.next() }) }) if (event.activity === activity) return event.device;
  };
  await inkbead.push(approval("first"));
  await reach("first", "second");
  let device;
  const joined = heard("joined").then((name) => (device = name));
  while (!device) await tap("second", "joined").then(() => pause(100));
  assert.equal(await joined, world.macs[1]);
  await control("/cut");
  await tap("cloud", "first");
  await control("/mend");
  assert.equal(await heard("first"), world.macs[0]); // its stream names the Mac, now that there are two
  await reach("second");
  await pause(1500); // long enough for the first Mac's stream to be refused
  await tap("second", "still");
  assert.equal(await heard("still"), world.macs[1]);
  await taps.return();
});

test("cloud: where a WebSocket cannot carry the key, as in a browser, Server-Sent Events do", async () => {
  const real = globalThis.WebSocket;
  globalThis.WebSocket = class {
    constructor() {
      throw new SyntaxError("a browser takes protocols here, not headers");
    }
  };
  try {
    const { inkbead } = await connect("cloud");
    const taps = inkbead.events({ types: ["action"] });
    await inkbead.push(approval("page"));
    await control("/tap", { to: "cloud", activity: "page", action: "ok" });
    subset((await taps.next()).value, { type: "action", activity: "page", action: "ok" });
    await taps.return();
    await inkbead.end("page");
  } finally {
    globalThis.WebSocket = real;
  }
  const { inkbead: sender } = await connect("cloud", ["push"]);
  assert.equal((await failure(sender.events().next())).status, 403); // with the reason, which a WebSocket does not give
});

test("cloud: a push waits for a Mac that is away", async () => {
  const { inkbead } = await connect("cloud");
  await control("/mac", { online: false });
  const { results } = await inkbead.push({ title: "Later" });
  assert.deepEqual(results, [{ device: world.macs[0], status: "queued" }]);
  await control("/mac", { online: true });
  while ((await inkbead.list()).every(({ id }) => id !== "later")) await pause(100);
  await inkbead.end("later");
});

test("cloud: what is tried again, and what is not", async () => {
  const inkbead = new Inkbead(world.both_key, { baseUrl: world.stub });
  const push = (id) => inkbead.push({ id, title: id });
  await push("busy");
  await push("cut");
  assert((await failure(push("dead"))) instanceof InkbeadUnavailableError);
  assert.equal((await failure(push("full"))).code, "too_many_live");
  assert.equal((await failure(push("trial"))).status, 402);
  assert.equal((await failure(push("moved"))).status, 307);
  assert.equal((await failure(push("tomorrow"))).retryAfter, 86_400); // nobody waits for a day without a word
  assert.deepEqual(((error) => [error.status, error.retryAfter])(await failure(push("odd"))), [422, undefined]);
  const { tries, leaks } = (await control("/tries")).body;
  assert.deepEqual(Object.fromEntries(Object.entries(tries).map(([id, keys]) => [id, keys.length])), {
    busy: 2, cut: 2, dead: globalThis.Deno ? 8 : 4, full: 1, trial: 1, moved: 1, tomorrow: 1, odd: 1, // deno's fetch tries a dropped connection twice itself
  });
  for (const keys of Object.values(tries)) assert(keys[0] && new Set(keys).size === 1, "one Idempotency-Key for every try");
  assert.deepEqual(leaks, [], "the key does not follow a redirect");
});

test("cloud: a stream that talks nonsense or hangs up goes on, and is not stormed", async () => {
  const inkbead = new Inkbead(world.both_key, { baseUrl: world.stub });
  const babble = inkbead.events({ activity: "babble" });
  for (const id of ["evt_1", "evt_2"]) assert.equal((await babble.next()).value.event_id, id);
  await babble.return();
  const rude = inkbead.events({ activity: "rude" });
  await pause(3000);
  await rude.return();
  const { streams } = (await control("/tries")).body;
  assert.deepEqual(streams.babble, [null, "evt_1"]);
  assert(streams.rude.length > 1 && streams.rude.length < 8, `opened ${streams.rude.length} times in three seconds`);
});

test("http: a tap in the millisecond of a card is the one before's", async () => {
  const inkbead = new Inkbead(world.token, { baseUrl: `${world.stub}/api` });
  assert.equal((await inkbead.waitFor("tie")).action, "new");
});

test("widgets go to the Mac itself", async () => {
  const inkbead = new Inkbead(world.token, { baseUrl: `${world.stub}/api` });
  assert.equal((await inkbead.widget.set("subs", { title: "Subscribers", layout: [] })).id, "subs");
  await inkbead.widget.remove("subs");
  assert.deepEqual((await control("/tries")).body.widgets, ['PUT /api/widgets/subs {"title":"Subscribers","layout":[],"id":"subs"}', "DELETE /api/widgets/subs "]);
  assert.equal((await failure(new Inkbead(world.both_key).widget.remove("subs"))).code, "local_only");
});

test("with no key it stays on this Mac, and with `optional` a missing app is no error", async () => {
  Object.assign(process.env, { INKBEAD_SOCKET: join(home, "none.sock"), INKBEAD_API_KEY: world.both_key });
  assert((await failure(new Inkbead().push({ title: "Hi" }))) instanceof InkbeadUnavailableError);
  process.env.INKBEAD_LOCAL_TOKEN = world.token;
  assert.equal((await new Inkbead(null, { baseUrl: world.http }).push({ title: "By token" })).source.id, "token:default");
  delete process.env.INKBEAD_LOCAL_TOKEN;
  const inkbead = new Inkbead(undefined, { optional: true });
  subset(await inkbead.push({ title: "Nightly build" }), { id: "nightly-build", warnings: [] });
  await inkbead.update("x", { value: "1" });
  await inkbead.end("x");
  assert.deepEqual([await inkbead.get("x"), await inkbead.list(), await inkbead.ask({ title: "Q", question: "?" }), await inkbead.waitFor("x")], [null, [], null, null]);
  for await (const event of inkbead.events()) assert.fail(event);
  assert.equal(await inkbead.run("Work", () => 7), 7);
  process.env.INKBEAD_SOCKET = world.socket;
});

test("a key goes only where it belongs", () => {
  assert.throws(() => new Inkbead(""), /not an Inkbead key/);
  assert.throws(() => new Inkbead("sk_live_1"), /not an Inkbead key/);
  assert.throws(() => new Inkbead(`${world.both_key}\n`), (error) => /line breaks/.test(error.message) && !error.message.includes(world.both_key));
  assert.throws(() => new Inkbead(undefined, { transport: "cloud" }), /cloud key/);
  assert.throws(() => new Inkbead(world.token, { transport: "cloud" }), /cloud key/);
  assert.throws(() => new Inkbead(world.both_key, { transport: "http" }), /cloud key/);
  assert.throws(() => new Inkbead(world.both_key, { baseUrl: "http://api.example.com" }), /in the clear/);
  assert.throws(() => new Inkbead(world.token, { baseUrl: "https://example.com/api" }), /in the clear/);
});

test("verifyCallback takes the cloud's own callback and nothing else", async () => {
  // Sent by the cloud when the taps above were made.
  const { headers, body } = (await control("/callback")).body;
  assert.equal((await verifyCallback(headers, body, world.callback_secret)).type, "action");
  assert.equal((await verifyCallback(new Headers(headers), new TextEncoder().encode(body), world.callback_secret)).type, "action");
  const refused = async (...given) => assert.equal((await failure(verifyCallback(...given))).code, "bad_signature");
  await refused(headers, body.replace("action", "Action"), world.callback_secret);
  await refused(headers, body, `whsec_${btoa("another secret")}`);
  await refused({ ...headers, "webhook-timestamp": String(Number(headers["webhook-timestamp"]) - 301) }, body, world.callback_secret);
  await refused({}, body, world.callback_secret);
  await assert.rejects(verifyCallback(headers, JSON.parse(body), world.callback_secret), TypeError);
  for (const missing of [undefined, "", "whsec_", "whsec_?", `${world.callback_secret}\n`]) await assert.rejects(verifyCallback(headers, body, missing), /whsec_/);
});

test("the version is the package's", () => assert.equal(read("../package.json").version, VERSION));

test("the types have the schema's fields", () => {
  const types = readFileSync(join(here, "../src/index.d.ts"), "utf8");
  for (const [name, file, given] of [["ActivityInput", "activity", []], ["WidgetInput", "widget", ["id"]]]) {
    const body = types.split(`export interface ${name} {`)[1].split("\n}")[0];
    const declared = [...body.matchAll(/^  (\w+)\??:/gm)].map((match) => match[1]);
    const { properties } = read(`../../../schema/${file}.schema.json`);
    const sent = Object.keys(properties).filter((key) => properties[key]["x-code"] !== "ignored_field"); // the others are the app's own
    assert.deepEqual([...declared, ...given].sort(), sent.sort());
  }
});

test("the calls in the documents do what they say, and a bare word is the state too", async (t) => {
  const asked = [];
  const mac = createServer(async (request, response) => {
    asked.push(`${request.method} ${request.url} ${(await request.setEncoding("utf8").toArray()).join("")}`.trim());
    response.writeHead(200, { "Content-Type": "application/json" }).end('{"id":"x","activities":[],"warnings":[]}');
  });
  t.after(() => (mac.closeAllConnections(), mac.close()));
  await new Promise((done) => mac.listen(0, "127.0.0.1", done));
  const inkbead = new Inkbead("ink_local_docs", { baseUrl: `http://127.0.0.1:${mac.address().port}` });
  const table = readFileSync(join(here, "../../../docs/client-libraries.md"), "utf8");
  for (const row of ["Clear a field", "End it", "Your live cards"]) {
    const cell = table.split(`\n| ${row} | `)[1].split(" | ")[0];
    for (const [, call] of cell.matchAll(/`([^`]+)`/g)) await new Function("inkbead", "id", `return inkbead.${call}`)(inkbead, "x");
  }
  await inkbead.end("x", "failed");
  const failed = "DELETE /activities/x?state=failed";
  assert.deepEqual(asked, ['PATCH /activities/x {"subtitle":null}', "DELETE /activities/x?state=done", failed, "GET /activities", failed]);
});

test("run() does not wait for ever for a hello", { timeout: 30_000 }, async () => {
  const posted = [];
  const odd = createServer((request, response) => {
    if (request.method === "GET") {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const talk = setInterval(() => response.write(": still here\n\n"), 200);
      return void response.on("close", () => clearInterval(talk));
    }
    posted.push(request.headers["inkbead-hold"]);
    response.writeHead(200, { "Content-Type": "application/json" }).end('{"activity":{},"id":"x","warnings":[]}');
  });
  await new Promise((done) => odd.listen(0, "127.0.0.1", done));
  const inkbead = new Inkbead("ink_local_odd", { baseUrl: `http://127.0.0.1:${odd.address().port}` });
  assert.equal(await inkbead.run("Odd", () => "done"), "done");
  assert.deepEqual(posted, [undefined, undefined]);
  odd.closeAllConnections();
  odd.close();
});
