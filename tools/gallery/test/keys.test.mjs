import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { delegate, makeKey, publicKey, readKey, signature, verify } from "../keys.mjs";
import { kit } from "../read.mjs";
import { temporary } from "./example.mjs";

const tool = fileURLToPath(new URL("../keys.mjs", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [tool, ...args], { encoding: "utf8" });

test("the tool writes private keys for their owner only, and prints public halves only", () => {
  const folder = temporary(), root = join(folder, "root.json"), signing = join(folder, "signing.json");
  const said = [run("root", root), run("delegate", root, signing, "10"), run("public", signing)];
  for (const { status, stderr } of said) assert.equal(status, 0, stderr);
  for (const path of [root, signing]) {
    assert.equal(statSync(path).mode & 0o777, 0o600);
    const { d } = JSON.parse(readFileSync(path, "utf8")).private_key;
    for (const { stdout, stderr } of said) for (const form of [d, Buffer.from(d, "base64url").toString("base64"), Buffer.from(d, "base64url").toString("hex")]) assert.ok(!(stdout + stderr).includes(form));
  }
  // From standard input, as a keychain gives it.
  assert.equal(spawnSync(process.execPath, [tool, "public", "-"], { encoding: "utf8", input: readFileSync(root) }).stdout, run("public", root).stdout);
  assert.ok(said[0].stdout.includes(publicKey(readKey(readFileSync(root, "utf8"))).toString("base64")));
});

test("the tool never replaces a key, reads one that others can read, or writes one into the repository", () => {
  const folder = temporary(), root = join(folder, "root.json"), first = run("root", root), before = readFileSync(root);
  assert.equal(first.status, 0);
  assert.match(run("root", root).stderr, /exists already/);
  assert.deepEqual(readFileSync(root), before);
  chmodSync(root, 0o644);
  assert.match(run("delegate", root, join(folder, "signing.json")).stderr, /chmod 600/);
  symlinkSync(kit, join(folder, "link"));
  for (const path of [join(kit, "gallery/root.json"), join(folder, "link/root.json")]) {
    assert.match(run("root", path).stderr, /inside the public repository/);
    assert.ok(!existsSync(path));
  }
});

test("a key does one job, and a message never quotes a file that is not a key", () => {
  const root = makeKey("gallery-root"), signing = delegate(root);
  assert.throws(() => readKey(JSON.stringify(signing), "gallery-root"), /is for gallery-index, not for gallery-root/);
  assert.throws(() => readKey(JSON.stringify(root), "gallery-index"), /is for gallery-root/);
  assert.throws(() => readKey('{"private_key": oops-my-secret', "gallery-root"), (error) => !error.message.includes("secret"));
  for (const days of [0, 91, 1.5, Number.NaN]) assert.throws(() => delegate(root, days), /1 to 90 days/);
});

const now = Date.parse("2026-12-23T09:00:00Z"), DAY = 86_400_000;
const root = makeKey("gallery-root"), backup = makeKey("gallery-root"), signing = delegate(root, 30, now), roots = [publicKey(root), publicKey(backup)];
const index = Buffer.from(JSON.stringify({ v: 1, sequence: 7 }));
const signed = { index, signature: signature(signing, index), delegation: JSON.stringify(signing.delegation) };
const why = (parts, from = roots, options = {}) => { try { verify({ ...signed, ...parts }, from, { now, ...options }); return "fine"; } catch (error) { return error.message; } };

test("the chain from root to index holds, with either root", () => {
  assert.equal(verify(signed, roots, { now, seen: 7 }).sequence, 7);
  assert.equal(why({ delegation: JSON.stringify(delegate(backup, 30, now).delegation) }), "badSignature"); // vouched for, but another key signed
  const other = delegate(backup, 30, now);
  assert.equal(why({ signature: signature(other, index), delegation: JSON.stringify(other.delegation) }), "fine");
});

test("whatever breaks the chain is refused, by the names the app has for it", () => {
  const forged = delegate(makeKey("gallery-root"), 30, now), statement = JSON.parse(Buffer.from(signing.delegation.statement, "base64"));
  const signedBy = (key, value) => { const bytes = Buffer.from(JSON.stringify(value)); return JSON.stringify({ statement: bytes.toString("base64"), signature: signature(key, bytes).toString("base64") }); };
  assert.equal(why({ index: Buffer.from(index.toString().replace("7", "8")) }), "badSignature");
  assert.equal(why({ signature: Buffer.alloc(64) }), "badSignature");
  assert.equal(why({ signature: signature(root, index) }), "badSignature"); // the root signs no index
  assert.equal(why({ signature: signature(forged, index), delegation: JSON.stringify(forged.delegation) }), "badDelegation");
  assert.equal(why({ delegation: signedBy(root, { ...statement, purpose: "something-else" }) }), "badDelegation");
  assert.equal(why({ delegation: signedBy(signing, statement) }), "badDelegation"); // a delegated key cannot vouch for itself
  assert.equal(why({ delegation: "not json" }), "badDelegation");
  assert.equal(why({}, [publicKey(signing)]), "badDelegation");
  assert.equal(why({}, []), "noRootKey");
  assert.equal(why({}, roots, { now: now + 30 * DAY }), "delegationExpired");
  assert.equal(why({}, roots, { seen: 8 }), "rolledBack");
});
