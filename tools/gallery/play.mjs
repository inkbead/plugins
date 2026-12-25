// Plays a recipe's fixtures and says where what it really shows differs from what the expected files claim. check.mjs runs this as a process of its own:
// a stranger wrote the recipe and the answers, so one that never ends or takes all memory has to be stopped from outside.
//   node play.mjs <folder> <recipe file> <name of a fixture>...   prints [[<file>, <what is wrong>, <isDifference>, <isUnsure>]]
// It reads the files itself: on a Mac, what spawnSync writes to a child's input sometimes never ends, one time in thirty with 400 KB.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "../schema/check.mjs";
import { play, request } from "../schema/recipe.mjs";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const shown = (value) => { const text = JSON.stringify(value) ?? "nothing", all = [...text]; return all.length > 200 ? `${all.slice(0, 199).join("")}…` : text; };
/** Times and sums are written by the system's own tables: some have a narrow space or a leading zero where others have none. */
const same = (a, b) => a === b || (typeof a === "number" && typeof b === "number" && a.toPrecision(9) === b.toPrecision(9))
  || (typeof a === "string" && typeof b === "string" && plain(a) === plain(b));
const plain = (text) => text.replace(/[\u00a0\u202f]/g, " ").replace(/\b0(?=\d:\d\d)/g, "");

/**
 * Whether a text of the app can be the same as `real` in another language, where recipe.mjs writes how long something takes with English letters: the same
 * numbers in the same order, a few letters of that language beside them, and everything else as it is.
 */
function isInWords(real, claimed, locale) {
  if (typeof real !== "string" || typeof claimed !== "string") return false;
  const [zero] = new Intl.NumberFormat(locale.replace("_", "-")).format(0), digits = (text) => text.replace(/\P{Nd}/gu, "").replace(/\P{ASCII}/gu, (digit) => digit.codePointAt(0) - zero.codePointAt(0));
  const parts = plain(real).split(/(-?\p{Nd}[\p{Nd}.,\s]*[dhms](?: \p{Nd}+[dhms])?)(?![\p{L}\p{N}])/u);
  const found = parts.length > 1 && new RegExp(`^${parts.map((part, i) => (i % 2 ? "([\\p{L}\\p{M}\\p{Cf}\\p{Nd}\\s.,'’…-]{1,24})" : RegExp.escape(part))).join("")}$`, "u").exec(plain(claimed));
  // One that was cut off has fewer numbers.
  return Boolean(found) && found.slice(1).every((text, i) => (text.endsWith("…") ? digits(parts[2 * i + 1]).startsWith(digits(text)) && digits(text) !== "" : digits(parts[2 * i + 1]) === digits(text)));
}

/** Every place where two values differ: `[path, really, claimed]`. */
function* differences(real, claimed, at = "") {
  if (Array.isArray(real) && Array.isArray(claimed)) for (let i = 0; i < Math.max(real.length, claimed.length); i++) yield* differences(real[i], claimed[i], `${at}[${i}]`);
  else if (isObject(real) && isObject(claimed)) for (const key of [...new Set([...Object.keys(real), ...Object.keys(claimed)])].sort()) yield* differences(real[key], claimed[key], at ? `${at}.${key}` : key);
  else if (!same(real, claimed)) yield [at, real, claimed];
}

/** What keeps a fixture from being played at all, in the app too. */
function unfit(recipe, { now, settings = {}, locale = "en_US", timeZone = "UTC", steps }) {
  if (typeof now !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/i.test(now) || Number.isNaN(Date.parse(now))) return 'needs "now", the time at which it is played, such as "2026-12-23T12:00:00Z"';
  if (!isObject(settings)) return "settings must be an object";
  try { new Intl.DateTimeFormat(String(locale).replace("_", "-"), { timeZone }); } catch { return "has a locale or a timeZone that does not exist"; }
  if (!Array.isArray(steps) || !steps.every((step) => isObject(step) && ["number", "undefined"].includes(typeof step.after) && (step.status === undefined || Number.isInteger(step.status)) && (step.headers === undefined || (isObject(step.headers) && Object.values(step.headers).every((value) => typeof value === "string"))))) {
    return 'needs "steps", a list of { "after": seconds, "status": number, "headers": { … }, "body": the answer }';
  }
  const missing = (recipe.settings ?? []).find(({ key, type, required, default: usual }) => required && type !== "info" && [undefined, null, ""].includes(settings[key] ?? usual));
  return missing && `needs settings.${missing.key}, because ${JSON.stringify(missing.label)} is required`;
}

const [folder, main, ...names] = process.argv.slice(2), read = (path) => readFileSync(join(folder, path), "utf8"), text = read(main), recipe = JSON.parse(text), found = [];
for (const name of names) {
  const file = `fixtures/${name}.json`, fixture = JSON.parse(read(file)), say = (message, ...more) => found.push([file, message, ...more]);
  const wrong = isObject(fixture) ? unfit(recipe, fixture) : "must be an object";
  if (wrong) { say(`${wrong}.`); continue; }
  const asks = request(recipe, fixture.settings), claims = JSON.parse(read(`fixtures/${name}.expected.json`))?.steps ?? [];
  const isForeign = !/^(en|$)/.test(fixture.locale ?? "") && /\|\s*duration\b/.test(text);
  const all = play(recipe, fixture, check).flatMap((output, i) => {
    const { problem } = output, real = { ...(problem === undefined ? { output } : { problem }), ...(asks && { request: { url: asks.url, query: asks.query } }) };
    // The rest is shown without it, so nobody would notice.
    if (output.left?.length) say(`step ${i + 1}: the app leaves out what the answer has wrong for its place: ${[...new Set(output.left)].slice(0, 3).join("; ")}`, false, true);
    // What the app would not put up is no picture either.
    for (const [kind, value] of problem === undefined ? [...[...output.activities, ...output.pushes].map((card) => ["activity", card]), ...(output.widget ? [["widget", output.widget]] : [])] : []) {
      const [error] = check(kind, value, { source: "recipe" }).errors;
      if (error) say(`step ${i + 1}: the app refuses this ${kind === "widget" ? "tile" : "card"}: ${error.path} ${error.message}`);
    }
    return [...differences(real, claims[i])].map((one) => [i, ...one, isForeign && isInWords(one[1], one[2], fixture.locale)]);
  }).sort((a, b) => a[4] - b[4]);
  // The first say what is wrong, and what is certainly wrong comes before what may be. Two hundred more would only hide them.
  for (const [i, path, real, claimed, isUnsure] of all.slice(0, 3)) say(`step ${i + 1}: ${path || "all of it"} is really ${shown(real)}, and the expected file claims ${shown(claimed)}`, true, isUnsure);
  if (all.length > 3) say(`${all.length - 3} more fields differ`, true, all[3][4]);
}
process.stdout.write(JSON.stringify(found));
