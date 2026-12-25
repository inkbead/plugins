// Each template, renamed as `inkbead new` has to rename it, must be a plugin that the gallery would take.
//   node --test templates/
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { check } from "../tools/gallery/check.mjs";
import { readEntry } from "../tools/gallery/read.mjs";

const here = fileURLToPath(new URL(".", import.meta.url)), out = mkdtempSync(join(tmpdir(), "templates-"));
after(() => rmSync(out, { recursive: true }));

const names = { "your-name": "kate", "my-plugin": "weather", "My plugin": "Weather" };
const renamed = (text) => Object.entries(names).reduce((text, [old, now]) => text.replaceAll(old, now), text);

/** All that `new kate.weather` has to do. */
function make(kind) {
  const folder = join(out, kind, "kate.weather");
  cpSync(join(here, kind), folder, { recursive: true });
  for (const name of readdirSync(folder, { recursive: true })) {
    const file = join(folder, name);
    if (statSync(file).isDirectory()) continue;
    writeFileSync(file, renamed(readFileSync(file, "utf8")));
    renameSync(file, join(folder, renamed(name)));
  }
  return folder;
}

for (const kind of ["recipe", "js"]) {
  test(`the ${kind} template is fit for the gallery`, () => {
    const entry = readEntry(make(kind));
    assert.deepEqual([entry.id, entry.name, entry.author], ["kate.weather", "Weather", "kate"]);
    assert.deepEqual(check(entry).filter(({ level }) => level !== "note"), []);
  });
}

/** A Mac that writes 0,5. */
const GERMAN = { LANG: "de_DE.UTF-8", LC_ALL: "" };

test("the script template prints a card and a tile", { skip: process.platform !== "darwin" && "it reads a Mac's disk" }, () => {
  const folder = make("script"), { run, widgets } = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
  const print = (warnBelow) => execFileSync(join(folder, run), { encoding: "utf8", env: { ...process.env, ...GERMAN, INKBEAD_SETTINGS_JSON: JSON.stringify({ warnBelow }) } }).trim().split("\n").map((line) => JSON.parse(line));
  const [card, { widget }] = print(1);
  assert.match(card.value, /^\d+ GB$/);
  assert.ok(card.title && card.progress >= 0 && card.progress <= 1);
  assert.equal(widget.id, widgets[0].id);
  assert.deepEqual([card.tint, print(1_000_000)[0].tint], ["accent", "red"]);
});
