#!/usr/bin/env node
// Checks a card, a plugin, a recipe or a file of Home against open/schema and the rules a schema cannot say.
//   node tools/schema/check.mjs plugins/example.weather my.recipe.json
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, join as joinPath } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { characters } from "./language.mjs";
import { extensions } from "./names.mjs";
import { join, rules, SENDERS, trim } from "./rules.mjs";

const schemas = new Map();
/** A schema of open/schema by its name, such as "activity". */
export function schema(kind) {
  if (!schemas.has(kind)) schemas.set(kind, JSON.parse(readFileSync(new URL(`../../schema/${kind}.schema.json`, import.meta.url), "utf8")));
  return schemas.get(kind);
}

/** What the app does to a text before it looks at it. Blank becomes null, which is the same as left out. */
const cleaned = {
  trim,
  optional: (text) => trim(text) || null,
  clean: (text) => trim(text.replaceAll("\0", "")) || null,
  joined: (text) => cleaned.clean(text.split(/[\n\v\f\r\u0085\u2028\u2029]+/).filter(Boolean).map(trim).join(" ")),
};
const KINDS = { string: "text", number: "a number", integer: "a whole number", boolean: "true or false", array: "a list", object: "an object" };
const isKind = (value, kind) => ({
  null: value === null, array: Array.isArray(value), object: value !== null && typeof value === "object" && !Array.isArray(value),
  number: Number.isFinite(value), integer: Number.isInteger(value),
}[kind] ?? typeof value === kind);
const either = (words) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words.at(-1)}` : words[0]);
const passes = (schema, value, ctx) => !run(schema, value, "", ctx).errors.length;

// The plugin's and the recipe's rule read a file with mistakes too, so that all of them show at once.
const WHOLE = new Set(["manifest", "recipe"]);

function run(schema, value, at, ctx) {
  const errors = [], warnings = [], hints = [];
  const add = (found) => (path, message, code) => { found.push({ path, message, ...(code && { code }) }); };
  const say = { error: add(errors), warn: add(warnings), hint: add(hints) };
  const merge = (other) => { errors.push(...other.errors); warnings.push(...other.warnings); hints.push(...other.hints); };
  const fail = (message) => say.error(at, schema.errorMessage ?? message);
  // `isOther`: not even the kind of thing the schema is about, so its complaints help nobody.
  const result = { errors, warnings, hints, isOther: false };

  if (typeof value === "string" && schema["x-text"]) value = cleaned[schema["x-text"]](value);
  if (schema.$ref) {
    const named = run(ctx.root.$defs[schema.$ref.replace("#/$defs/", "")], value, at, ctx);
    merge(named);
    result.isOther = named.isOther;
  }
  const kinds = schema.type && [schema.type].flat();
  if (kinds && !kinds.some((kind) => isKind(value, kind))) {
    fail(value === null ? "is required" : `must be ${either(kinds.filter((kind) => kind !== "null").map((kind) => KINDS[kind] ?? "left out"))}`);
    result.isOther = true;
    return result;
  }
  if ("const" in schema && value !== schema.const) fail(`must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) fail(`must be ${either(schema.enum.filter(Boolean))}`);

  if (typeof value === "string") {
    if (!value.isWellFormed()) say.error(at, "holds half of a character, such as \\ud83d without its other half", "invalid_json");
    if (value.length < schema.minLength) fail("is required");
    if (schema.maxLength && value.length > schema.maxLength && characters(value).length > schema.maxLength) say.error(at, `is at most ${schema.maxLength} characters`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) say.error(at, schema.patternErrorMessage ?? schema.errorMessage ?? `must match ${schema.pattern}`);
  } else if (typeof value === "number") {
    const { minimum: min, maximum: max } = schema;
    if (value < min || value > max) fail(max === undefined ? `must be ${min} or more` : min === undefined ? `must be ${max} or less` : `must be ${min} to ${max}`);
  } else if (Array.isArray(value)) {
    if (value.length < schema.minItems || value.length > schema.maxItems) {
      fail(value.length > schema.maxItems ? `has at most ${schema.maxItems} entries` : `needs ${schema.minItems === 1 ? "at least one entry" : `at least ${schema.minItems} entries`}`);
    }
    if (schema.contains && !value.some((item) => passes(schema.contains, item, ctx))) fail("lacks an entry it needs");
    if (schema.items) value.forEach((item, index) => merge(run(schema.items, item, `${at}[${index}]`, ctx)));
  } else if (isKind(value, "object")) {
    const { properties = {}, additionalProperties: others } = schema, keys = Object.keys(value);
    for (const key of schema.required ?? []) if (value[key] === undefined) say.error(join(at, key), properties[key]?.errorMessage ?? "is required");
    if (keys.length < schema.minProperties || keys.length > schema.maxProperties) fail(keys.length > schema.maxProperties ? `has at most ${schema.maxProperties} entries` : "needs at least one entry");
    for (const key of keys) {
      if (schema.propertyNames) merge(run(schema.propertyNames, key, join(at, key), ctx));
      if (Object.hasOwn(properties, key)) {
        const inside = run(properties[key], value[key], join(at, key), ctx);
        merge(inside);
        if (key === "type" && inside.errors.length) result.isOther = true;
      } else if (others) merge(run(others, value[key], join(at, key), ctx));
    }
  }

  for (const one of schema.allOf ?? []) merge(run(one, value, at, ctx));
  if (schema.anyOf) {
    // A recipe may hold a {{template}} anywhere, which is no help to somebody who made another mistake.
    const tried = schema.anyOf.map((one) => ({ ...run(one, value, at, ctx), isTemplate: one.$ref === "#/$defs/template" })), passed = tried.filter((one) => !one.errors.length);
    const nearest = tried.filter((one) => !one.isTemplate).reduce((best, one) => (one.isOther && !best.isOther ? best : one));
    if (passed.length) merge(passed.find((one) => !one.warnings.length && !one.hints.length) ?? passed[0]);
    else if (schema.errorMessage && (schema.anyOf.every((one) => one.required && !one.type) || nearest.errors.some(({ path }) => path === at))) fail();
    else merge(nearest);
  }
  if (schema.oneOf && schema.oneOf.filter((one) => passes(one, value, ctx)).length !== 1) fail("fits none or several of the forms it can have");
  if (schema.not && passes(schema.not, value, ctx)) fail("is not allowed here");
  if (schema.if) { const next = passes(schema.if, value, ctx) ? schema.then : schema.else; if (next) merge(run(next, value, at, ctx)); }

  // The app names an unknown field also when it is null, but a known one that is null was simply left out.
  if (schema.deprecationMessage && !errors.length && !(value === null && schema.type)) (schema["x-code"] === "hint" ? say.hint(at, schema.deprecationMessage) : say.warn(at, schema.deprecationMessage, schema["x-code"]));
  const rule = schema["x-rule"];
  if (rule && value !== null && (!errors.length || WHOLE.has(rule))) rules[rule](value, at, ctx, say);
  return result;
}

const once = (found) => [...new Map(found.toReversed().map((one) => [`${one.path}\n${one.message}`, one])).values()].toReversed();
const SENDER = { manifest: "plugin", recipe: "recipe" };

/**
 * What is wrong with a parsed value: `errors` that the app refuses, `warnings` that it gives, and `hints` it says nothing
 * about. Each is `{ path, message, code? }`, with paths such as `actions[1].label`.
 * `kind`: a name in open/schema, or a schema of your own. Options: `source`, who sends it, as the app calls it (token,
 * plugin, recipe, cloud_key, webhook, url_app, …); `route: false` when nothing listens for buttons; `schemes` the user
 * added; `strict` to refuse what would be a warning; `level: "gallery"` for the rules of the public gallery.
 */
export function check(kind, value, options = {}) {
  const ctx = { source: SENDER[kind] ?? "token", route: true, schemes: [], ...options, root: typeof kind === "string" ? schema(kind) : kind };
  const { errors, warnings, hints } = run(ctx.root, value, "", ctx);
  return ctx.strict ? { errors: once([...errors, ...warnings]), warnings: [], hints: once(hints) } : { errors: once(errors), warnings: once(warnings), hints: once(hints) };
}

/** Every key that one object of a JSON text has twice, as a path. */
export function repeatedKeys(text) {
  const found = [], open = [];
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]:,]/g)) {
    const top = open.at(-1);
    if (token === "{" || token === "[") {
      const at = !top ? "" : top.keys ? join(top.at, top.key) : `${top.at}[${top.index}]`;
      open.push({ at, keys: token === "{" ? new Set() : undefined, index: 0, isKey: true });
    } else if (token === "}" || token === "]") open.pop();
    else if (!top) continue;
    else if (token === ",") { top.index++; top.isKey = true; } else if (token === ":") top.isKey = false;
    else if (top.keys && top.isKey) {
      top.key = JSON.parse(token);
      if (top.keys.has(top.key)) found.push(join(top.at, top.key));
      top.keys.add(top.key);
    }
  }
  return found;
}

// What one card may weigh on this Mac, on its way through the cloud, and as a file of Home.
const MOST_BYTES = { activity: 65_536, widget: 65_536, layout: 262_144, theme: 262_144, profiles: 262_144 };

/** The same for a JSON text, as it was sent or as it is in a file. */
export function checkText(kind, text, options = {}) {
  const refuse = (message, code) => ({ errors: [{ path: "", message, code }], warnings: [], hints: [] });
  const most = ["cloud_key", "webhook"].includes(options.source) && kind === "activity" ? 8192 : MOST_BYTES[kind], size = new TextEncoder().encode(text).length;
  if (size > most) return refuse(`has ${size} bytes, and ${most} is the most`, "payload_too_large");
  let value;
  try { value = JSON.parse(text); } catch (error) { return refuse(`is not JSON: ${error.message}`, "invalid_json"); }
  if (!isKind(value, "object")) return refuse("is not a JSON object", "invalid_json");
  const result = check(kind, value, options);
  // The app reads the first of two, JavaScript and Python the last: a reviewer would see another plugin than the app.
  result.errors.push(...repeatedKeys(text).map((path) => ({ path, message: "is written twice" })));
  return result;
}

const FILES = [
  [/^manifest\.json$/, "manifest"], [new RegExp(`${RegExp.escape(extensions.recipe)}$`), "recipe"], [new RegExp(`${RegExp.escape(extensions.layout)}$`), "layout"],
  [new RegExp(`${RegExp.escape(extensions.theme)}$`), "theme"], [/^profiles\.json$/, "profiles"], [/^index\.json$/, "gallery-index"], [/^v1\.json$/, "kill-list"],
];
/** What a file is, by its name. */
export const kindOf = (file) => FILES.find(([pattern]) => pattern.test(basename(file)))?.[1];

function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { kind: { type: "string" }, source: { type: "string" }, gallery: { type: "boolean" }, strict: { type: "boolean" }, json: { type: "boolean" } } });
  if (!positionals.length) {
    console.error(`Usage: node tools/schema/check.mjs [--kind activity|widget|manifest|…] [--source ${SENDERS.join("|")}] [--gallery] [--strict] [--json] <file or plugin folder>...`);
    process.exitCode = 2;
    return;
  }
  if (values.source && !SENDERS.includes(values.source)) throw new Error(`--source is ${SENDERS.join(", ")}.`);
  const files = positionals.flatMap((path) => {
    if (!existsSync(path)) throw new Error(`There is no ${path}.`);
    if (!statSync(path).isDirectory()) return [path];
    const inside = readdirSync(path).filter(kindOf).map((file) => joinPath(path, file));
    if (!inside.length) throw new Error(`${path} holds no manifest.json, recipe, layout or theme.`);
    return inside;
  });
  const options = { ...(values.source && { source: values.source }), strict: values.strict, ...(values.gallery && { level: "gallery" }) };
  const results = files.map((file) => ({ file, kind: values.kind ?? kindOf(file) ?? "activity" })).map((one) => ({ ...one, ...checkText(one.kind, readFileSync(one.file, "utf8"), options) }));
  if (values.json) console.log(JSON.stringify(results, null, 2));
  else for (const { file, kind, ...found } of results) {
    console.log(`${file}: ${found.errors.length ? "not valid" : "valid"} ${kind}`);
    for (const [level, label] of [["errors", "error  "], ["warnings", "warning"], ["hints", "hint   "]]) for (const { path, message } of found[level]) console.log(`  ${label}  ${path ? `${path}: ` : ""}${message}`);
  }
  if (results.some(({ errors }) => errors.length)) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { main(); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
