// What the store shows of a plugin: the days in its fixtures, the best one first. Nobody makes a picture; the app and the website draw these.
import { results } from "./read.mjs";

export const MOST = 7, TITLE = 60;
const named = (names, words) => Object.fromEntries(names.split(" ").map((name) => [name, words]));
/** The end of "See it when …" for the names that many fixtures have, on a good day and on one with a problem. */
const GOOD = { ...named("works example", "all goes well"), "only-the-widget": "there is no card now", "nobody-yet": "there are none yet" };
const BAD = {
  ...named("no-answer service-is-down service-down down offline", "the service does not answer"), ...named("too-many-requests rate-limited limit-used-up", "it has to wait its turn"),
  ...named("wrong-key refused-key wrong-token", "the key is refused"), ...named("no-key without-a-key", "the key is missing"), "wrong-name": "the name is wrong", "wrong-id": "the ID is wrong",
};
/** A title ends a sentence on one line. */
export const isTitle = (text) => typeof text === "string" && [...text].length <= TITLE && /^\S(.*[^\s.])?$/u.test(text);
const wordsFor = ({ title, fixture, problem }) => (isTitle(title) ? title : (problem ? BAD : GOOD)[fixture] ?? fixture.replace(/[-_]+/g, " "));

/** As the app ends a card: the word for the work goes, and what is done has gone all the way. */
const finished = ({ status, ...card }, state) => (state === "done" && card.progress !== undefined ? { ...card, progress: 1 } : card);

/** The steps of all fixtures as results() has them, with `cards`: what is in the island, and a card that ends with last words still shows those. */
export function days(entry) {
  const live = new Map();
  return results(entry).map((run) => {
    if (run.step === 0) live.clear();
    for (const card of run.activities) live.set(card.id, card);
    const last = run.ended.filter(({ id, state }) => state && live.has(id)).map(({ id, ...words }) => ({ ...finished(live.get(id), words.state), ...words }));
    return { ...run, cards: [...run.activities, ...last].filter(({ state }) => state !== "none") };
  });
}

/** Of two, the later one wins only if it is better. */
const best = (all, worth) => all.reduce((a, b) => (a && worth(a) >= worth(b) ? a : b), undefined);
const isOver = ({ cards }) => cards.some(({ state }) => state === "failed" || state === "done");
/** The plugin's own colour: what it always has, or had first. Another one is often for a day on which something is wrong. */
export const tintOf = ({ json }, all) => [json.widget?.tint, json.activity?.tint, ...all.flatMap(({ widgets }) => widgets).concat(all.flatMap(({ cards }) => cards)).map(({ tint }) => tint)]
  .find((tint) => typeof tint === "string" && !tint.includes("{")) ?? "accent";
/** The points of the longest line in it. At the first look of all it has one or none, and that is an empty box. */
const longest = (value) => (value !== null && typeof value === "object" ? Math.max(0, ...Object.entries(value).map(([key, one]) => (["history", "data"].includes(key) && Array.isArray(one) ? one.length : longest(one)))) : 0);
/** Of two days that are alike otherwise, the one with a chart, and then the one with more of it. */
const drawn = ({ cards, widgets }) => { const points = longest([cards, widgets]); return points > 1 ? 0.5 + points / 1000 : 0; };
/** How much of a plugin a good day shows. A card is what this is about, and most have a tile beside it. */
const worthIn = (tint) => (day) => (day.cards.length ? 16 : 0) + (day.widgets.length ? 8 : 0) + (tint !== "grey" && [...day.cards, ...day.widgets].some((one) => (one.tint ?? tint) !== tint) ? 0 : 4)
  + (isOver(day) ? 0 : 2) + (/^(en|$)/.test(day.locale ?? "") ? 1 : 0);
/** Within one fixture an alert counts as much as a card: it is what the fixture is named after. */
const telling = (day) => (day.cards.length || day.alerts.length ? 16 : 0) + (day.widgets.length ? 8 : 0) + (isOver(day) ? 0 : 4) + (day.alerts.length ? 2 : drawn(day));
const isShown = ({ cards, widgets, alerts }) => cards.length + widgets.length + alerts.length > 0;

/**
 * Up to seven `{ words, fixture, step, bad, day }`, one of each fixture: good days first and the one that shows most before all others, then the days on
 * which something is wrong. `words` ends the sentence "See it when …".
 */
export function moments(entry) {
  const all = days(entry), worth = worthIn(tintOf(entry, all)), length = ({ fixture }) => fixture.split("-").length;
  const found = [...Map.groupBy(all, ({ fixture }) => fixture).values()].flatMap((steps) => {
    // A fixture that ends with a problem is about that problem.
    const day = steps.at(-1).problem ? steps.at(-1) : best(steps.filter((one) => !one.problem && isShown(one)), telling);
    return day ? [{ words: wordsFor(day), day }] : [];
  });
  const good = found.filter(({ day }) => !day.problem).sort((a, b) => worth(b.day) + drawn(b.day) - worth(a.day) - drawn(a.day) || length(a.day) - length(b.day));
  const bad = found.filter(({ day }) => day.problem);
  // The best day of all may stand before the problem that its fixture is about.
  const top = best(all.filter((one) => !one.problem && isShown(one)), worth);
  if (top && !(good.length && worth(good[0].day) >= worth(top))) good.unshift({ words: GOOD.works, day: top });
  const words = new Set(), once = [...good.slice(0, MOST - Math.min(bad.length, 2)), ...bad].filter((one) => !words.has(one.words) && words.add(one.words));
  return once.slice(0, MOST).map(({ words, day }) => ({ words, fixture: day.fixture, step: day.step, bad: Boolean(day.problem), day }));
}

const SAYS = new Set(["title", "value", "label", "text", "subtitle", "status", "detail", "body"]);
const texts = (value) => (value === null || typeof value !== "object" ? [] : Object.entries(value).flatMap(([key, one]) => (typeof one === "object" ? texts(one) : SAYS.has(key) ? [String(one)] : [])));
const quoted = (value) => { const all = [...[...new Set([value.title, value.value, ...texts(value)].filter((one) => one !== undefined).map(String))].join(" · ")]; return `“${all.length > 160 ? `${all.slice(0, 159).join("")}…` : all.join("")}”`; };
/** One moment in words, for whoever reads the check of a pull request: what stands on the card, the tile and the alert. */
export function described({ words, fixture, step, day: { problem, cards, widgets, alerts } }) {
  const shown = [["card", cards], ["widget", widgets], ["alert", alerts]].flatMap(([what, all]) => (all.length ? [`${all.length > 1 ? `${all.length} ${what}s, the first` : `${what === "alert" ? "an" : "a"} ${what}`} ${quoted(all[0])}`] : []));
  return `See it when ${words} (${fixture}, step ${step + 1}): ${problem ? `the problem ${quoted({ text: problem })}` : shown.join(", ")}`;
}
