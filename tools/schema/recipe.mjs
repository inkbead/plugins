// What a recipe makes of an answer: RecipeLanguage.swift and RecipeEngine.swift of the app, once more in JavaScript. The checker of the gallery plays
// every fixture with it, and the website draws with it what somebody pastes. The app is right: where the two differ, this file is wrong.
// Nothing here says what is wrong with a recipe. rules.mjs has read it before.
// ../../conformance/vectors/recipes.json holds what the app itself makes of a few hundred recipes: test/recipe.test.mjs plays them.
import { characters, checkPath, ruleNames, singleName, templateParts } from "./language.mjs";

const has = (value) => value !== undefined && value !== null, isObject = (value) => has(value) && typeof value === "object" && !Array.isArray(value);
const list = (value) => (Array.isArray(value) ? value : []);
/** What `key` of an object is, and nothing that every object has, such as `constructor`. */
const at = (object, key) => (isObject(object) && Object.hasOwn(object, key) ? object[key] : undefined);
const written = (value) => JSON.stringify(value ?? null, (_, one) => (isObject(one) ? Object.fromEntries(Object.keys(one).sort().map((key) => [key, one[key]])) : one));
/** A number as Swift writes it: a very large or small one with its power of ten. */
const digits = (n) => (Number.isInteger(n) && Math.abs(n) < 1e15 ? String(n) : Math.abs(n) > 2 ** 53 || Math.abs(n) < 1e-4 ? n.toExponential().replace(/e([+-])(\d)$/, "e$10$2") : `${n}${Number.isInteger(n) ? ".0" : ""}`);
const plain = (value) => (!has(value) ? "" : typeof value === "object" ? written(value) : typeof value === "number" ? digits(value) : String(value));
const truthy = (value) => (Array.isArray(value) ? value.length > 0 : isObject(value) ? Object.keys(value).length > 0 : Boolean(value));
/** Blanks in one line, as Swift's CharacterSet.whitespaces has them, and with the ends of lines. */
const BLANK = String.raw`\t \u00a0\u1680\u2000-\u200b\u202f\u205f\u3000`, SPACE = String.raw`${BLANK}\n-\r\u0085\u2028\u2029`;
const edges = (blank) => { const all = new RegExp(`^[${blank}]+|[${blank}]+$`, "g"); return (text) => text.replace(all, ""); }, trimmed = edges(BLANK), stripped = edges(SPACE);
const LINE = /\r\n|[\n\v\f\r\u0085\u2028\u2029]/;
/** A text that is a number to Swift: also 0x1F and 0x1p3, and not 0b1. */
function numberOf(text) {
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return Number.isFinite(Number(text)) ? Number(text) : undefined;
  const [, sign, whole, part = "", power = 0] = /^([+-]?)0x([\da-f]+)(?:\.([\da-f]+))?(?:p([+-]?\d+))?$/i.exec(text) ?? [];
  const number = whole && Number(`0x${whole}${part}`) * 2 ** (power - 4 * part.length) * (sign === "-" ? -1 : 1);
  return Number.isFinite(number) ? number : undefined;
}
const numeric = (value) => (typeof value === "number" ? value : typeof value === "string" ? numberOf(trimmed(value)) : undefined);
/** To the nearest whole number, and from the middle away from zero. */
const rounded = (n) => Math.sign(n) * Math.round(Math.abs(n));

function compare(a, op, b) {
  // Two ways to write one letter are one text to Swift.
  if (op === "==" || op === "!=") return (written(a).normalize() === written(b).normalize()) === (op === "==");
  if (typeof a !== typeof b || !["number", "string"].includes(typeof a)) return false;
  return { ">": a > b, ">=": a >= b, "<": a < b, "<=": a <= b }[op];
}

// ---- Paths ----

const NAME = String.raw`[\p{Alphabetic}\p{N}_-]+`, QUOTED = String.raw`'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"`;
/** .length() | .key | [*] | ['key'] | [n] | [?…] */
const STEPS = new RegExp(String.raw`\.(length)\(\)|\.(${NAME})|\[ *(?:(\*)|(${QUOTED})|(-?\d+)|\?((?:${QUOTED}|\[(?:${QUOTED})\]|[^\]'"[])*)) *\]`, "gu");
const CHOICE = new RegExp(String.raw`^ *\(? *@((?:\.${NAME}|\[(?:${QUOTED})\])+) *(?:(==|!=|>=|<=|>|<) *(.*?))? *\)? *$`, "u");
const unquoted = (text) => text.slice(1, -1).replace(/\\(.)/gs, "$1");
const word = (text) => (/^['"]/.test(text) ? unquoted(text) : /^(true|false|null)$/.test(text) ? JSON.parse(text) : Number(text));

function steps(path) {
  return [...path.matchAll(STEPS)].map(([, length, key, all, quoted, index, choice]) => {
    if (length) return { length };
    if (all) return { all };
    if (index) return { index: Number(index) };
    if (choice === undefined) return { key: key ?? unquoted(quoted) };
    const [, keys, op, value] = CHOICE.exec(choice);
    return { keys: [...keys.matchAll(new RegExp(`\\.(${NAME})|\\[(${QUOTED})\\]`, "gu"))].map(([, name, text]) => name ?? unquoted(text)), op, value: op && word(value) };
  });
}
const step = (it) => (node) => {
  if (it.length) return typeof node === "string" ? [characters(node).length] : has(node) && typeof node === "object" ? [Object.keys(node).length] : [];
  if (it.all) return Array.isArray(node) ? node : isObject(node) ? Object.keys(node).sort().map((key) => node[key]) : [];
  if (it.key !== undefined) return isObject(node) && Object.hasOwn(node, it.key) ? [node[it.key]] : [];
  if (it.index !== undefined) return Array.isArray(node) && node.at(it.index) !== undefined ? [node.at(it.index)] : [];
  return list(node).filter((item) => {
    const found = it.keys.reduce(at, item);
    return it.op ? compare(found, it.op, it.value) : found !== undefined;
  });
};
const nodes = (path, root) => path.reduce((found, it) => found.flatMap(step(it)), [root]);

// ---- Rules ----

const TOKENS = /headers\.[\w.-]+|[A-Za-z_][\w.]*|\d[\p{N}.]*|'[^']*'|"[^"]*"|[=!<>]=|[-+*/()<>]/gu;
/** What `players > 100 and status == 200` comes to. */
function reckon(text, lookup) {
  const tokens = text.match(TOKENS) ?? [];
  let at = 0;
  const take = (...words) => words.includes(tokens[at]) && tokens[at++];
  const chain = (next, words, join) => { let left = next(); for (let op; (op = take(...words));) left = join(left, op, next()); return left; };
  const sums = (a, op, b) => {
    if (typeof a !== "number" || typeof b !== "number") return null;
    const result = { "+": a + b, "-": a - b, "*": a * b, "/": a / b }[op];
    return Number.isFinite(result) ? result : null;
  };
  const either = () => chain(both, ["or"], (a, _, b) => truthy(a) || truthy(b)), both = () => chain(not, ["and"], (a, _, b) => truthy(a) && truthy(b));
  const not = () => {
    if (take("not")) return !truthy(not());
    const left = sum(), op = take("==", "!=", ">=", "<=", ">", "<");
    return op ? compare(left, op, sum()) : left;
  };
  const sum = () => chain(product, ["+", "-"], sums), product = () => chain(one, ["*", "/"], sums);
  const one = () => {
    const token = tokens[at++] ?? "";
    if (token === "(") { const inner = either(); at++; return inner; }
    if (token === "-") { const value = one(); return typeof value === "number" ? -value : null; }
    if (/^['"]/.test(token)) return token.slice(1, -1);
    if (/^\d/.test(token)) return Number(token);
    return ["true", "false"].includes(token) ? token === "true" : lookup(token) ?? null;
  };
  return either();
}

// ---- Texts ----

function dateOf(value) {
  if (typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?([Zz]|[+-]\d\d:?\d\d)$/.test(value) && Date.parse(value)) return new Date(value);
  const number = numeric(value);
  return number === undefined || Math.abs(number) >= 1e14 ? undefined : new Date(Math.abs(number) >= 1e11 ? number : number * 1000);
}
const UNITS = [["d", 86400], ["h", 3600], ["m", 60], ["s", 1]];
/** The two largest units that there are: 1h 12m, 45s, 3d 4h. shortcut: the letters of English in every language; play.mjs knows, and the pages play in English. */
function duration(seconds, locale) {
  if (Math.abs(seconds) >= 1e12) return "";
  const whole = Math.abs(rounded(seconds)), first = UNITS.findIndex(([, size]) => whole >= size), second = UNITS.find(([, size], i) => i > first && whole % UNITS[first]?.[1] >= size);
  if (first < 0) return "0s";
  const [name, size] = UNITS[first], all = second ? roundedEven(whole / second[1]) * second[1] : whole;
  return `${seconds < 0 ? "-" : ""}${format(Math.floor(all / size), locale, {})}${name}${second ? ` ${(all % size) / second[1]}${second[0]}` : ""}`;
}
const roundedEven = (n) => (n % 1 === 0.5 ? 2 * Math.round(n / 2) : Math.round(n));
const SPANS = [["week", 604_800], ["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];
/** Whole months of the calendar from one date to another, as many as fit. */
function monthsBetween(from, to) {
  const months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth(), then = new Date(from);
  then.setUTCDate(1);
  then.setUTCMonth(then.getUTCMonth() + months);
  then.setUTCDate(Math.min(from.getUTCDate(), new Date(Date.UTC(then.getUTCFullYear(), then.getUTCMonth() + 1, 0)).getUTCDate()));
  return months - (months > 0 && then > to ? 1 : months < 0 && then < to ? -1 : 0);
}
/** What the clock on the wall says there, as if it were UTC: months are counted from midnight to midnight of a place. */
function onTheWall(date, timeZone) {
  const at = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(date).map(({ type, value }) => [type, +value]));
  return new Date(Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute, at.second, new Date(date).getUTCMilliseconds()));
}
function relative(date, now, locale, timeZone) {
  const seconds = (date - now) / 1000, months = monthsBetween(onTheWall(now, timeZone), onTheWall(date, timeZone)), [unit, size] = SPANS.find(([, size]) => Math.abs(seconds) >= size) ?? SPANS.at(-1);
  const [count, name] = Math.abs(months) >= 12 ? [months / 12, "year"] : months ? [months, "month"] : [seconds / size, unit];
  return new Intl.RelativeTimeFormat(locale, { style: "narrow" }).format(Math.trunc(count) || 0, name);
}
/** What a machine reads: 1234.5 without its thousands marked. */
const MACHINE = "en-US-u-nu-latn";
const format = (n, locale, options) => new Intl.NumberFormat(locale, { roundingMode: "halfEven", ...(locale === MACHINE && { useGrouping: false }), ...options }).format(n);
/** In full while it is short, then the shorter of three digits and one decimal: 2,985, 12.3K, 123K, 1.2M. */
function compact(n, locale) {
  if (Math.abs(n) < 999.5) return format(n, locale, { maximumSignificantDigits: 3 });
  // Rounded first, or 9,999.6 would be 10,000 beside a 10K.
  const whole = Math.sign(n) * roundedEven(Math.abs(n));
  if (Math.abs(whole) < 10_000) return format(whole, locale, { maximumFractionDigits: 0 });
  const [three, decimal] = [{ maximumSignificantDigits: 3 }, { maximumFractionDigits: 1 }].map((how) => format(whole, locale, { notation: "compact", ...how }));
  return three.length < decimal.length ? three : decimal;
}
const money = (n, code, locale) => (locale === MACHINE ? (text) => text.replace(/^(-?)(\D+)(?=\d)/, "$1$2\u00a0") : (text) => text)(format(n, locale, {
  style: "currency", currency: code.toUpperCase(), currencyDisplay: "narrowSymbol",
  // Cents matter below 100,000 and not above; a coin worth a fraction of a cent keeps four digits that mean something.
  ...(Math.abs(n) >= 100_000 ? { maximumFractionDigits: 0 } : n !== 0 && Math.abs(n) < 0.1 && { maximumSignificantDigits: 4 }),
}));
const escaped = (text) => encodeURIComponent(text.toWellFormed()).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
/** For a setting that is part of an address: it may bring its own / and ?, but never a # or a space. "100%" is no escape, "%20" is one. */
const escapedPath = (text) => escaped(text).replace(/%(2F|3F|26|3D|3A|40|2B|2C|3B|25)/g, decodeURIComponent).replace(/%(?![\da-f]{2})/gi, "%25");
const HOST = /^(?=.{1,253}(:|$))[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*(:\d{1,5})?$|^\[[0-9a-f:.]+\](:\d{1,5})?$/;
const hostOf = (text) => { const host = text.toLowerCase(); return HOST.test(host) ? host : undefined; };

const LIVE = 20, KEPT = 480, DRAWN = 120;
const thinned = (values) => {
  if (values.length <= DRAWN) return values;
  const size = values.length / DRAWN;
  // Divided first: two very large numbers have no sum.
  return Array.from({ length: DRAWN }, (_, i) => { const group = values.slice(Math.floor(i * size), Math.max(Math.floor((i + 1) * size), Math.floor(i * size) + 1)); return i === DRAWN - 1 ? values.at(-1) : group.reduce((sum, value) => sum + value / group.length, 0); });
};
/** Everything in a value, the value itself too. */
const inside = (value) => [value, ...(has(value) && typeof value === "object" ? Object.values(value).flatMap(inside) : [])];
const isSeries = (value) => isObject(value) && typeof value.from === "string" && !("type" in value);

const names = (value) => inside(value).flatMap((text) => (typeof text === "string" && text.includes("{{") ? templateParts(text).flatMap((part) => part.name ?? []) : []));
const clipped = (text, limit) => { const c = characters(text); return !limit || c.length <= limit ? text : `${trimmed(c.slice(0, limit - 1).join(""))}…`; };

function filtered(value, filters, { locale, timeZone, now }, lookup) {
  // The number behind the text so far, so `| compact | sign` still knows the sign.
  // Plus nothing: a minus sign before a zero goes.
  const signless = (n) => (n === undefined ? n : n + 0);
  let number = signless(numeric(value));
  for (const filter of filters) {
    const [name, given] = filter.split(/:(.*)/s).map((text) => text.trim()), argument = given?.replace(/^(['"])(.*)\1$/s, "$2");
    if (name === "default") { if (plain(value) === "") { value = argument; number = numberOf(argument); } } else if (name === "upper") value = plain(value).toLocaleUpperCase(locale);
    else if (name === "lower") value = plain(value).toLocaleLowerCase(locale);
    else if (name === "truncate") value = clipped(plain(value), Number(argument));
    else if (name === "relative" || name === "time") {
      const date = dateOf(value);
      if (date) value = name === "time" ? new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone }).format(date).replace(/ (?=[ap]\.?m)/i, "\u202f") : relative(date, now, locale, timeZone);
    } else if (name === "sign") {
      if (number !== undefined) value = typeof value === "string" ? (number > 0 && !value.startsWith("+") ? `+${value}` : value) : format(number, locale, { signDisplay: "exceptZero", maximumFractionDigits: 6 });
    } else {
      const n = signless(numeric(value) ?? number);
      if (n === undefined) continue;
      // What comes to 0 has no sign: "-0" and "+0" say less than "0".
      number = Math.abs(n) <= { number: 0.005, percent: 0.0005 }[name] ? 0 : n;
      if (name === "round") { const scale = 10 ** argument; value = number = Number.isFinite(n * scale) ? rounded(n * scale) / scale + 0 : n; } else value = {
        number: () => format(number, locale, { maximumFractionDigits: 2 }), compact: () => compact(n, locale),
        percent: () => format(number, locale, { style: "percent", maximumFractionDigits: 1 }), duration: () => duration(n, locale), currency: () => money(n, plain(lookup(argument)) || argument, locale),
      }[name]();
    }
  }
  return plain(value);
}
const render = (text, where, lookup) => templateParts(text).map((part) => (typeof part === "string" ? part : filtered(lookup(part.name), part.filters, where, lookup))).join("");
/** For what a machine reads. */
const machine = (where) => ({ ...where, locale: MACHINE });

/** The first bytes of the SHA-256 of a text. By hand, because a page can only have it from the browser later, and this file runs in both. */
function sha256(text, count) {
  const word = (n) => n | 0, turn = (n, by) => (n >>> by) | (n << (32 - by)), primes = [];
  for (let n = 2; primes.length < 64; n++) if (primes.every((prime) => n % prime)) primes.push(n);
  const part = (root) => (n) => word((n ** root % 1) * 2 ** 32), K = primes.map(part(1 / 3)), H = primes.slice(0, 8).map(part(1 / 2));
  const bytes = new TextEncoder().encode(text), blocks = Math.ceil((bytes.length + 9) / 64), data = new DataView(new ArrayBuffer(blocks * 64));
  bytes.forEach((byte, i) => data.setUint8(i, byte));
  data.setUint8(bytes.length, 0x80);
  data.setUint32(blocks * 64 - 4, bytes.length * 8);
  for (let block = 0; block < blocks; block++) {
    const w = Array.from({ length: 16 }, (_, i) => data.getInt32(block * 64 + i * 4));
    for (let i = 16; i < 64; i++) w[i] = word(w[i - 16] + w[i - 7] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ (w[i - 2] >>> 10)));
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const one = h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i], two = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
      [a, b, c, d, e, f, g, h] = [word(one + two), a, b, c, word(d + one), e, f, g];
    }
    [a, b, c, d, e, f, g, h].forEach((n, i) => { H[i] = word(H[i] + n); });
  }
  return H.map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("").slice(0, count * 2);
}
/** Two entries must not end up with one id, so what an id cannot hold, or has no room for, still counts. */
function idOf(given) {
  const text = stripped(given), id = text.replace(/[^\w.:-]/gu, "-").replace(/^[^A-Za-z0-9]+/, "");
  if (!text) return undefined;
  return id && id.length <= 64 && /^[\0-\x7f]*$/.test(text) ? id : `${id.slice(0, 51) || "id"}-${sha256(text, 6)}`;
}

/** An address, or nothing when a value should name its host and does not. */
function address(text, where, lookup) {
  let made = "";
  for (const part of templateParts(text)) {
    if (typeof part === "string") { made += part; continue; }
    const value = filtered(lookup(part.name), part.filters, machine(where), lookup);
    if (made === "https://") {
      const host = hostOf(value);
      if (!host) return undefined;
      made += host;
    } else if (made === "") made = value;
    // After a ? it is a parameter's value, or the end of one, unless it stands where a parameter begins. What a person copied from an address keeps its %2F.
    else made += !part.name.startsWith("settings.") ? escaped(value) : made.includes("?") && !/[?&]$/.test(made) ? escaped(value).replace(/%25(?=[\da-f]{2})/gi, "%") : escapedPath(value);
  }
  return made || undefined;
}

// ---- An object of the recipe with every template filled in ----

const NUMBERS = new Set("progress ttl current total min max lines max_rows v".split(" ")), LISTS = new Set(["actions", "items", "layout"]), SIDES = ["home", "away"], SERIES = ["data", "history"];
const isNumber = ({ key, type, parent }) => NUMBERS.has(key) || (key === "value" && ["gauge", "progress"].includes(type)) || (!key && SERIES.includes(parent));
const isRequired = ({ key, type, parent }) => key === "title" || (key === "value" && type === "stat") || (key === "text" && ["text", "header"].includes(type)) || (!key && parent === "labels");
/** It is an object or a list of its own, which an answer can also bring ready made. */
const hasParts = ({ key, parent }) => LISTS.has(key || parent) || ["labels", "steps", "timer"].includes(key) || (key === "score" && !SIDES.includes(parent));
/** The most characters of a field, the same as the app allows. */
const most = ({ key, type, parent }) => ({ "text header": 60, "detail header": 80, "text badge": 16, "text gauge": 6, "label stat": 24, "value stat": 12 })[`${key} ${type}`]
  ?? (key === "value" ? (["list", "items"].includes(parent) ? 12 : 16) : !key && parent === "labels" ? 16 : { text: 280, title: 40, subtitle: 200, body: 200, detail: 500, status: 16, label: 24, clock: 10, name: 12 }[key]);
const FIELDS = {
  card: new Set("id title subtitle value progress template icon tint state actions priority ttl url detail status history steps timer score layout group sound sensitive".split(" ")),
  tile: new Set("title icon tint url layout sensitive".split(" ")),
};

/** Each value to the type and length its field takes. `place`: its `key`, empty for an entry of a list, the `type` of its block, and the `parent` that holds it. */
function filled(object, where, lookup, series) {
  const each = (value, place) => {
    if (typeof value === "string") return value.includes("{{") ? fill(value, place) : value;
    if (Array.isArray(value)) {
      const all = value.map((item) => each(item, { key: "", type: place.type, parent: place.key })).filter((item) => item !== undefined);
      // A chart of text, or before the first number, would be an empty box.
      const drawn = all.filter((item) => !(item?.type === "chart" && !list(item.data).length));
      return drawn.length ? drawn : all;
    }
    if (isSeries(value)) return series(value.from, value.window ?? 3600);
    if (!isObject(value)) return value;
    const type = plain(value.type), parent = type || place.key || place.parent;
    const made = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, each(item, { key, type, parent })]).filter(([, item]) => item !== undefined));
    // No date yet is no clock, not a card that is refused; and one step too many is still all of them.
    if (place.key === "timer" && !("ends_at" in made) && !("started_at" in made)) return undefined;
    if (typeof made.current === "number" && typeof made.total === "number") made.current = Math.min(Math.max(made.current, 0), made.total);
    return made;
  };
  const fill = (text, place) => {
    const { key, type } = place, single = singleName(templateParts(text)), alone = single && lookup(single);
    if (single && !has(alone) && !isRequired(place)) return undefined;
    if (SERIES.includes(key)) return Array.isArray(alone) ? thinned(alone.map(numeric).filter((n) => n !== undefined)) : undefined;
    if (hasParts(place) || SIDES.includes(key)) {
      if (has(alone) && typeof alone === "object") return alone;
      if (hasParts(place)) return undefined;
    }
    const read = () => (single ? alone : render(text, machine(where), lookup));
    if (isNumber(place)) {
      const number = numberOf(render(text, machine(where), lookup));
      if (number === undefined) return undefined;
      return ["progress", "value"].includes(key) ? Math.min(Math.max(number, 0), 1) : ["min", "max", ""].includes(key) ? number : rounded(number);
    }
    if (["sensitive", "paused"].includes(key)) return truthy(read()) && read() !== "false";
    if (["ends_at", "started_at"].includes(key)) return dateOf(read())?.toISOString().replace(/\.000Z$/, "Z");
    // A side without a name is its score.
    if (SIDES.includes(key)) return numeric(read()) ?? { score: plain(read()) };
    if (["url", "src"].includes(key) || (key === "icon" && text.includes("://"))) return address(text, where, lookup);
    if (key === "id") return idOf(render(text, where, lookup));
    let words = stripped(render(text, where, lookup));
    if (key === "detail" && !type) words = words.split(LINE).slice(0, 6).join("\n");
    else if (!(key === "text" && type === "text")) words = words.split(LINE).filter(Boolean).join(" ");
    return words ? clipped(words, most(place)) : isRequired(place) ? "–" : undefined;
  };
  return each(object, { key: "", type: "", parent: "" });
}
// ---- What a service sent that is wrong for its place ----

/** The first link in `value` that the app would not open, or image it would not load: `{ path, message }`. */
function badLink(value, hosts, openHosts, path = "") {
  if (!has(value) || typeof value !== "object") return undefined;
  const isOn = (all, link) => { try { const url = new URL(stripped(link)); return url.protocol === "https:" && !url.username && !url.password && all.includes(url.host); } catch { return false; } };
  for (const [key, one] of Array.isArray(value) ? value.entries() : Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const place = Array.isArray(value) ? `${path}[${key}]` : path ? `${path}.${key}` : key;
    if (typeof one !== "string") { const found = badLink(one, hosts, openHosts, place); if (found) return found; } else if (key === "url" && !isOn([...hosts, ...openHosts], one)) {
      return { path: place, message: `${one} is not on one of the recipe's hosts; add it to openHosts` };
    } else if ((key === "src" || key === "icon") && one.includes("://") && !isOn(hosts, one)) return { path: place, message: `an image must be https on the recipe's own host, not ${one}` };
  }
  return undefined;
}
/** `value` without what stands at `path`, and without the part around it when there is nothing there, since it is needed. Nothing when `value` itself has to go. */
function without([key, ...rest], value) {
  if (key === undefined || !has(value) || (Array.isArray(value) ? !(key in value) : !has(at(value, key)))) return undefined;
  // One block is no row, but it is still a block.
  if (!rest.length && key === "items" && value.type === "row" && value.items.length === 1) return value.items[0];
  const part = without(rest, value[key]);
  if (Array.isArray(value)) return value.flatMap((one, i) => (i !== Number(key) ? [one] : part === undefined ? [] : [part]));
  return Object.fromEntries(Object.entries(value).flatMap(([name, one]) => (name !== key ? [[name, one]] : part === undefined ? [] : [[name, part]])));
}
/** 04's blocks need at least one, and Home cannot draw a tile without any. */
const EMPTY = [{ type: "text", text: "–" }];
/** `value` with only the faulty parts left out, never the whole of it. `faults` says what is wrong with it, the first thing first, and `notes` takes it for the author. */
function mended(value, faults, notes) {
  for (let round = 0; round < 300; round++) {
    // An entry that is not even the right kind goes before a list is found too long: the app cannot read it at all.
    const all = faults(value), fault = all.find(({ path }) => path.replace(/\[\d+\]$/, "") === all[0].path && path !== all[0].path) ?? all[0];
    if (!fault) return Array.isArray(value.layout) && !value.layout.length ? { ...value, layout: EMPTY } : value;
    notes.push(`${fault.path}: ${fault.message}`);
    const next = without(fault.path.split(/[.[\]]+/).filter(Boolean), value) ?? (fault.path === "layout" && written(value.layout) !== written(EMPTY) ? { ...value, layout: EMPTY } : undefined);
    if (!next) return value;
    value = next;
  }
  return value;
}

/** `patch` laid over `value`, as RFC 7386 has it. */
const merged = (value, patch) => {
  if (!isObject(patch)) return patch;
  const base = isObject(value) ? value : {};
  return Object.fromEntries([...Object.entries(base).filter(([key]) => !Object.hasOwn(patch, key)), ...Object.entries(patch).filter(([, one]) => one !== null).map(([key, one]) => [key, merged(at(base, key), one)])]);
};

/** It names `status` itself, so every answer is mapped and none is a failure. */
const readsStatus = ({ widget, activity, rules = [] }) => {
  const all = [...names([widget, activity, rules]), ...[activity?.when, ...rules.map(({ when }) => when)].filter(Boolean).flatMap((when) => [...ruleNames(when)])];
  return all.includes("status") || all.includes("prev.status");
};
/** The settings that go into the request, by the names people read. They are what to look at again when nothing is found. */
const asked = ({ source = {}, settings }) => { const all = names([source.url, source.headers, source.query, source.body]); return list(settings).filter(({ key }) => all.includes(`settings.${key}`)).map(({ label }) => label); };
const nothing = (labels) => new Error(labels.length ? `Nothing found. Check: ${labels.join(", ")}` : "Nothing found.");
const own = (object, { name }) => ({ title: name, ...object });

/** One answer, from the state after the one before. Throws an Error with the app's words when there is nothing to show. */
function map(recipe, answer, settings, last, where) {
  const now = where.now / 1000, { source = {}, extract = {}, rules = [] } = recipe, items = source.items && steps(source.items), json = answer.body;
  const check = asked(recipe), isMissing = readsStatus(recipe) && !(answer.status >= 200 && answer.status < 300);
  if (json === undefined && !isMissing && (Object.keys(extract).length || items)) throw new Error("The answer is not JSON.");

  const values = {};
  for (const [name, one] of Object.entries(extract)) {
    const { path, as, ...more } = typeof one === "string" ? { path: one } : one, key = /^\{\{ *settings\.([\w-]+) *\}\}$/.exec(path)?.[1], label = list(recipe.settings).find((field) => field.key === key)?.label ?? key;
    const typed = key ? plain(at(settings, key)) : path;
    // The recipe's own paths were read before. This one somebody typed.
    if (key && typed) try { checkPath(typed); } catch (error) { throw new Error(`${label}: ${error.message}.`); }
    const way = steps(typed), all = typed ? nodes(way, json ?? null) : [];
    let found = all.length ? (way.some(({ all }) => all) ? all : all[0]) : undefined;
    if (as === "number") found = numeric(found);
    else if (as === "text") found = has(found) ? plain(found) : undefined;
    else if (as === "bool" && found !== undefined) found = truthy(found) && found !== "false";
    if (has(found)) values[name] = found;
    else if ("default" in more) values[name] = more.default;
    else if (!isMissing) throw nothing(key ? [label] : check);
  }

  const windows = {}, series = { ...last.series };
  for (const { from, window = 3600 } of [recipe.widget, recipe.activity, ...rules.flatMap(({ set, push }) => [set, push])].flatMap(inside).filter(isSeries)) windows[from] = Math.max(windows[from] ?? 0, window);
  for (const [name, window] of Object.entries(windows)) {
    if (typeof values[name] !== "number") continue;
    const points = (series[name] ?? []).filter(([at]) => at > now - window && at <= now), slot = window / KEPT;
    if (points.length > 1 && Math.floor(points.at(-1)[0] / slot) === Math.floor(now / slot)) points.pop();
    series[name] = [...points, [now, values[name]]];
  }

  const lookup = (item) => (name) => {
    const [first, ...more] = name.split("."), rest = more.join(".");
    if (first === "status" && !rest) return answer.status;
    if (first === "settings") return at(settings, rest);
    if (first === "headers") return Object.entries(answer.headers ?? {}).find(([key]) => key.toLowerCase() === rest.toLowerCase())?.[1];
    if (first === "prev") return rest === "status" ? last.status : at(last.values, rest);
    if (first === "delta") return typeof at(values, rest) === "number" && typeof at(last.values, rest) === "number" && Number.isFinite(values[rest] - last.values[rest]) ? values[rest] - last.values[rest] : undefined;
    if (first === "item") return more.reduce((node, key) => (Array.isArray(node) ? (/^\d+$/.test(key) ? node[key] : undefined) : at(node, key)), item);
    return at(values, name);
  };
  const full = (object, item) => filled(object, where, lookup(item), (name, window) => thinned((series[name] ?? []).filter(([at]) => at >= now - window).map(([, value]) => value)));

  const out = { activities: [], alerts: [], pushes: [], ended: [] }, live = [];
  let held = { ...last.held };
  const perItem = (rule) => [...ruleNames(rule.when), ...names([rule.set, rule.alert, rule.push])].some((name) => /^item(\.|$)/.test(name));
  const holds = (rule, key, item) => {
    const isTrue = truthy(reckon(rule.when, lookup(item))), before = held[key], isRested = before?.at === undefined || now - before.at >= (rule.cooldown ?? 300);
    const fires = isTrue && isRested && (rule.edge === "level" || source.type === "webhook" || !before?.on) && Boolean(rule.alert || rule.push);
    held[key] = { on: isTrue && (fires || Boolean(before?.on)), at: fires ? now : before?.at };
    return [isTrue, fires];
  };
  const fire = (rule, item, id) => {
    if (rule.push) out.pushes.push(full(own(rule.push, recipe), item));
    if (rule.alert) out.alerts.push({ ...full(rule.alert, item), ...(id && { activity: id }) });
  };
  /** What the rules say about the card and the tile, whether they end it, and which speak up. */
  const judged = (which, item, id) => which.reduce((all, rule) => {
    const [isTrue, fires] = holds(rule, `${rules.indexOf(rule)}|${id}`, item);
    return isTrue ? { set: { ...all.set, ...full(rule.set ?? {}, item) }, end: all.end || rule.end === true, fire: fires ? [...all.fire, rule] : all.fire } : all;
  }, { set: {}, end: false, fire: [] });

  const common = judged(rules.filter((rule) => !items || !perItem(rule)), undefined, "");
  const only = (set, fields) => Object.fromEntries(Object.entries(set).filter(([key]) => fields.has(key)));
  if (recipe.widget) out.widget = merged(full({ id: "main", ...own(recipe.widget, recipe) }), only(common.set, FIELDS.tile));

  let entries = [undefined];
  if (items) {
    const found = nodes(items, json ?? null), isChoice = ({ all, keys }) => Boolean(all || keys), last = items.findLastIndex(isChoice);
    // A list to choose from with nothing in it that fits has no entries; that is not a wrong path.
    if (!found.length && !isMissing && (last < 0 || !nodes(items.slice(0, last), json ?? null).length)) throw nothing(check);
    entries = (isChoice(items.at(-1) ?? {}) ? found : found.flatMap((node) => (Array.isArray(node) ? node : [node]))).slice(0, LIVE);
  }
  for (const item of entries) {
    if (!recipe.activity) continue;
    const { when, ...card } = own(recipe.activity, recipe), body = full({ id: recipe.id.split(".").at(-1), ...card }, item), { id } = body;
    if (!id || live.includes(id)) continue;
    const mine = item === undefined ? { set: {}, end: false, fire: [] } : judged(rules.filter(perItem), item, id), ends = common.end || mine.end;
    // A card without blocks stays one, and a layout for each size is the tile's.
    for (const [key, value] of Object.entries(only({ ...common.set, ...mine.set }, FIELDS.card))) if (key !== "layout" || (body.layout && Array.isArray(value))) body[key] = value;
    const isShown = !ends && (!when || truthy(reckon(when, lookup(item))));
    if (isShown) { live.push(id); out.activities.push(body); } else if (last.live?.includes(id)) out.ended.push({ id, state: ends ? (["done", "failed", "none"].includes(body.state) ? body.state : "done") : "none" });
    for (const rule of mine.fire) fire(rule, item, isShown ? id : undefined);
  }
  for (const rule of common.fire) fire(rule, undefined, items ? undefined : live[0]);
  const others = list(last.live).filter((id) => !live.includes(id) && !out.ended.some((end) => end.id === id));
  // Cards of earlier deliveries stay until their own time is up, or until there are more than a source may have.
  const gone = source.type === "webhook" ? others.slice(0, Math.max(others.length - Math.max(LIVE - live.length, 0), 0)) : others;
  out.ended.push(...gone.map((id) => ({ id, state: "none" })));
  const up = [...others.slice(gone.length), ...live];
  // Rules of entries that are gone start afresh when one is back.
  if (items) held = Object.fromEntries(Object.entries(held).filter(([key]) => { const id = key.slice(key.indexOf("|") + 1); return !id || up.includes(id); }));
  return [out, { values, series, held, status: answer.status, live: up }];
}

/** The service's own words when it sent any, wherever services put them, as one line. */
function said(value, depth = 0) {
  if (typeof value === "string") return clipped(value.split(/\s+/).filter(Boolean).join(" "), 200) || undefined;
  if (depth > 3) return undefined;
  if (Array.isArray(value)) return said(value[0], depth + 1);
  for (const key of ["message", "detail", "reason", "error_message", "error", "errors"]) {
    const words = said(at(value, key), depth + 1);
    if (words) return words;
  }
  return isObject(at(value, "status")) ? said(value.status, depth + 1) : undefined;
}
function refused(recipe, { body, status }) {
  const words = said(body), check = asked(recipe);
  if (status !== 404 || !check.length) return words ?? (status === 0 ? "No answer." : `The service answered ${status}.`);
  // A long one is about the service's own workings, and nobody would read on to the settings.
  if (!words || characters(words).length > 80) return nothing(check).message;
  return `${words}${/\p{P}$/u.test(words) ? "" : "."} Check: ${check.join(", ")}`;
}

/**
 * What in an answer a recipe looks for in vain: `[{ place, path, isOther }]`. `place`: where the path stands in the file, `isOther`: there is something,
 * but no number. A value with a `default`, and a path that people give in the settings, may miss.
 */
export const missed = ({ source = {}, extract = {} }, body) => [
  ...(source.items ? [{ place: "source.items", path: source.items }] : []),
  ...Object.entries(extract).map(([name, one]) => (typeof one === "string" ? { place: `extract.${name}`, path: one } : { place: `extract.${name}.path`, ...one })),
].flatMap(({ place, path, as, ...more }) => {
  if (typeof path !== "string" || path.includes("{{") || "default" in more) return [];
  const [found] = nodes(steps(path), body ?? null).filter(has), isOther = found !== undefined && as === "number" && numeric(found) === undefined;
  return found === undefined || isOther ? [{ place, path, isOther }] : [];
});

const chosen = (recipe, settings) => Object.fromEntries(list(recipe.settings).filter(({ type }) => type !== "info").flatMap(({ key, default: usual }) => { const value = at(settings, key) ?? usual; return has(value) ? [[key, value]] : []; }));

/** The hosts that a recipe asks for images and may link to. */
function hostsOf({ source = {}, openHosts }, settings) {
  const [, host] = source.type === "webhook" ? [] : /^https:\/\/([^/?#]*)/.exec(source.url ?? "") ?? [], port = (one) => one.replace(/:443$/, "");
  return [[hostOf(host ? render(host, machine({}), (name) => at(settings, name.replace(/^settings\./, ""))) : "")].filter(has).map(port), list(openHosts).map(hostOf).filter(has).map(port)];
}

/**
 * Every step of a fixture: what comes out, or `problem`. `fixture`: `{ settings, now, locale, timeZone, steps: [{ after, status, headers, body }] }`.
 * `check`: the function of check.mjs. With it, what a service sent that is wrong for its place is left out, as the app does, and `left`, which is not one of
 * the fields that a loop finds, says what that was.
 */
export function play(recipe, { settings, now = new Date(), locale = "en_US", timeZone = "UTC", steps: answers = [] }, check) {
  let state = {}, time = new Date(now).getTime();
  const [hosts, openHosts] = hostsOf(recipe, chosen(recipe, settings));
  const fit = (output) => {
    const left = [], mend = (kind) => (value) => mended(value, (value) => {
      const { errors } = check(kind, value, { source: "recipe", route: false }), link = !errors.length && badLink(value, hosts, openHosts);
      return link ? [link] : errors;
    }, left);
    if (output.widget) output.widget = mend("widget")(output.widget);
    output.activities = output.activities.map(mend("activity"));
    output.pushes = output.pushes.map(mend("activity"));
    return Object.defineProperty(output, "left", { value: left });
  };
  return answers.map(({ after = 0, status = 200, headers, body }) => {
    time += after * 1000;
    if (!readsStatus(recipe) && !(status >= 200 && status < 300)) return { problem: refused(recipe, { body, status }) };
    try {
      const [output, next] = map(recipe, { status, headers, body }, chosen(recipe, settings), state, { locale: locale.replace("_", "-"), timeZone, now: time });
      state = next;
      return check ? fit(output) : output;
    } catch (error) { return { problem: error.message }; }
  });
}

/** `{ method, url, query }` that it sends with these settings, or nothing when it waits for a webhook. Secrets keep their {{…}}. */
export function request(recipe, settings) {
  const { type, url, method = "GET", query = {} } = recipe.source ?? {}, mine = chosen(recipe, settings), where = machine({ timeZone: "UTC", now: Date.now() });
  if (type === "webhook" || typeof url !== "string") return undefined;
  const lookup = (name) => (name.startsWith("secrets.") ? `{{${name}}}` : at(mine, name.replace(/^settings\./, ""))), [, host, path] = /^https:\/\/([^/?]*)(.*)$/s.exec(url) ?? [, "", url];
  return {
    method, url: `https://${hostOf(render(host, where, lookup)) ?? ""}${address(`${path.startsWith("/") ? "" : "/"}${path}`, where, lookup)}`,
    query: Object.fromEntries(Object.entries(query).map(([name, value]) => [name, render(plain(value), where, lookup)]).filter(([, value]) => value)),
  };
}

/** An answer in the shape that the recipe reads, with made-up values, for one that came without any. */
export function standIn({ source = {}, extract = {}, widget, activity, rules }) {
  const WORDS = /^(upper|lower|truncate|default)/, uses = new Map();
  const use = (name, filters) => uses.set(name, [...(uses.get(name) ?? []), ...filters]);
  for (const object of inside([widget, activity, rules]).filter(isObject)) for (const [key, text] of Object.entries(object)) for (const { name, filters } of typeof text === "string" ? templateParts(text) : []) if (name) {
    use(name, SERIES.includes(key) || isNumber({ key, type: object.type }) ? ["number"] : filters);
    // A name after currency: holds the code.
    for (const [, code] of filters.join("|").matchAll(/currency:\s*([a-z][\w.]*)/g)) use(code, ["code"]);
  }
  const made = (name, as) => {
    const filters = uses.get(name) ?? [];
    if (as === "bool") return true;
    if (filters.includes("code")) return "USD";
    if (filters.some((filter) => /^(relative|time)/.test(filter))) return new Date(Math.ceil(Date.now() / 3_600_000 + 3) * 3_600_000).toISOString();
    if (as === "number" || filters.some((filter) => !WORDS.test(filter))) return filters.some((filter) => filter.startsWith("percent")) ? 0.42 : 1234;
    const words = name.split(".").at(-1).replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ");
    return words[0].toUpperCase() + words.slice(1).toLowerCase();
  };
  /** `node` with `value` at the end of a path. A list gets as many entries as it takes. */
  const grow = (node, [it, ...rest], value) => {
    if (!it) return node ?? value;
    if (it.length) return node ?? [1, 2, 3];
    if (it.key !== undefined) return { ...(isObject(node) ? node : {}), [it.key]: grow(node?.[it.key], rest, value) };
    const all = [...list(node)], fits = (item) => it.keys.reduce((value, key) => value?.[key], item) ?? it.value, room = it.keys ? all.findIndex((item) => compare(fits(item), "==", it.value)) : it.index ?? 0;
    const at = it.keys && room < 0 ? all.length : Math.max(room, 0);
    for (let i = all.length; i < Math.max(at + 1, it.all ? 3 : 0); i++) all[i] = undefined;
    return all.map((item, i) => {
      if (!it.all && i !== at) return item ?? {};
      const own = it.keys ? it.keys.reduceRight((value, key) => ({ [key]: value }), it.op === "==" ? it.value : 1) : undefined;
      return grow(own ? { ...item, ...own } : item, rest, it.all && typeof value === "number" ? value + 100 * i : value);
    });
  };
  let answer;
  for (const [name, one] of Object.entries(extract)) {
    const { path, as } = typeof one === "string" ? { path: one } : one;
    if (typeof path === "string" && path.startsWith("$")) answer = grow(answer, steps(path), made(name, as));
  }
  if (source.items) {
    const entry = [...uses.keys()].filter((name) => name.startsWith("item.")).reduce((all, name) => grow(all, name.split(".").slice(1).map((key) => ({ key })), made(name)), {});
    const way = steps(source.items), entries = [1, 2].map((n) => Object.fromEntries(Object.entries({ id: n, ...entry }).map(([key, value]) => [key, key === "id" ? n : value])));
    answer = grow(answer, way.at(-1)?.all ? way.slice(0, -1) : way, way.at(-1)?.keys ? entries[0] : entries);
  }
  return answer ?? {};
}
