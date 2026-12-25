import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { changed, runIn, unpack, verify } from "../app.mjs";
import { brand, readEntry } from "../read.mjs";
import { example, temporary, write } from "./example.mjs";

const tool = fileURLToPath(new URL("../app.mjs", import.meta.url)), script = "plugins/kate.weather/main.js";
const run = (...args) => spawnSync(process.execPath, [tool, ...args], { encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "", GITHUB_STEP_SUMMARY: "" } });

test("only the plugins that changed are run, and as long as there is no released app the reviewer is told", { skip: brand.app.url ? "there is a released app, and nothing is fetched here" : false }, () => {
  const old = write(), files = example();
  assert.equal(run(old, "--base", old).stdout, "Nothing to run: no plugin changed.\n");
  files[script] += "// new\n";
  files["plugins/kate.broken/manifest.json"] = "{";
  files["gallery/themes/kate.night/CHANGELOG.md"] += "- More\n";
  const now = write(files);
  assert.deepEqual(changed(now, old).map(({ id }) => id), ["kate.weather"]);
  const { status, stdout } = run(now, "--base", old);
  assert.equal(status, 0);
  assert.match(stdout, /^Nobody has run these plugins: .*The reviewer must try them\.\n$/);
  assert.equal(run(now).status, 2);
});

/** An app of nothing but a command, which says yes to one folder. */
function standIn(answer, name = "Stand-in") {
  const folder = temporary(), app = join(folder, `${name}.app`), helpers = join(app, "Contents/Helpers"), info = `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.example.stand-in</string><key>CFBundleExecutable</key><string>run</string></dict></plist>`;
  for (const at of [helpers, join(app, "Contents/MacOS")]) mkdirSync(at, { recursive: true });
  writeFileSync(join(app, "Contents/Info.plist"), info);
  for (const at of [join(app, "Contents/MacOS/run"), join(helpers, brand.cli)]) { writeFileSync(at, `#!/bin/sh\n${answer}\n`); chmodSync(at, 0o755); }
  return { folder, app };
}

test("the app comes out of what was downloaded, and its command decides", { skip: process.platform !== "darwin" && "it needs a Mac's tools" }, () => {
  const { folder, app } = standIn('[ "$1" = test ] && [ -z "$SECRET" ] && [ -f "$2/main.js" ]'), entry = readEntry(join(write(), "plugins/kate.weather"));
  process.env.SECRET = "x";
  const file = join(temporary(), "a.zip");
  assert.equal(spawnSync("ditto", ["-c", "-k", "--keepParent", app, file]).status, 0);
  assert.deepEqual(runIn(unpack(file, temporary()), entry, folder).map(({ level }) => level), ["note"]);
  delete process.env.SECRET;
  assert.match(runIn(standIn("echo 'storm: not the expected one'; exit 1").app, entry, folder)[0].message, /storm: not the expected one/);
  // It was not run, and here that is no small thing.
  assert.equal(runIn(standIn(`echo "${brand.cli}: unknown command 'test'"; exit 2`).app, entry, folder)[0].level, "error");
  assert.equal(runIn(join(folder, "Gone.app"), entry, folder)[0].level, "error");
});

test("an app that is not signed by the team is not run", { skip: process.platform !== "darwin" && "it needs a Mac's tools" }, () => {
  const { app } = standIn("exit 0");
  assert.throws(() => verify(app, "ABCDE12345"), /codesign --verify/);
  assert.equal(spawnSync("codesign", ["--sign", "-", "--deep", app]).status, 0);
  assert.throws(() => verify(app, "ABCDE12345"), /codesign --verify/);
  for (const team of ["", 'A" or anchor apple or "', undefined]) assert.throws(() => verify(app, team), /app\.team has to be/);
});
