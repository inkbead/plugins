// The two ways to an app on this Mac, for node, bun and deno. package.json keeps this file out of browser bundles.

import { readFileSync, statSync } from "node:fs";
import http from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { ENV_PREFIX, SLUG, SUPPORT_FOLDER } from "./brand.js";

const inSupport = (file) => join(homedir(), "Library/Application Support", SUPPORT_FOLDER, file);

function socketPath() {
  const path = process.env[`${ENV_PREFIX}SOCKET`] || inSupport(`${SLUG}.sock`);
  // A socket's path holds 103 bytes; the app then uses the temporary folder too.
  return Buffer.byteLength(path) < 104 ? path : join(tmpdir(), `${SLUG}.sock`);
}

/** A socket of this user's: in a shared temporary folder anyone may have left one. */
function isOurs(path) {
  const file = statSync(path, { throwIfNoEntry: false });
  return file !== undefined && file.isSocket() && file.uid === process.getuid?.();
}

function tokenFile() {
  try {
    return readFileSync(inSupport("token"), "utf8").trim();
  } catch {
    return "";
  }
}

function target(transport, token, base) {
  const path = socketPath();
  const ours = isOurs(path);
  if (transport === "socket" || (transport === undefined && ours)) {
    if (!ours) throw new Error(`no socket at ${path}`);
    return { socketPath: path, path: "/api" };
  }
  const credential = token || process.env[`${ENV_PREFIX}LOCAL_TOKEN`]?.trim() || tokenFile();
  if (!credential) throw new Error("no socket and no local token on this machine");
  const { hostname, port, pathname } = new URL(base);
  return { hostname, port, path: pathname.replace(/\/$/, ""), headers: { Authorization: `Bearer ${credential}` } };
}

/** `fetch` for the app: one connection per request, because it closes idle ones after ten seconds. */
export async function localFetch({ transport, token, base }, path, { method, body, headers, signal }) {
  const to = target(transport, token, base);
  return new Promise((done, fail) => {
    const request = http.request({
      ...to, path: to.path + path, method, signal, agent: false,
      headers: { ...headers, ...to.headers, Connection: "close", ...(body ? { "Content-Length": Buffer.byteLength(body) } : {}) },
    }, (response) => done(new Response(Readable.toWeb(response), { status: response.statusCode, headers: response.headers })));
    request.on("error", (error) => {
      // The app answers a body that is too large before it has read all of it, and node then drops the answer.
      if (error.syscall === "write") done(Response.json({ error: { code: "payload_too_large", message: "the app stopped reading: too large" } }, { status: 413 }));
      else fail(error);
    }).end(body);
  });
}
