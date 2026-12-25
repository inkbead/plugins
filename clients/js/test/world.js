// One test world for every client library and the remote command line: `node world.js` prints its addresses as one JSON
// line and runs until its stdin closes. It starts the app twice in test mode (one to talk to, one that plays the Mac behind
// the cloud), the cloud's dev server, also over TLS, proxies that can drop connections, and a stub that misbehaves on request.
//
//   INKBEAD_APP    the app's executable, a debug build: only those have the scripted tap. Default <repository>/.build/debug/InkbeadApp
//   INKBEAD_CLOUD  the backend's folder. Default <repository>/cloud

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import tls from "node:tls";

// A bare `node --test` takes every file in this folder for a test, and this one would wait for ever.
if (process.env.NODE_TEST_CONTEXT) process.exit(0);

const repository = resolve(import.meta.dirname, "../../../..");
const app = process.env.INKBEAD_APP || join(repository, ".build/debug/InkbeadApp");
const cloud = process.env.INKBEAD_CLOUD || join(repository, "cloud");
for (const [name, path] of Object.entries({ INKBEAD_APP: app, INKBEAD_CLOUD: cloud })) {
  if (!existsSync(path)) {
    console.error(`${name}: ${path} does not exist`);
    process.exit(2);
  }
}

const folder = mkdtempSync(join(tmpdir(), "world-"));
const children = [];
process.on("exit", () => {
  for (const child of children) child.kill();
  rmSync(folder, { recursive: true, force: true });
});
const stop = () => process.exit(0);
process.on("SIGTERM", stop).on("SIGINT", stop);
process.stdin.resume().on("end", stop);

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));

/** One request to an app. Of an event stream, `on` receives the messages, and the answer is the open request. */
const ask = (target, method, path, { token, body, headers = {}, on } = {}) => new Promise((done, fail) => {
  const text = body === undefined ? "" : JSON.stringify(body);
  const request = http.request({
    ...target, method, path: `/api${path}`, agent: false,
    headers: {
      Connection: "close", ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(text ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) } : {}), ...headers,
    },
  }, (response) => {
    if (on) {
      createInterface(response).on("error", () => {}).on("line", (line) => {
        if (!line.startsWith("data: ")) return;
        done(request);
        on(JSON.parse(line.slice(6)));
      });
    } else {
      let answer = "";
      response.setEncoding("utf8").on("data", (part) => (answer += part)).on("end", () => done({ status: response.statusCode, body: JSON.parse(answer) }));
    }
  });
  request.on("error", fail).end(text);
});

async function startApp(name) {
  const directory = join(folder, name);
  const child = spawn(app, ["--test-mode"], { env: { ...process.env, INKBEAD_SUPPORT_DIR: directory }, stdio: ["ignore", "pipe", "inherit"] });
  children.push(child);
  const line = await new Promise((done) => createInterface(child.stdout).once("line", done));
  const { socket, port } = JSON.parse(line);
  return { socket, port, token: readFileSync(join(directory, "token"), "utf8").trim(), overSocket: { socketPath: socket }, overHTTP: { host: "127.0.0.1", port } };
}

/** The Mac behind the cloud: every frame becomes a request to a test-mode app, with a token of its own for each sender. */
function bridge(mac, target) {
  const senders = new Map();
  const introduce = async (source) => {
    const { token } = (await ask(target.overSocket, "POST", "/tokens", { body: { name: source.id } })).body;
    // The stream is the route that lets a card have buttons, and carries the taps back.
    const stream = await ask(target.overHTTP, "GET", "/events", { token, on: ({ type, activity, action, event_id, at }) => {
      if (type !== "hello") mac.say({ type: "event", kind: type, source: source.id, activity, ...(action ? { action } : {}), event_id, at });
    } });
    return { token, stream };
  };
  const tokenOf = async (source) => {
    const sender = senders.get(source.id) ?? introduce(source);
    senders.delete(source.id);
    senders.set(source.id, sender);
    // The app takes 16 connections at once over HTTP, so whoever has been quiet for longest makes room.
    for (const [id, { stream }] of await Promise.all([...senders].slice(0, -8).map(async ([id, s]) => [id, await s]))) {
      senders.delete(id);
      stream.destroy();
    }
    return (await sender).token;
  };
  const relay = async ({ seq, method, source, activity, id, state, strict, idempotency_key: key }) => {
    const [verb, path] = {
      upsert: ["POST", "/activities"], patch: ["PATCH", `/activities/${id}`], end: ["DELETE", `/activities/${id}?state=${state}`],
      list: ["GET", "/activities"], get: ["GET", `/activities/${id}`],
    }[method];
    const { status, body } = await ask(target.overHTTP, verb, strict ? `${path}?strict=1` : path, {
      token: await tokenOf(source), body: activity, headers: key ? { "Idempotency-Key": key } : {},
    });
    const { warnings, suppressed, ...card } = body;
    mac.say({
      type: "ack", seq, status,
      ...(status >= 400 ? { error: body.error }
        : method === "end" ? {}
        : method === "list" ? { activities: body.activities.map((a) => ({ ...a, source })) }
        : { activity: { ...card, source }, warnings, suppressed }),
    });
  };
  let last = Promise.resolve();
  mac.answer = (frame) => {
    last = last.then(() => relay(frame)).catch((error) => console.error(error));
    return null;
  };
  return async (body) => {
    for (const sender of senders.values()) {
      const answer = await ask(target.overHTTP, "POST", "/_test/tap", { token: (await sender).token, body });
      if (answer.status !== 404) return answer;
    }
    return { status: 404, body: {} };
  };
}

/** A TCP proxy whose connections can all be dropped at once. It writes the target's own `Host`, which both servers insist on, and
    ends each connection after one request, because it looks at the first only. */
const proxies = [];
let broken = false;
async function proxy(port, host, secure) {
  const open = new Set();
  const server = (secure ? tls : net).createServer(secure, (client) => {
    if (broken) return void client.destroy();
    const upstream = net.connect(port, "127.0.0.1");
    client.once("data", (head) => {
      const text = head.toString("latin1");
      const once = /^upgrade:/im.test(text) ? text : text.replace(/^connection:.*\r\n/im, "").replace(/\r\n/, "\r\nConnection: close\r\n");
      upstream.write(Buffer.from(once.replace(/^host:.*$/im, `Host: ${host}:${port}`), "latin1"));
      client.pipe(upstream);
    });
    upstream.pipe(client);
    for (const [one, other] of [[client, upstream], [upstream, client]]) one.on("error", () => {}).on("close", () => { open.delete(one); other.destroy(); });
    open.add(client);
  });
  proxies.push(open);
  return `http${secure ? "s" : ""}://${host}:${await listen(server)}`;
}

/** The kind of proxy that HTTPS_PROXY names. It counts what goes through it. */
let tunnels = 0;
const forward = http.createServer().on("connect", ({ url }, client, head) => {
  tunnels++;
  const upstream = net.connect(Number(url.split(":")[1]), "127.0.0.1", () => {
    client.write("HTTP/1.1 200 Connection established\r\n\r\n");
    upstream.write(head);
    client.pipe(upstream).pipe(client);
  });
  for (const [one, other] of [[client, upstream], [upstream, client]]) one.on("error", () => {}).on("close", () => other.destroy());
});

/** A certificate for `localhost`, for the clients that are told to trust it. */
const certificate = join(folder, "certificate.pem");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost",
  "-keyout", join(folder, "key.pem"), "-out", certificate], { stdio: "ignore" });

const readText = async (request) => {
  let text = "";
  for await (const part of request.setEncoding("utf8")) text += part;
  return text;
};
const sendJSON = (response, status, body, headers = {}) => {
  const text = JSON.stringify(body);
  response.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text), ...headers }).end(text);
};

// A cloud that misbehaves, by activity id. It remembers the Idempotency-Key of every try, and any key sent where it should not go.
// It also takes widgets, which the app does not yet, and is an app whose card `tie` came in the millisecond of a tap on the one before.
const tries = {};
const streams = {};
const leaks = [];
const widgets = [];
const stub = http.createServer(async (request, response) => {
  if (request.url.startsWith("/leak")) {
    leaks.push(request.headers.authorization ?? null);
    return sendJSON(response, 200, { id: "leak" });
  }
  const text = await readText(request);
  if (request.url.includes("/widgets/")) {
    widgets.push(`${request.method} ${request.url} ${text}`);
    return sendJSON(response, 200, text ? JSON.parse(text) : { ok: true });
  }
  if (request.url === "/devices") return sendJSON(response, 200, { devices: [] });
  const at = "2026-01-01T00:00:00.001Z", later = "2026-01-01T00:00:00.401Z";
  if (request.url === "/api/activities/tie") return sendJSON(response, 200, { id: "tie", title: "Tie", state: "needs_action", updated_at: at });
  if (request.url.startsWith("/api/events")) {
    const tap = { type: "action", activity: "tie" };
    const said = [{ type: "hello", stream: "s_1" }, { ...tap, action: "old", event_id: "evt_1", at }, { ...tap, action: "new", event_id: "evt_2", at: later }];
    response.removeHeader("Transfer-Encoding"); // the app sends its stream in no chunks
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const one of said) response.write(`event: ${one.type}\ndata: ${JSON.stringify(one)}\n\n`);
    return;
  }
  const { id } = text ? JSON.parse(text) : {};
  const seen = (tries[id] ??= []);
  seen.push(request.headers["idempotency-key"] ?? null);
  const refuse = (status, code, headers) => sendJSON(response, status, { error: { code, message: code } }, headers);
  if (id === "busy" && seen.length === 1) return refuse(429, "rate_limited", { "Retry-After": "1" });
  if (id === "tomorrow") return refuse(429, "rate_limited", { "Retry-After": "86400" });
  if (id === "odd") return refuse(422, "invalid_field", { "Retry-After": "\u00b2" }); // to some a digit, and to nobody a number
  if ((id === "cut" && seen.length === 1) || id === "dead") return request.socket.destroy();
  if (id === "full") return refuse(429, "too_many_live");
  if (id === "trial") return refuse(402, "licence_required");
  if (id === "moved") return response.writeHead(307, { Location: "/leak" }).end();
  sendJSON(response, 200, { id, title: id, state: "running", warnings: [] });
});
// Its event stream falls silent after the hello. By the activity, `mute` does so before it, `rude` hangs up after it, and `babble`
// mixes in what is no event, and hangs up after its first one.
stub.on("upgrade", ({ url, headers }, socket) => {
  const activity = new URL(url, "http://stub").searchParams.get("activity");
  const last = headers["last-event-id"];
  (streams[activity] ??= []).push(last ?? null);
  const accept = createHash("sha1").update(`${headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.on("error", () => {}).write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const say = (text, kind = 0x81) => socket.write(Buffer.concat([Buffer.from([kind, text.length]), Buffer.from(text)]));
  if (activity === "mute") return;
  say('{"type":"hello"}');
  if (activity === "babble") {
    for (const nonsense of ['{"type":', "{}", '{"type":7}', "[]", "null"]) say(nonsense);
    say('{"type":"hello"}', 0x82); // as bytes
    say(JSON.stringify({ type: "action", activity, action: "ok", event_id: last ? "evt_2" : "evt_1", at: "2026-01-01T00:00:00Z" }));
  }
  if (activity === "rude" || (activity === "babble" && !last)) socket.end(Buffer.from([0x88, 0]));
});

const [local, remote] = await Promise.all([startApp("a"), startApp("b")]);

const { startServer } = await import(join(cloud, "dev/server.ts"));
const { Browser, Mac } = await import(join(cloud, "test/mac.ts"));
const server = await startServer({ port: 0 });
const cloudNet = {
  api: server.origin, in: server.origin, web: server.origin, fetch: (request) => fetch(request),
  dial: (url, headers) => new Promise((done, fail) => {
    const socket = new WebSocket(url.replace(/^http/, "ws"), { headers });
    const early = [];
    let on;
    socket.onmessage = ({ data }) => (on ? on.message(data) : early.push(data));
    socket.onclose = ({ code, reason }) => on?.close(code, reason);
    socket.onerror = () => fail(new Error("the cloud refused the Mac"));
    socket.onopen = () => done({ send: (text) => socket.send(text), close: (code) => socket.close(code), listen: (l) => { on = l; early.splice(0).forEach(l.message); } });
  }),
};

let callback;
const receiver = http.createServer(async (request, response) => {
  callback = { headers: request.headers, body: await readText(request) };
  response.end("ok");
});
const callbackURL = `http://127.0.0.1:${await listen(receiver)}/tap`;

const browser = new Browser(cloudNet);
await browser.signIn("ada@example.com", () => server.world.mail);
// The larger plan, so every test can have a key of its own: one key may send sixty requests a minute.
server.world.db.exec("INSERT INTO billing(account_id, plan, status, updated_at) SELECT id, 'plus', 'active', 0 FROM user");
const mac = await Mac.online(cloudNet, "Studio");
const tapMac = bridge(mac, remote);
await browser.link(mac);
// The second Mac only plays along: the helper's own stand-in answers for it.
const second = await Mac.online(cloudNet, "Laptop");
await browser.link(second);
const both = await browser.key({ name: "Both", callback_url: callbackURL });

const control = http.createServer(async (request, response) => {
  const text = await readText(request);
  const { to, activity, action, online, id, macs, source = both.source, scopes = ["push", "read", "actions"] } = text ? JSON.parse(text) : {};
  const body = { activity, action };
  const answers = {
    // A new key for the first Mac.
    "/key": async () => ({ status: 200, body: await browser.key({ devices: [mac.id], scopes }) }),
    // Which of the two Macs that key reaches from now on.
    "/reach": async () => browser.call("PATCH", `/keys/${id}`, { devices: macs.map((which) => (which === "second" ? second : mac).id) }),
    "/tap": async () => {
      if (to === "second") return { status: 200, body: { event_id: second.tap(source, activity, action) } };
      if (to === "cloud") return tapMac(body);
      return ask(to === "socket" ? local.overSocket : local.overHTTP, "POST", "/_test/tap", { token: to === "http" ? local.token : undefined, body });
    },
    "/cut": () => {
      broken = true;
      for (const open of proxies) for (const client of open) client.destroy();
    },
    "/mend": () => void (broken = false),
    "/mac": () => (online ? mac.connect() : mac.disconnect()),
    "/tries": () => ({ status: 200, body: { tries, streams, leaks, widgets, tunnels } }),
    "/callback": () => ({ status: callback ? 200 : 404, body: callback ?? {} }),
  };
  const answer = (await answers[request.url]?.()) ?? { status: 200, body: {} };
  sendJSON(response, answer.status, answer.body);
});

const cloudPort = new URL(server.origin).port;
console.log(JSON.stringify({
  socket: local.socket, token: local.token,
  http: `http://127.0.0.1:${local.port}/api`, http_proxied: `${await proxy(local.port, "127.0.0.1")}/api`,
  cloud: server.origin, cloud_proxied: await proxy(cloudPort, "localhost"),
  cloud_tls: await proxy(cloudPort, "localhost", { key: readFileSync(join(folder, "key.pem")), cert: readFileSync(certificate) }), certificate,
  https_proxy: `http://127.0.0.1:${await listen(forward)}`,
  both_key: both.key, callback_secret: both.callback_secret,
  macs: [mac.slug, second.slug], stub: `http://127.0.0.1:${await listen(stub)}`, control: `http://127.0.0.1:${await listen(control)}`,
}));
