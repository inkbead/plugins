import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { check } from "../check.mjs";
import { kit, readEntry } from "../read.mjs";
import { isTooLong, secondsOf } from "../sound.mjs";
import { write } from "./example.mjs";

const { cases, ...good } = JSON.parse(readFileSync(join(kit, "conformance/vectors/folders.json"), "utf8"));

// The app's tests play the same folders through `inkbead publish`.
test("the folders that the app judges too get the same verdict here", () => {
  for (const { name, of, files, error, warning } of cases) {
    const folder = of === "recipe" ? "recipes/kate.count" : "plugins/kate.now", all = Object.entries({ ...good[of], ...files }).filter(([, content]) => content !== null);
    const root = write(Object.fromEntries(all.map(([path, content]) => [`${folder}/${path}`, content.base64 ? Buffer.from(content.base64, "base64") : content])));
    const said = check(readEntry(join(root, folder), root)).filter(({ level }) => level !== "note"), wanted = error ?? warning;
    assert.equal(said.length, wanted ? 1 : 0, `${name}: ${JSON.stringify(said, null, 1)}`);
    if (wanted) assert.ok(said[0].message.includes(wanted) && said[0].level === (error ? "error" : "warning"), `${name}: ${JSON.stringify(said)}`);
  }
});

test("a head that lies or ends early is no length, and never a crash", () => {
  for (const { files } of cases) {
    for (const { base64 } of Object.values(files ?? {}).filter((content) => content?.base64)) {
      const sound = Buffer.from(base64, "base64");
      for (let end = 0; end < sound.length; end += 7) { const seconds = secondsOf(sound.subarray(0, end)); assert.ok(seconds === undefined || seconds > 0); }
    }
  }
  assert.equal(secondsOf(Buffer.from("RIFF\x24\0\0\0WAVEfmt ", "latin1")), undefined);
  assert.ok(!isTooLong(3.008) && isTooLong(3.1), "an encoder fills its last packet");
});
