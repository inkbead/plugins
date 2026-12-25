#!/usr/bin/env node
// The keys behind the signed lists. A root key is made on a computer that is offline and stays there: all it signs is
// the statement that lets a short-lived key sign the gallery index. Only public halves are ever printed.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify as isSigned } from "node:crypto";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { kit } from "./read.mjs";

const DAY = 86_400_000;
/** RFC 3339 without fractions, which is what the app reads. */
export const stamp = (time) => new Date(time).toISOString().replace(/\.\d+Z$/, "Z");

/** `purpose` keeps a key to its one job: gallery-root or gallery-index. */
export function makeKey(purpose) {
  return { purpose, private_key: generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" }) };
}

const privateKey = (key) => createPrivateKey({ key: key.private_key, format: "jwk" });

/** The raw 32 bytes that the app pins and a statement names. */
export const publicKey = (key) => Buffer.from(createPublicKey(privateKey(key)).export({ format: "jwk" }).x, "base64url");

/** The raw 64 bytes of a signature. */
export const signature = (key, data) => sign(null, data, privateKey(key));

const isValid = (raw, data, signed) => raw.length === 32 && isSigned(null, data, createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: raw.toString("base64url") }, format: "jwk" }), signed);

/** A new key for the gallery index, with the root's word for it. Both are one file, so they cannot be mixed up. */
export function delegate(root, days = 30, now = Date.now()) {
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error("A delegated key lasts 1 to 90 days.");
  const key = makeKey("gallery-index");
  const statement = Buffer.from(JSON.stringify({ v: 1, purpose: "gallery-index", key: publicKey(key).toString("base64"), expires_at: stamp(now + days * DAY) }));
  return { ...key, delegation: { statement: statement.toString("base64"), signature: signature(root, statement).toString("base64") } };
}

/** The app's own check (SignedIndex.verified), step by step and with its names for what is wrong. */
export function verify({ index, signature, delegation }, roots, { seen = 0, now = Date.now() } = {}) {
  const refuse = (why) => { throw new Error(why); };
  if (!roots.length) refuse("noRootKey");
  let statement, bytes;
  try {
    const parts = JSON.parse(delegation);
    bytes = Buffer.from(parts.statement, "base64");
    if (!roots.some((root) => isValid(root, bytes, Buffer.from(parts.signature, "base64")))) refuse("badDelegation");
    statement = JSON.parse(bytes);
  } catch { refuse("badDelegation"); }
  if (statement.v !== 1 || statement.purpose !== "gallery-index") refuse("badDelegation");
  if (!(Date.parse(statement.expires_at) > now)) refuse("delegationExpired");
  if (!isValid(Buffer.from(statement.key, "base64"), index, signature)) refuse("badSignature");
  const list = JSON.parse(index);
  if (list.v !== 1) refuse("malformed");
  if (list.sequence < seen) refuse("rolledBack");
  return list;
}

/** Reads a key's text, for one purpose or for any. The message never quotes it: a build's log is public. */
export function readKey(text, purpose) {
  let key;
  try {
    key = JSON.parse(text);
    publicKey(key);
  } catch { throw new Error("This is not a key made by keys.mjs."); }
  if (purpose && key.purpose !== purpose) throw new Error(`This key is for ${key.purpose}, not for ${purpose}.`);
  return key;
}

/** `-` is standard input, for a key that lives in a keychain and is never a file. */
export function readKeyFile(path, purpose) {
  if (path === "-") return readKey(readFileSync(0, "utf8"), purpose);
  if (statSync(path).mode & 0o077) throw new Error(`Others on this computer can read ${path}. Run: chmod 600 ${path}`);
  return readKey(readFileSync(path, "utf8"), purpose);
}

/** Only for its owner to read, never over an existing file, and never where Git would pick it up. */
export function saveKey(path, key) {
  const inside = relative(realpathSync(kit), join(realpathSync(dirname(resolve(path))), basename(path)));
  if (!inside.startsWith("..")) throw new Error("This is inside the public repository. Keep keys somewhere else.");
  try { writeFileSync(path, `${JSON.stringify(key)}\n`, { mode: 0o600, flag: "wx" }); } catch (error) {
    throw error.code === "EEXIST" ? new Error(`${path} exists already and was left alone. Choose another name.`) : error;
  }
}

const USAGE = `Usage: node tools/gallery/keys.mjs <command>
  root <new file>                          a root key for the gallery (make it offline, make two)
  delegate <root key> <new file> [days]    a key for the release job, for 30 days unless you say otherwise
  public <key>                             the public half, to build into the app
A key that is read may be - for standard input, so that it can stay in a keychain.`;

function main([command, first, second, third]) {
  const show = (key) => console.log(`Public key (base64): ${publicKey(key).toString("base64")}`);
  const save = (path, key) => { saveKey(path, key); console.log(`Saved ${path}. Only you can read it.`); show(key); };
  if (command === "root" && first) save(first, makeKey("gallery-root"));
  else if (command === "delegate" && second) {
    const key = delegate(readKeyFile(first, "gallery-root"), third === undefined ? 30 : Number(third));
    save(second, key);
    console.log(`Good until ${JSON.parse(Buffer.from(key.delegation.statement, "base64")).expires_at}.`);
  } else if (command === "public" && first) {
    show(readKeyFile(first));
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
