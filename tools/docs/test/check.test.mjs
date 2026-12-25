import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { check } from "../../gallery/check.mjs";
import { brand, readEntry } from "../../gallery/read.mjs";
import { check as shape } from "../../schema/check.mjs";
import { play } from "../../schema/recipe.mjs";
import { checkPages, checkSnippets } from "../check.mjs";
import { anchor, kit, readPage, readPages, readSnippets } from "../read.mjs";
import { fits, setting, workflowSteps, World } from "../run.mjs";

const front = "title: A page\nsummary: What it says.\nsection: Tests\norder: 900";
const page = (body, name = "docs/a-page.md", head = front) => readPage(`---\n${head}\n---\n\n${body}`, name);
const wrong = (...of) => checkPages([page(...of)], readPages()).join("\n");
const block = (info, code) => `\`\`\`${info}\n${code}\n\`\`\``;

test("the pages and the snippets keep the rules that need no app", () => {
  assert.deepEqual(checkPages(readPages()), []);
  assert.deepEqual(checkSnippets(readSnippets()), []);
});

test("a program without a library gives its name, or Cloudflare turns it away", () => {
  const own = readSnippets().flatMap(({ samples }) => samples).filter(({ code }) => code.includes("urllib"));
  assert(own.length);
  for (const { code } of own) assert.match(code, /"User-Agent": "[\w-]+\/[\d.]+"/);
});

test("a page says where it stands", () => {
  assert.equal(wrong("Words."), "");
  assert.match(wrong("Words.", undefined, "title: A page\nsection: Tests\norder: 900"), /no summary/);
  assert.match(checkPages([page(""), page("", "docs/b.md")]).join(), /b\.md: has the order of docs\/a-page\.md/);
  assert.match(wrong("# A page"), /begin with ##/);
  // GitHub would call it whats-new, and the website what-s-new.
  assert.match(wrong("## What's new"), /plain words/);
  assert.equal(anchor("Your own events"), "your-own-events");
});

test("a link has to lead somewhere", () => {
  assert.equal(wrong("[one](webhooks.md), [two](webhooks.md#how-many), [three](#here), [four](../README.md)\n\n## Here"), "");
  assert.match(wrong("[one](web-hooks.md)"), /there is no docs\/web-hooks\.md/);
  assert.match(wrong("[one](webhooks.md#how-much)"), /no heading #how-much/);
  assert.match(wrong("[one](../CONTRIBUTING.md#no-such-thing)"), /CONTRIBUTING\.md has no heading/);
});

test("nothing private and no strange address gets into a page", () => {
  for (const [text, what] of [
    ["In `/Users/kate/notes`.", "somebody's folder"], [block("sh", "cat /home/kate/notes"), "somebody's folder"], ["Write to kate@shop.test.", "an e-mail address"],
    [block("sh", `curl https://in.inkbead.app/h/ink_${"wh_"}3kT9`), "a key"], ["Done \u{1F389}", "an emoji"], ["https://api.inkbead-cloud.example/x", "not one of our hosts"],
    ["https://hooks.inkbead.app/h", "hooks.inkbead.app is not one of our hosts"],
  ]) assert.match(wrong(text), new RegExp(what), text);
  assert.equal(wrong("`ink_wh_…`, kate@example.com, https://in.inkbead.app/h, https://inkbead.app, `inkbead.app-store-orders`, /Users/you/notes"), "");
});

test("a page names every field that there is, and no other", () => {
  assert.match(wrong("Words.", "docs/activity.md"), /does not name `subtitle`/);
  assert.match(wrong("| Field | What |\n|---|---|\n| `titel` | Its name |", "docs/activity.md"), /there is no field titel/);
  assert.match(wrong(block("", "make")), /the block has no language/);
});

test("a snippet is complete", () => {
  const { snippet } = readSnippets()[0], say = (change) => checkSnippets([{ name: "snippets/a.json", snippet: { ...snippet, ...change } }]).join("\n");
  assert.equal(say({}), "");
  assert.match(say({ for: "" }), /has no for/);
  assert.match(say({ docs: "nothing.md" }), /nothing\.md does not exist/);
  assert.match(say({ plugins: ["inkbead.nothing"] }), /no plugin inkbead\.nothing/);
  assert.match(say({ languages: [{ language: "sh", code: "make" }] }), /needs language, label and code/);
});

const sample = (page, path) => readPages([page])[0].samples.find(({ options }) => options.file === path).code;

test("whoever does what the list for the plugin store says gets through its check", (t) => {
  const root = mkdtempSync(join(tmpdir(), "docs-store-")), id = "kate.issues", folder = join(root, id), main = `${id}.recipe.json`;
  t.after(() => rmSync(root, { recursive: true }));
  const [, list] = /the folder needs:\n\n([\s\S]*?)\n\n/.exec(readFileSync(join(kit, "docs/test-and-publish.md"), "utf8"));
  const recipe = { ...JSON.parse(sample("docs/make-a-recipe.md", `${id}/${main}`)), author: "kate", description: "How many issues are open.", category: "Developer", licence: "MIT" };
  const errors = (more = {}, without) => {
    const days = { works: JSON.parse(sample("docs/make-a-recipe.md", `${id}/fixtures/works.json`)), down: { now: "2026-12-23T12:00:00Z", steps: [{ status: 0 }] } };
    const files = { [main]: { ...recipe, ...more }, "README.md": "Counts the open issues.\n", "CHANGELOG.md": "## 1.0.0\n\nThe first one.\n" };
    for (const [day, given] of Object.entries(days)) Object.assign(files, { [`fixtures/${day}.json`]: given, [`fixtures/${day}.expected.json`]: { steps: play(recipe, given, shape).map((step) => (step.problem ? step : { output: step })) } });
    rmSync(folder, { recursive: true, force: true });
    for (const [path, data] of Object.entries(files)) {
      if (without && path.startsWith(without)) continue;
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), typeof data === "string" ? data : JSON.stringify(data));
    }
    return check(readEntry(folder)).filter(({ level }) => level === "error").map(({ message }) => message);
  };
  assert.deepEqual(errors(), []);
  for (const field of ["author", "description", "category", "icon", "licence"]) {
    assert.notDeepEqual(errors({ [field]: undefined }), [], `the store does without ${field}`);
    assert.ok(list.includes(`**\`${field}\`**`), `the list has no ${field}`);
  }
  assert.match(errors({}, "fixtures/down").join(), /the service is down/);
  assert.match(list, /bad day/);
  for (const category of Object.keys(brand.categories)) assert.ok(list.includes(`\`${category}\``), `the list has no ${category}`);
});

test("no page sends a recipe into somebody's own network", () => {
  for (const path of ["docs/make-a-recipe.md", "schema/recipe.schema.json"]) assert.equal(/\.local\b|\blocalhost\b|\b(?:10|127|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d+){2,3}\b/.exec(readFileSync(join(kit, path), "utf8"))?.[0], undefined, path);
});

test("the sample script prints JSON on a Mac that writes 0,5", { skip: process.platform !== "darwin" && "it asks a Mac for its load" }, () => {
  const env = { ...process.env, LANG: "de_DE.UTF-8", LC_ALL: "" };
  const { widget } = JSON.parse(execFileSync("sh", ["-c", sample("docs/home-widgets.md", "kate.load/load.sh")], { encoding: "utf8", env }));
  assert.ok(widget.layout["2x2"][1].value <= 1);
});

test("the dots in an output stand for anything", () => {
  assert.ok(fits("a … z\n…\nend", "a b c z\n1\n2\nend\n"));
  assert.ok(fits("ID  STATE", "ID      STATE"));
  assert.ok(!fits("a.c", "abc"));
  assert.ok(!fits("one", "one\ntwo"));
  assert.ok(!fits("one\ntwo", "one"));
});

test("the steps of a workflow are what follows run", () => {
  assert.deepEqual(workflowSteps("steps:\n  - run: make\n  - name: Two\n    run: |\n      one\n        two\n    env:\n      A: b\n"), ["make", "one\n  two\n"]);
});

// These run samples, so they need the programs that the top of run.mjs names.
test("a sample that is wrong is found", { skip: setting("APP") ? false : "no app to run them against" }, async (t) => {
  let world, own;
  before(async () => { world = await World.open(); own = await world.page("a-page"); });
  after(() => world.close());
  const run = (text) => { const { samples } = page(text); return own.run(samples[0], samples[1]); };
  await t.test("the app's word is what counts", async () => {
    assert.equal(await run(`${block("sh", 'inkbead push "Export"')}\n${block("text", "export")}`), undefined);
    assert.match(await run(`${block("sh", 'inkbead push "Export"')}\n${block("text", "import")}`), /prints something else/);
    assert.match(await run(block("sh", "inkbead end nothing\nfalse")), /^ended with/);
    assert.equal(await run(block('sh exit="6"', 'inkbead push "Export" --progress 6400')), undefined);
    assert.match(await run(block('json kind="activity"', '{"title": "Export", "progres": 0.5}')), /progres/);
    assert.match(await run(block("json", "{}")), /say kind=/);
    assert.match(await run(block("ruby", "puts 1")), /nobody knows how to run ruby/);
  });
  await t.test("a question needs its answer", async () => {
    assert.equal(await run(block('sh tap="allow"', 'inkbead ask "Go?" --timeout 20s && echo yes')), undefined);
    assert.match(await run(block('sh tap="deny"', 'inkbead ask "Go?" --timeout 20s && echo yes')), /ended with 10/);
  });
  await t.test("a program that listens is stopped, and one that believes everybody is found", async () => {
    assert.equal(await run(block("sh stop", "inkbead events")), undefined);
    const server = 'import http from "node:http";\nhttp.createServer((_, response) => response.end()).listen(8080);';
    assert.match(await run(block('js callback="8080"', server)), /200 to a signed call and 200 to an unsigned one/);
  });
  await t.test("cron gives a job nothing but its home", async () => {
    assert.equal(await run(block("cron", "0 3 * * * /usr/local/bin/inkbead run -- ~/job.sh")), undefined);
    assert.match(await run(block("cron", "0 3 * * * inkbead run -- ~/job.sh")), /ended with 127/);
  });
});
