import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { kit } from "../read.mjs";

const at = join(kit, ".github/workflows"), workflows = readdirSync(at).map((name) => [name, readFileSync(join(at, name), "utf8")]);

// What a workflow signs is installed on every user's Mac, so these hold for each of them, also for one added later.
test("no pull request comes near a key", () => {
  assert.ok(workflows.length >= 2);
  for (const [name, text] of workflows) {
    assert.ok(!/pull_request_target|workflow_run|repository_dispatch/.test(text), `${name} gives a stranger's pull request the rights of this repository`);
    assert.match(text, /^permissions: \{\}$/m, `${name} must start with no rights`);
    if (/secrets\.|: write$/m.test(text)) {
      assert.ok(!/pull_request/.test(text), `${name} starts on a pull request and has a secret or may write`);
      assert.match(text, /^ {4}environment: gallery$/m, name);
      assert.match(text, /^ {4}if: github\.ref == 'refs\/heads\/main'/m, name);
    }
  }
});

test("a workflow runs only what is in this repository, and nothing that somebody typed", () => {
  for (const [name, text] of workflows) {
    assert.ok(!/\buses:/.test(text), `${name} runs somebody else's action`);
    for (const line of text.split("\n").filter((line) => line.includes("${{"))) assert.match(line, /^( +[A-Z_]+: \$\{\{ [^}]+ \}\}| {2}group: .*)$/, `${name}: put this into env and use it as a shell variable`);
  }
});
