import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "../build.mjs";
import { days, described, moments } from "../moments.mjs";
import { folders, kit, readEntry } from "../read.mjs";
import { example, write } from "./example.mjs";

const STARS = "recipes/kate.stars", tile = (title = "T", tint = "yellow") => ({ id: "stars", title, tint, layout: [{ type: "stat", label: "Stars", value: "1" }] }), card = (more = {}) => ({ id: "a", title: "C", state: "running", ...more });
const good = (activities, widget, more) => ({ output: { activities, alerts: [], ended: [], pushes: [], widget, ...more } }), bad = { problem: "The service answered 503." };
/** The gallery of the example with these fixtures for its recipe: name to steps, or to `[the fixture's own fields, steps]`. */
function gallery(fixtures) {
  const files = Object.fromEntries(Object.entries(example()).filter(([path]) => !path.startsWith(`${STARS}/fixtures/`)));
  for (const [name, given] of Object.entries(fixtures)) {
    const [more, steps] = Array.isArray(given[0]) || !("output" in given[0] || "problem" in given[0]) ? given : [{}, given];
    files[`${STARS}/fixtures/${name}.json`] = { ...more, steps: steps.map(() => ({ body: {} })) };
    files[`${STARS}/fixtures/${name}.expected.json`] = { steps };
  }
  return write(files);
}
const told = (fixtures) => { const root = gallery(fixtures); return moments(readEntry(join(root, STARS), root)); };
const short = (all) => all.map(({ words, fixture, step, bad }) => `${bad ? "-" : "+"} ${fixture} ${step}: ${words}`);

test("the day that shows the live activity best comes first, and the bad ones last", () => {
  assert.deepEqual(short(told({ "a-tile": [good([], tile())], "b-card": [good([card()])], "c-both": [good([card()], tile())], "no-answer": [bad], works: [good([], tile("W"))] })),
    ["+ c-both 0: c both", "+ b-card 0: b card", "+ works 0: all goes well", "+ a-tile 0: a tile", "- no-answer 0: the service does not answer"]);
  // Of a fixture the step that shows most, unless it ends with a problem, which is what it is about then.
  assert.deepEqual(short(told({ works: [good([], tile()), good([card()], tile()), good([], tile())], "limit-used-up": [good([], tile()), bad] })), ["+ works 1: all goes well", "- limit-used-up 1: it has to wait its turn"]);
  // The first look has no chart yet, the last has the fullest, and an alert is still what a fixture is about.
  const drawn = (history, more) => good([card({ history })], { ...tile(), layout: [{ type: "chart", data: history }] }, more), ping = { alerts: [{ title: "Ping" }] };
  const step = (steps) => told({ works: steps, "no-answer": [bad] })[0].step;
  assert.equal(step([drawn([]), drawn([1]), drawn([1, 2]), drawn([1, 2, 3]), good([card({ state: "done", history: [1, 2, 3] })], tile())]), 3);
  assert.equal(step([drawn([]), drawn([1])]), 0);
  assert.equal(step([drawn([1, 2]), drawn([1], ping), drawn([1, 2], ping)]), 1);
  // Of two fixtures as good as each other too.
  assert.equal(told({ aa: [drawn([1])], bb: [drawn([1]), drawn([1, 2])], works: [good([], tile())] })[0].fixture, "bb");
  // Neither a failure, nor another colour, nor another language opens the page while there is something else.
  for (const other of [good([card({ state: "failed" })], tile()), good([card({ tint: "red" })], tile("T", "red")), [{ locale: "de_DE" }, [good([card()], tile())]]]) {
    assert.equal(told({ aa: Array.isArray(other) ? other : [other], "z-z": [good([card()], tile())] })[0].fixture, "z-z");
  }
});

test("a card that ends shows where its work ended, as in the app", () => {
  const ends = (last) => {
    const root = gallery({ works: [good([card({ status: "Rendering", progress: 0.6 })]), good([], null, { ended: [{ id: "a", ...last }] })] }), [, { cards: [end] }] = days(readEntry(join(root, STARS), root));
    return [end.state, end.status, end.progress, end.value];
  };
  assert.deepEqual(ends({ state: "done", value: "Over" }), ["done", undefined, 1, "Over"]);
  assert.deepEqual(ends({ state: "failed" }), ["failed", undefined, 0.6, undefined]);
});

test("a title is what people read, and a name in words when there is none", () => {
  assert.deepEqual(told({ x: [{ title: "it passes 1,000 stars" }, [good([card()])]], "my_long-name": [good([], tile())], down: [good([], tile("D"))], "service-down": [{ title: 5 }, [bad]] }).map(({ words }) => words),
    ["it passes 1,000 stars", "down", "my long name", "the service does not answer"]);
});

test("a good day that stands only before a problem is shown all the same", () => {
  assert.deepEqual(short(told({ "service-down": [good([card()], tile()), bad] })), ["+ service-down 0: all goes well", "- service-down 1: the service does not answer"]);
  assert.deepEqual(told({ works: [good([])] }), []);
});

test("there are seven at most, two of them bad, and none says the same as another", () => {
  const many = Object.fromEntries([..."abcdefgh"].map((name) => [name, [good([card()], tile(name))]])), all = told({ ...many, w: [bad], x: [bad], y: [bad], "no-answer": [bad], "service-down": [bad] });
  assert.deepEqual(all.map(({ bad }) => bad), [false, false, false, false, false, true, true]);
  assert.equal(told({ "no-answer": [bad], "service-down": [bad], works: [good([], tile())] }).length, 2);
});

test("the catalogue has the moments, and its first card and tile are of the first of them", () => {
  const root = gallery({ aa: [good([], tile("A tile that is longer than any other"))], z: [{ title: "it works" }, [good([card({ title: "Z" })], tile("Z"), { alerts: [{ title: "Ping" }] })]], down: [bad] });
  const { previews } = build({ root }).catalogue.plugins.find(({ id }) => id === "kate.stars");
  assert.deepEqual(previews.moments, [{ words: "it works", fixture: "z", step: 0, bad: false }, { words: "aa", fixture: "aa", step: 0, bad: false }, { words: "the service does not answer", fixture: "down", step: 0, bad: true }]);
  assert.deepEqual([previews.activities[0].fixture, previews.widgets[0].widget.title, previews.widgets.length], ["z", "Z", 2]);
});

test("a moment in words has what stands on the card, the tile and the alert", () => {
  const [one, down] = told({ works: [good([card({ value: "5", icon: "star" })], tile(), { alerts: [{ title: "Ping", body: "x".repeat(300) }] })], down: [bad] });
  assert.match(described(one), /^See it when all goes well \(works, step 1\): a card “C · 5”, a widget “T · Stars · 1”, an alert “Ping · x+…”$/);
  assert.equal(described(down), "See it when the service does not answer (down, step 1): the problem “The service answered 503.”");
});

test("every plugin here opens with a good day in words of its own", () => {
  for (const folder of folders().filter((folder) => /^(plugins|recipes)/.test(folder.slice(kit.length)))) {
    const all = moments(readEntry(folder));
    assert.ok(all.length > 1 && !all[0].bad, folder);
    // "See it when alert" is no sentence.
    for (const { words, fixture } of all) assert.match(words, /\S \S/, `${folder}: give ${fixture}.json a title`);
  }
});
