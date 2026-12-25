// The three small languages of a recipe, as the app reads them: paths into an answer, rules, and {{name | filter}} text.
// Each function throws an Error that says what is wrong.

const segments = new Intl.Segmenter("en", { granularity: "grapheme" });
/** The characters of a text as a person counts them, which is how the app counts them. */
export const characters = (text) => (/^[\x20-\x7e]*$/.test(text) ? text.split("") : Array.from(segments.segment(text), ({ segment }) => segment));

const stop = (message) => { throw new Error(message); };
const LONGEST = 500;
const NUMBER = /^[+-]?(?:(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|0x[\da-f]+|inf(?:inity)?|nan)$/i;

/** `$`, `.key`, `['key']`, `[n]`, `[-1]`, `[*]`, `[?@.k == 'v']` and a final `.length()`. */
export function checkPath(text) {
  const c = characters(text);
  if (c.length > LONGEST) stop(`a path is at most ${LONGEST} characters`);
  let i = 0;
  const here = () => `at character ${i + 1}`;
  const take = (word) => { const found = c.slice(i, i + word.length).join("") === word; if (found) i += word.length; return found; };
  const skip = (pattern) => { const start = i; while (i < c.length && pattern.test(c[i])) i++; return c.slice(start, i).join(""); };
  const name = () => skip(/^[\p{Alphabetic}\p{N}_-]/u);
  const quoted = () => {
    const quote = c[i];
    if (quote !== "'" && quote !== '"') return undefined;
    let key = "";
    for (i++; i < c.length && c[i] !== quote; i++) {
      if (c[i] === "\\" && i + 1 < c.length) i++;
      key += c[i];
    }
    if (i >= c.length) stop("a quoted name is not closed");
    i++;
    return key;
  };
  const filter = () => {
    const bracketed = take("("), keys = [];
    skip(/^ $/);
    if (!take("@")) stop(`a filter starts with @ ${here()}`);
    for (;;) {
      if (take(".")) keys.push(name());
      else if (take("[")) {
        const key = quoted();
        if (key === undefined || !take("]")) stop(`expected ['name'] ${here()}`);
        keys.push(key);
      } else break;
    }
    if (!keys.length || keys.includes("")) stop("a filter compares a name such as @.id");
    skip(/^ $/);
    if (["==", "!=", ">=", "<=", ">", "<"].some(take)) {
      skip(/^ $/);
      if (quoted() === undefined) {
        const word = skip(/^[^\]) ]/);
        if (!["true", "false", "null"].includes(word) && !NUMBER.test(word)) stop(`cannot compare with ${word || "nothing"}`);
      }
      skip(/^ $/);
    }
    if (bracketed && !take(")")) stop(`missing ) ${here()}`);
  };

  if (!take("$")) stop("a path starts with $");
  while (i < c.length) {
    if (take(".length()")) { if (i < c.length) stop("length() comes last"); } else if (take(".")) {
      if (!name()) stop(`a name must follow the dot ${here()}`);
    } else if (take("[")) {
      skip(/^ $/);
      if (!take("*") && quoted() === undefined) {
        if (take("?")) filter();
        else {
          const start = i;
          take("-");
          if (!/^\d{1,18}$/.test(skip(/^\d$/))) { i = start; stop(`expected a number, a 'name', * or ? after [ ${here()}`); }
        }
      }
      skip(/^ $/);
      if (!take("]")) stop(`missing ] ${here()}`);
    } else stop(`unexpected character ${here()}`);
  }
}

/** Every name that a rule such as `players > 100 and status == 200` reads. */
export function ruleNames(text) {
  const c = characters(text), tokens = [];
  if (c.length > LONGEST) stop(`a rule is at most ${LONGEST} characters`);
  for (let i = 0; i < c.length;) {
    const start = i, rest = () => c.slice(start, i).join("");
    if (/^\p{White_Space}/u.test(c[i])) i++;
    else if (/^\d$/.test(c[i])) {
      while (i < c.length && /^[\p{N}.]/u.test(c[i])) i++;
      tokens.push({ kind: "number", text: rest() });
    } else if (/^[A-Za-z_]$/.test(c[i])) {
      // A header name keeps its hyphens; anywhere else a hyphen is minus.
      while (i < c.length && (/^[\w.]$/.test(c[i]) || (c[i] === "-" && rest().startsWith("headers.")))) i++;
      tokens.push({ kind: "word", text: rest() });
    } else if (c[i] === "'" || c[i] === '"') {
      const end = c.indexOf(c[i], i + 1);
      if (end < 0) stop("a quoted text is not closed");
      tokens.push({ kind: "text", text: c.slice(i + 1, end).join("") });
      i = end + 1;
    } else {
      const two = c.slice(i, i + 2).join(""), symbol = ["==", "!=", ">=", "<="].includes(two) ? two : "><+-*/()".includes(c[i]) ? c[i] : undefined;
      if (!symbol) stop(c[i] === "=" ? "use == to compare" : `did not expect ${c[i]}`);
      tokens.push({ kind: "symbol", text: symbol });
      i += symbol.length;
    }
  }

  const names = new Set();
  let at = 0;
  const take = (...options) => { const token = tokens[at]; return ["symbol", "word"].includes(token?.kind) && options.includes(token.text) && Boolean(++at); };
  const or = (depth) => { if (depth >= 40) stop("too many brackets"); do and(depth); while (take("or")); };
  const and = (depth) => { do not(depth); while (take("and")); };
  const not = (depth) => {
    if (depth >= 40) stop("too deeply nested");
    if (take("not")) return not(depth + 1);
    sum(depth);
    if (take("==", "!=", ">=", "<=", ">", "<")) sum(depth);
  };
  const sum = (depth) => { do product(depth); while (take("+", "-")); };
  const product = (depth) => { do primary(depth); while (take("*", "/")); };
  const primary = (depth) => {
    if (depth >= 40) stop("too deeply nested");
    const token = tokens[at++];
    if (!token) stop("something is missing at the end");
    const { kind, text: word } = token;
    if (kind === "number") { if (!NUMBER.test(word)) stop(`${word} is not a number`); return; }
    if (kind === "text" || (kind === "word" && ["true", "false"].includes(word))) return;
    if (kind === "word" && !["and", "or"].includes(word)) {
      if (tokens[at]?.kind === "symbol" && tokens[at].text === "(") stop(`rules cannot call ${word}()`);
      names.add(word);
    } else if (word === "(") {
      or(depth + 1);
      if (!take(")")) stop("a bracket is not closed");
    } else if (word === "-") primary(depth + 1);
    else stop(`did not expect ${word}`);
  };
  or(0);
  if (tokens[at]) stop(`did not expect ${tokens[at].text}`);
  return names;
}

const FILTERS = ["number", "compact", "percent", "round:n", "currency:CODE", "duration", "relative", "time", "sign", "upper", "lower", "truncate:n", "default:x"];
const COUNTS = { round: [0, 8], truncate: [1, 500] };
const EDGES = /^[\t \u00a0\u1680\u2000-\u200b\u202f\u205f\u3000]+|[\t \u00a0\u1680\u2000-\u200b\u202f\u205f\u3000]+$/g;

function checkFilter(text) {
  const colon = text.indexOf(":"), name = (colon < 0 ? text : text.slice(0, colon)).replace(EDGES, "");
  const argument = colon < 0 ? undefined : text.slice(colon + 1).replace(EDGES, "").replace(/^(['"])(.*)\1$/s, "$2");
  if (Object.hasOwn(COUNTS, name)) {
    const [min, max] = COUNTS[name];
    if (!/^[+-]?\d+$/.test(argument ?? "") || Number(argument) < min || Number(argument) > max) stop(`${name} needs a number from ${min} to ${max}, such as ${name}:${Math.max(min, 2)}`);
  } else if (name === "currency") { if (!argument) stop("currency needs a code, such as currency:USD"); } else if (name === "default") {
    if (argument === undefined) stop("default needs a value, such as default:0");
  } else if (!FILTERS.includes(name)) stop(`${name} is not a filter; the filters are ${FILTERS.join(", ")}`);
}

/** The parts of a text such as `{{players | compact}} online`: plain text, or `{ name, filters }`. */
export function templateParts(text) {
  const parts = [];
  for (let rest = text; rest;) {
    const open = rest.indexOf("{{"), close = rest.indexOf("}}", open + 2);
    if (open < 0) { parts.push(rest); break; }
    if (open > 0) parts.push(rest.slice(0, open));
    if (close < 0) stop("{{ is not closed with }}");
    const [name, ...filters] = rest.slice(open + 2, close).split("|").map((piece) => piece.replace(EDGES, ""));
    if (!/^[\w.-]+$/.test(name)) stop(`"${name}" is not a name; use {{name}} or {{name | filter}}`);
    filters.forEach(checkFilter);
    parts.push({ name, filters });
    rest = rest.slice(close + 2);
  }
  return parts;
}

/** The name, when the whole text is one `{{name}}`. */
export const singleName = (parts) => (parts.length === 1 && parts[0].filters?.length === 0 ? parts[0].name : undefined);
