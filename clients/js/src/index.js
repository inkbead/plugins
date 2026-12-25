/* @ts-self-types="./index.d.ts" */
// The JavaScript client: node, bun and deno, on the Mac itself or through the cloud; browsers through the cloud only.

import { CLOUD_URL, HOLD_HEADER, KEY_PREFIX, LOCAL_URL, NAME, SLUG, VERSION } from "./brand.js";

const REQUEST_TIME = 30_000;
const OPEN_TIME = 10_000;
/** How long a stream may be silent: three of the app's pings (30 s), two of ours. */
const SILENCE = 110_000;
const PING = 50_000;
const RETRIES = 3;
/** Seconds. A server may ask for a day; whoever waits for an answer hears of that instead. */
const LONGEST_WAIT = 60;
/** A stream that ends sooner counts as one that failed: a cloud in trouble may say hello and hang up, over and over. */
const STEADY = 30_000;
const WEEK = 604_800;

/** What the app or the cloud answered instead of doing it. `details` is the answer's whole error object. */
export class InkbeadError extends Error {
  constructor(message, { cause, status, code, field, retryAfter, details } = {}) {
    super(message, { cause });
    this.name = "InkbeadError";
    Object.assign(this, { status, code, field, retryAfter, details });
  }
}

/** Nobody answered: the app is not running, or the cloud cannot be reached. */
export class InkbeadUnavailableError extends InkbeadError {
  constructor(message, options) {
    super(message, { code: "unreachable", ...options });
    this.name = "InkbeadUnavailableError";
  }
}

const pause = (ms, signal) => new Promise((done) => {
  const timer = setTimeout(done, Math.min(ms, 2 ** 31 - 1)); // beyond that it would not wait at all
  signal?.addEventListener("abort", () => (clearTimeout(timer), done()), { once: true });
});

const hex = (length) => crypto.randomUUID().replaceAll("-", "").slice(0, length);

/** The app's own rule for the id of an untitled `id`: "Nightly build" is `nightly-build`. */
const slug = (title) => String(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);

function duration(ms) {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  const two = (n) => String(n).padStart(2, "0");
  return seconds < 3600 ? `${Math.floor(seconds / 60)} min ${two(seconds % 60)} s` : `${Math.floor(seconds / 3600)} h ${two(Math.floor((seconds % 3600) / 60))} min`;
}

/** The answer's JSON, or the error it stands for. */
async function read(response) {
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch { /* not the API's */ }
  if (response.ok && body) return body;
  const details = body?.error;
  throw new InkbeadError(details?.message ?? `unexpected answer (HTTP ${response.status})`, {
    status: response.status, code: details?.code ?? "unexpected_answer", field: details?.field,
    retryAfter: Number(/^\d+$/.exec(response.headers.get("retry-after"))?.[0]) || undefined, details,
  });
}

/** An event of a stream; undefined for the "pong" to our ping, and for what is not the API's. */
function eventIn(text) {
  try {
    const event = JSON.parse(text);
    if (typeof event?.type === "string") return event;
  } catch { /* as below */ }
  return undefined;
}

/** What the streams of one `events`, `ask` or `waitFor` said, in order, for one reader. */
class Inbox {
  #items = [];
  #wake;
  #failure;
  #stop = new AbortController();
  /** The stream's id, for `Inkbead-Hold`: the app ends a card whose stream has gone. */
  hold;

  get signal() {
    return this.#stop.signal;
  }

  put(event) {
    this.#items.push(event);
    this.#wake?.();
  }

  close(failure) {
    this.#failure ??= failure;
    this.#stop.abort();
    this.#wake?.();
  }

  /** The next event; undefined once closed, or at `until` on the clock of `performance.now()`. */
  async next(until = Infinity) {
    while (this.#items.length === 0 && !this.signal.aborted) {
      const left = until - performance.now();
      if (left <= 0) return undefined;
      let timer;
      await new Promise((done) => {
        this.#wake = done;
        if (left < Infinity) timer = setTimeout(done, Math.min(left, 2 ** 31 - 1));
      });
      clearTimeout(timer);
    }
    if (this.#items.length > 0) return this.#items.shift();
    if (this.#failure) throw this.#failure;
  }

  /**
   * The tap that answers a card; null when it ends another way, or at `until`. `since` leaves out an earlier card's, also one
   * of the same millisecond: the app takes none on a new question for its first 0.4 seconds.
   */
  async answer(id, since, until) {
    for (;;) {
      const event = await this.next(until);
      if (!event || event.type === "reset") return null; // a reset may have swallowed the answer
      if (event.activity !== id || Date.parse(event.at) <= since) continue;
      if (event.type === "action") return event;
      if (["dismiss", "expired", "ended"].includes(event.type)) return null;
    }
  }
}

export class Inkbead {
  #cloud;
  #local;
  #key;
  #base;
  #optional;
  /** The write before this one. Writes go out in the order they were made, awaited or not. */
  #last = Promise.resolve();

  constructor(key, { transport, baseUrl, optional = false } = {}) {
    const kinds = { live_: "cloud", test_: "cloud", local_: "http" };
    // Whole words only: an error about a header would show the key that has a line break in it.
    const kind = /^[!-~]+$/.test(key ?? "") ? Object.keys(kinds).find((k) => String(key).startsWith(KEY_PREFIX + k)) : undefined;
    if (key != null && !kind) throw new TypeError(`not an ${NAME} key: it starts with ${Object.keys(kinds).map((k) => KEY_PREFIX + k).join(", ")}, and has no spaces or line breaks`);
    if (transport !== undefined && !["socket", "http", "cloud"].includes(transport)) throw new TypeError("transport is socket, http or cloud");
    const chosen = transport ?? kinds[kind] ?? (baseUrl ? "http" : undefined);
    if ((chosen === "cloud") !== (kinds[kind] === "cloud")) throw new TypeError("a cloud key goes with the cloud transport, and only that one");
    const base = new URL(baseUrl ?? (chosen === "cloud" ? CLOUD_URL : LOCAL_URL));
    const here = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
    if (chosen === "cloud" ? base.protocol !== "https:" && !here : !here) throw new TypeError("baseUrl would send the key in the clear");
    this.#cloud = chosen === "cloud";
    this.#base = base.href.replace(/\/$/, "");
    this.#key = key;
    this.#local = { transport: chosen, token: key, base: this.#base };
    this.#optional = optional;
    this.widget = {
      set: (id, widget) => this.#widget("PUT", id, { ...widget, id }),
      remove: async (id) => void (await this.#widget("DELETE", id)),
    };
  }

  push(activity) {
    return this.#optionally(this.#echo(activity), () => this.#write("POST", "/activities", activity));
  }

  update(id, patch) {
    return this.#optionally({ ...this.#echo(patch), id }, () => this.#write("PATCH", `/activities/${encodeURIComponent(id)}`, patch));
  }

  /** Something that is already gone is fine: that is what the caller wanted. */
  end(id, how = {}) {
    const { state = "done" } = typeof how === "string" ? { state: how } : how;
    return this.#optionally(undefined, async () => {
      try {
        await this.#write("DELETE", `/activities/${encodeURIComponent(id)}?state=${encodeURIComponent(state)}`);
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    });
  }

  get(id) {
    return this.#optionally(null, () => this.#inOrder(() => this.#request("GET", `/activities/${encodeURIComponent(id)}`)));
  }

  list() {
    return this.#optionally([], async () => (await this.#inOrder(() => this.#request("GET", "/activities"))).activities);
  }

  ask({ title, question, detail, actions = [{ id: "deny", label: "Deny" }, { id: "allow", label: "Allow once" }], timeoutMs = 120_000 }) {
    const id = `ask-${hex(8)}`;
    const until = performance.now() + timeoutMs;
    return this.#optionally(null, () => this.#withInbox({ activity: id }, async (inbox) => {
      // Nobody waits for an answer after `ttl`: a killed process leaves no question behind, and a sleeping Mac never shows a late one.
      const ttl = Math.min(Math.max(1, Math.ceil(timeoutMs / 1000)), WEEK);
      await this.#write("POST", "/activities", { id, template: "approval", title, subtitle: question, detail, actions, state: "needs_action", ttl }, inbox.hold);
      const action = (await inbox.answer(id, -Infinity, until))?.action ?? null;
      await this.end(id, { state: action === null ? "none" : "done" }).catch(() => {});
      return action;
    }));
  }

  waitFor(id, { timeoutMs = Infinity } = {}) {
    const until = performance.now() + timeoutMs;
    return this.#optionally(null, () => this.#withInbox({ activity: id }, async (inbox) => {
      const card = await this.#inOrder(() => this.#request("GET", `/activities/${encodeURIComponent(id)}`));
      if (card.state === "done" || card.state === "failed") return null;
      // The app replays taps nobody heard, and one may belong to an earlier card. The cloud does not, and its clock is not the Mac's.
      return inbox.answer(id, this.#cloud ? -Infinity : Date.parse(card.updated_at), until);
    }));
  }

  /** Open from this call on, so a card with buttons can be pushed next. Ends with `break`, or the iterator's `return()`. */
  events({ activity, types } = {}) {
    const opening = this.#optionally(undefined, () => this.#open({ activity, types }));
    opening.catch(() => {}); // told to the reader
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      async next() {
        const value = await (await opening)?.next();
        return { done: value === undefined, value };
      },
      async return(value) {
        opening.then((inbox) => inbox?.close(), () => {});
        return { done: true, value };
      },
    };
  }

  /** Runs `work` under a card. Before it starts, a refused card throws; from then on only `work` decides the outcome. */
  async run(title, work) {
    const id = `run-${slug(title).slice(0, 48)}-${hex(4)}`;
    const started = Date.now();
    // On this Mac the card is tied to a stream, so it does not outlive a killed process.
    const inbox = this.#cloud ? undefined : await this.#open({ activity: id }).catch(() => undefined);
    const post = (fields) => this.#optionally(undefined, () => this.#write("POST", "/activities", { id, title, ...fields }, inbox?.hold));
    const finish = (state, status, extra) => post({ state, status, subtitle: duration(Date.now() - started), ...extra }).catch(() => {});
    try {
      await post({ state: "running", status: "Running", timer: { started_at: new Date(started).toISOString() } });
      const update = async (patch) => {
        await this.update(id, patch).catch((error) => {
          // The app going away must not stop the work; a field that is wrong should be noticed.
          if ([400, 413, 422].includes(error.status)) throw error;
        });
      };
      let result;
      try {
        result = await work({ id, update });
      } catch (error) {
        // The message stays on this Mac: it may hold anything.
        const line = String(error?.message ?? error).split("\n")[0];
        await finish("failed", "Failed", this.#cloud || !line ? {} : { detail: [...line].slice(0, 500).join("") });
        throw error;
      }
      await finish("done", "Done");
      return result;
    } finally {
      inbox?.close();
    }
  }

  // The way there -------------------------------------------------------------------------------------------------------------

  /** With `optional`, an app that is not running, or whose trial has ended, is no error. */
  async #optionally(instead, work) {
    try {
      return await work();
    } catch (error) {
      if (this.#optional && (error instanceof InkbeadUnavailableError || error.status === 402)) return instead;
      throw error;
    }
  }

  #echo = (fields) => ({ ...(fields?.title ? { id: slug(fields.title) } : {}), ...fields, warnings: [] });

  #inOrder(work) {
    const result = this.#last.then(work);
    this.#last = result.catch(() => {});
    return result;
  }

  #write(method, path, body, hold) {
    return this.#inOrder(() => this.#request(method, path, body, {
      ...(hold ? { [HOLD_HEADER]: hold } : {}), ...(this.#cloud ? { "Idempotency-Key": crypto.randomUUID() } : {}),
    }));
  }

  #widget(method, id, body) {
    if (this.#cloud) return Promise.reject(new InkbeadError("widgets exist on the Mac itself, not in the cloud", { code: "local_only" }));
    return this.#optionally(body, () => this.#write(method, `/widgets/${encodeURIComponent(id)}`, body));
  }

  /** One request. The cloud gets more tries when it is busy or the network fails, never when a limit or the licence says no. */
  async #request(method, path, body, headers) {
    for (let tries = 0; ; tries++) {
      try {
        const response = await this.#fetch(path, { method, headers, body, signal: AbortSignal.timeout(REQUEST_TIME) });
        return await read(response).catch((error) => {
          throw error instanceof InkbeadError ? error : this.#unavailable(error);
        });
      } catch (error) {
        const passing = error instanceof InkbeadUnavailableError || error.code === "rate_limited" || error.status >= 500;
        if (!this.#cloud || !passing || tries === RETRIES || error.retryAfter > LONGEST_WAIT) throw error;
        await pause(error.retryAfter ? error.retryAfter * 1000 : 500 * 2 ** tries);
      }
    }
  }

  #unavailable(cause) {
    return new InkbeadUnavailableError(this.#cloud ? `cannot reach ${new URL(this.#base).host}` : `${NAME} is not running on this Mac`, { cause });
  }

  async #fetch(path, { method = "GET", headers, body, signal }) {
    const init = {
      method, signal, headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    };
    if (!this.#cloud) {
      const { localFetch } = await import("./local.js").catch(() => ({}));
      if (!localFetch) throw new InkbeadError("a browser reaches the cloud only: pass a cloud key", { code: "no_transport" });
      return localFetch(this.#local, path, init).catch((error) => {
        throw this.#unavailable(error);
      });
    }
    // Not followed: a redirect would carry the key somewhere else.
    return fetch(this.#base + path, { ...init, headers: { ...init.headers, ...this.#credentials() }, redirect: "manual" }).catch((error) => {
      throw this.#unavailable(error);
    });
  }

  #credentials() {
    // A browser names itself.
    const agent = globalThis.document ? {} : { "User-Agent": `${SLUG}-js/${VERSION}` };
    return { Authorization: `Bearer ${this.#key}`, ...agent };
  }

  // Event streams --------------------------------------------------------------------------------------------------------------

  async #withInbox(filter, work) {
    const inbox = await this.#open(filter);
    try {
      return await work(inbox);
    } finally {
      inbox.close();
    }
  }

  /** Every stream it takes, open: one on this Mac, one for each Mac in the cloud, also for one that joins later. */
  #open({ activity, types }) {
    return this.#inOrder(async () => {
      const inbox = new Inbox();
      const macs = async () => (await this.#request("GET", "/devices")).devices.map((mac) => mac.id);
      const heard = new Set();
      const listen = (mac, late) => new Promise((open, fail) => {
        heard.add(mac);
        let opened = false;
        // A network that fails now is no reason to end the streams that are open: the next one to be opened again looks again.
        const look = () => macs().then((all) => all.filter((one) => !heard.has(one)).forEach((one) => listen(one, true).catch(() => {})), () => {});
        const path = `/events?${new URLSearchParams({
          ...(activity ? { activity } : {}), ...(types ? { types: [...types, ...(mac ? ["devices"] : [])].join() } : {}), ...(mac ? { device: mac } : {}),
        })}`;
        this.#follow(path, inbox.signal, (event) => {
          if (mac && (event.type === "devices" || (event.type === "hello" && opened))) look();
          if (event.type === "hello") {
            opened = true;
            open(event.stream);
          } else if (event.type !== "devices" && (event.type !== "reset" || !types || types.includes("reset"))) inbox.put(event);
        }, late).catch((error) => {
          heard.delete(mac);
          // The key no longer reaches this Mac: the others go on.
          if (error.status === 403 && error.details?.reason === "device" && heard.size > 0) return open();
          fail(error);
          inbox.close(error);
        });
      });
      const known = this.#cloud ? await macs() : [];
      // With none, the cloud says in words what is missing.
      inbox.hold = (await Promise.all((known.length > 0 ? known : [undefined]).map((mac) => listen(mac))))[0];
      return inbox;
    });
  }

  /** One stream, opened again whenever it is lost, from the last event it had. Throws when it is refused or never opened. */
  async #follow(path, signal, on, opened = false) {
    let last;
    for (let failures = 0; !signal.aborted; failures++) {
      const since = performance.now();
      let wait;
      try {
        await this.#listen(path, last, signal, (event) => {
          if (event.type === "hello") opened = true;
          last = event.event_id ?? last;
          on(event);
        });
      } catch (error) {
        const passing = error instanceof InkbeadUnavailableError || error.status === 429 || error.status >= 500;
        if (signal.aborted) return;
        if (!passing || (!opened && (!this.#cloud || failures === RETRIES || error.retryAfter > LONGEST_WAIT))) throw error;
        wait = error.retryAfter && error.retryAfter * 1000;
      }
      if (performance.now() - since > STEADY) failures = 0;
      // Spread out, so a cloud that comes back is not met by everyone at once.
      await pause(wait ?? Math.min(250 * 2 ** failures, 30_000) * (0.5 + Math.random() / 2), signal);
    }
  }

  /** One connection, until either side ends it or it falls silent. */
  async #listen(path, last, signal, on) {
    const silent = new AbortController();
    let timer = setTimeout(() => silent.abort(), OPEN_TIME);
    // Only a hello opens a stream: whoever says something else, for ever, is not the app.
    let greeted = false;
    const heard = () => {
      if (!greeted) return;
      clearTimeout(timer);
      timer = setTimeout(() => silent.abort(), SILENCE);
    };
    const hear = (event) => {
      if (event.type === "hello") {
        greeted = true;
        heard();
      }
      on(event);
    };
    const either = AbortSignal.any([signal, silent.signal]);
    const resume = last ? { "Last-Event-ID": last } : {};
    try {
      if (this.#cloud && (await this.#webSocket(path, resume, either, heard, hear))) return;
      const response = await this.#fetch(path, { headers: { Accept: "text/event-stream", ...resume }, signal: either });
      if (!response.ok) await read(response);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        heard();
        const blocks = (text + decoder.decode(value, { stream: true })).split("\n\n");
        text = blocks.pop();
        for (const block of blocks) {
          const event = eventIn(/^data: (.*)$/m.exec(block)?.[1]);
          if (event) hear(event);
        }
      }
    } catch (error) {
      throw error instanceof InkbeadError ? error : this.#unavailable(error);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The cloud's stream as a WebSocket, which costs it nothing while it is quiet. False when it never opened: a browser cannot
   * send the key with one, and no runtime says why one was refused. Server-Sent Events do both.
   */
  #webSocket(path, headers, signal, heard, on) {
    return new Promise((done) => {
      let opened = false;
      let socket;
      try {
        socket = new WebSocket(this.#base.replace(/^http/, "ws") + path, { headers: { ...headers, ...this.#credentials() } });
      } catch {
        return done(false);
      }
      const pings = setInterval(() => socket.readyState === 1 && socket.send("ping"), PING);
      const over = () => {
        clearInterval(pings);
        socket.close();
        done(opened);
      };
      socket.onmessage = ({ data }) => {
        opened = true;
        heard();
        const event = eventIn(data);
        if (event) on(event);
      };
      socket.onerror = over;
      socket.onclose = over;
      signal.addEventListener("abort", over, { once: true });
    });
  }
}

/**
 * Checks a callback of the cloud (Standard Webhooks) and returns its event. Throws an `InkbeadError` with the code
 * `bad_signature` when it is not the cloud's, or older than five minutes. `body` is the request's text or bytes, unparsed.
 */
export async function verifyCallback(headers, body, secret) {
  const find = (name) => (typeof headers.get === "function" ? headers.get(name) : Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1]) ?? "";
  const bytes = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (typeof body === "object" && !ArrayBuffer.isView(body) && !(body instanceof ArrayBuffer)) throw new TypeError("body is the raw text or bytes, before JSON.parse");
  // Anyone can sign with an empty key, which is what a missing setting would give us.
  const [, encoded] = /^(?:whsec_)?([A-Za-z0-9+/]+={0,2})$/.exec(secret ?? "") ?? [];
  if (!encoded) throw new TypeError("secret is the callback secret of a key: it starts with whsec_");
  const text = typeof body === "string" ? body : new TextDecoder().decode(body);
  const [id, timestamp, signatures] = ["webhook-id", "webhook-timestamp", "webhook-signature"].map(find);
  const fresh = Math.abs(Date.now() / 1000 - Number(timestamp || NaN)) <= 300;
  const key = await crypto.subtle.importKey("raw", bytes(encoded), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${text}`);
  for (const signature of fresh ? signatures.split(" ") : []) {
    if (/^v1,[A-Za-z0-9+/]{43}=$/.test(signature) && (await crypto.subtle.verify("HMAC", key, bytes(signature.slice(3)), signed))) return JSON.parse(text);
  }
  throw new InkbeadError(fresh ? "this callback is not signed with the key's secret" : "this callback is too old, or has no time", { code: "bad_signature" });
}
