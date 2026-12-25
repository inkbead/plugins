// The app's rules for recipes, in JavaScript. What the app itself makes of them is in the expected files of the recipes, and check.test.mjs plays all of those.
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check } from "../check.mjs";
import { missed, play, request, standIn } from "../recipe.mjs";

const kit = fileURLToPath(new URL("../../../", import.meta.url));
const one = (value, body, more = {}) => play({ id: "kate.x", name: "X", source: {}, extract: { n: "$.n" }, widget: { title: "{{n}}", layout: [{ type: "text", text: value }] }, ...more }, { now: "2026-12-23T12:00:00Z", steps: [{ body }] })[0];
const text = (value, n) => { const { widget, problem } = one(value, { n }); return problem ?? widget.layout[0]?.text.replace(/[\u00a0\u202f]/g, " "); };

/** Two answers, but for the kind of space between a number and its unit: the tables of Node and of the Mac differ in that. */
const spaced = (value) => JSON.parse(JSON.stringify(value).replace(/[\u00a0\u202f]/g, " "));

test("a few hundred recipes and texts come to what the app made of them", () => {
  const { now, recipes, values, texts, parts, addresses, ids } = JSON.parse(readFileSync(`${kit}conformance/vectors/recipes.json`, "utf8"));
  recipes.forEach(({ recipe, settings, steps }, i) => {
    const real = play(recipe, { settings, now, steps: steps.map(({ body }) => ({ body })) }, check);
    steps.forEach(({ out, problem }, n) => assert.deepEqual(spaced(real[n]), spaced(problem ? { problem } : out), `recipe ${i}, step ${n + 1}: left out ${real[n].left}`));
  });
  // `kind` has no limit of its own, so a text comes out whole.
  const card = (activity, body, more) => play({ id: "ada.x", name: "X", source: {}, extract: { n: { path: "$.n", default: null } }, activity: { id: "x", title: "t", ...activity } }, { now, steps: [{ body }], ...more })[0].activities[0];
  for (const { locale, text, out } of texts) {
    // How long something takes has English letters here in every language: see duration() in recipe.mjs. And German hours may begin with a zero.
    if (locale !== "en_US" && text.includes("duration")) continue;
    const plain = (words) => spaced(words).trim().split(/[\n\u2028]/).join(" ").replace(/\b0(?=\d:\d\d)/, "");
    values.forEach((n, i) => assert.equal(plain(card({ kind: text }, { n }, { locale })?.kind ?? ""), plain(out[i]), `${text} of ${JSON.stringify(n)} in ${locale}`));
  }
  for (const { text, out } of addresses) parts.forEach((p, i) => {
    const [{ activities: [made] }] = play({ id: "ada.x", name: "X", source: {}, settings: [{ key: "p" }], extract: { p: "$.p" }, activity: { id: "x", title: "t", src: text } }, { now, settings: { p }, steps: [{ body: { p } }] });
    assert.equal(made.src ?? "", out[i] ?? "", `${text} with ${p}`);
  });
  for (const [n, id] of ids) assert.equal(card({ id: "{{n}}" }, { n })?.id ?? null, id, n);
});

test("only the part that a service got wrong is left out", () => {
  const recipe = { id: "kate.x", name: "X", source: { type: "poll", url: "https://api.example.com/a" }, openHosts: ["example.org"], extract: { n: "$.n" }, activity: { id: "a", title: "T", tint: "{{n}}", url: "{{n}}" } };
  const [one, two, three] = play(recipe, { steps: [{ body: { n: "red" } }, { body: { n: "https://example.org/a" } }, { body: { n: "https://evil.example/" } }] }, check);
  assert.deepEqual([one, two, three].map(({ activities: [{ tint, url }] }) => [tint, url]), [["red", undefined], [undefined, "https://example.org/a"], [undefined, undefined]]);
  assert.match(three.left.join(), /^tint: must be .*,url: https:\/\/evil\.example\/ is not on one of the recipe's hosts/);
});

test("numbers and times are written as in the app", () => {
  for (const [n, short] of [[7, "7"], [999, "999"], [1003, "1,003"], [9999, "9,999"], [12_345, "12.3K"], [123_456, "123K"], [1_200_000, "1.2M"], [66_274_756_228, "66.3B"], [-4980, "-4,980"]]) assert.equal(text("{{n | compact}}", n), short);
  for (const [template, n, words] of [["{{n | number}}", 1234.567, "1,234.57"], ["{{n | percent}}", 0.426, "42.6%"], ["{{n | round:1}}", 2.25, "2.3"], ["{{n | duration}}", 4320, "1h 12m"], ["{{n | currency:usd}}", 0.0000123, "$0.0000123"], ["{{n | round:0 | sign}}", 3, "+3"],
    ["{{n | relative}}", "2026-12-23T14:00:00Z", "in 2h"], ["{{n | time}}", "2026-12-23T14:05:00Z", "2:05 PM"], ["{{n | default:none}}", "", "none"], ["{{n | truncate:4}}", "abcdef", "abc…"]]) assert.equal(text(template, n), words, template);
});

test("months are counted on the clock of the place, and nothing at all is not in the past", () => {
  // What macOS says there, on both sides of a clock change: made with RelativeDateTimeFormatter.
  const said = (now, n, timeZone) => play({ id: "ada.x", name: "X", source: {}, extract: { n: "$.n" }, activity: { id: "x", title: "{{n | relative}}" } }, { now, timeZone, steps: [{ body: { n } }] })[0].activities[0].title;
  for (const [now, n, timeZone, words] of [["2026-10-14T17:46:40Z", "2026-11-14T17:46:40Z", "America/New_York", "in 4w"], ["2026-10-14T17:46:40Z", "2026-11-14T18:46:40Z", "America/New_York", "in 1mo"], ["2026-10-14T17:46:40Z", "2026-11-14T17:46:40Z", "UTC", "in 1mo"],
    ["2028-03-29T21:45:29Z", "2028-02-29T16:08:15Z", "Australia/Lord_Howe", "4w ago"], ["2026-10-14T17:46:40Z", "2026-10-14T17:46:40Z", "UTC", "in 0s"]]) assert.equal(said(now, n, timeZone), words, `${now} ${n} ${timeZone}`);
});

test("what every object has by itself is no value", () => {
  for (const name of ["constructor", "__proto__", "toString"]) {
    assert.equal(one("x", { n: 1 }, { extract: { n: `$.${name}` } }).problem, "Nothing found.");
    assert.equal(text(`a {{settings.${name}}}b`, 1), "a b");
  }
});

test("a refusal is told in the service's words, and which settings to look at", () => {
  const recipe = { id: "kate.x", name: "X", settings: [{ key: "user", label: "User name", type: "text" }], source: { type: "poll", url: "https://api.example.com/{{settings.user}}" }, extract: { n: "$.n" }, widget: { title: "{{n}}" } };
  const says = (status, body) => play(recipe, { steps: [{ status, body }] })[0].problem;
  assert.equal(says(404, { message: "Not Found" }), "Not Found. Check: User name");
  assert.equal(says(404, { error: { message: "No such user!" } }), "No such user! Check: User name");
  assert.equal(says(404, "x".repeat(90)), "Nothing found. Check: User name");
  assert.equal(says(500, { errors: [{ detail: "Too\n many" }] }), "Too many");
  assert.equal(says(503), "The service answered 503.");
  assert.equal(says(0), "No answer.");
  assert.equal(says(200), "The answer is not JSON.");
  assert.equal(says(200, {}), "Nothing found. Check: User name");
  assert.equal(request(recipe, { user: "a b#c/d" }).url, "https://api.example.com/a%20b%23c/d");
});

test("an example answer is made for every recipe", () => {
  for (const path of globSync("{recipes,templates}/*/*.recipe.json", { cwd: kit })) {
    const recipe = JSON.parse(readFileSync(`${kit}${path}`, "utf8"));
    assert.doesNotThrow(() => play(recipe, { steps: [{ body: standIn(recipe) }] }), path);
  }
});

test("a path that finds nothing in the answer is named", () => {
  const extract = { stars: { path: "$.stargazer_count", as: "number" }, name: "$.name", spare: { path: "$.none", default: 0 }, word: { path: "$.name", as: "number" } };
  assert.deepEqual(missed({ extract }, { name: "swift", stargazers_count: 70766 }).map(({ place, isOther }) => [place, isOther]), [["extract.stars.path", false], ["extract.word.path", true]]);
});
