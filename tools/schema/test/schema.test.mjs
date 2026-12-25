import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, checkText, kindOf, repeatedKeys } from "../check.mjs";
import { differences, openapi } from "../source/api.mjs";
import { files, schemas } from "../source/index.mjs";

const kit = new URL("../../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, kit), "utf8");
const golden = JSON.parse(read("conformance/vectors/activities.json")), edges = JSON.parse(read("conformance/vectors/edges.json"));

test("open/schema is what the sources say", () => {
  for (const [name, text] of Object.entries(files())) assert.ok(read(`schema/${name}`) === text, `schema/${name} is old: run node tools/schema/build.mjs`);
});

// The checker leaves out what it does not know, so a schema must not use it.
const INSIDE = ["items", "contains", "additionalProperties", "propertyNames", "not", "if", "then", "else"], LISTS = ["allOf", "anyOf", "oneOf"], NAMED = ["properties", "$defs"];
const KNOWN = new Set([
  ...INSIDE, ...LISTS, ...NAMED, "$ref", "type", "const", "enum", "pattern", "minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems", "required", "minProperties", "maxProperties",
  "$schema", "$id", "title", "description", "examples", "default", "format", "deprecationMessage", "errorMessage", "patternErrorMessage", "enumDescriptions", "x-text", "x-code", "x-rule",
]);
function* parts(schema, at, isCondition = false) {
  yield { schema, at, isCondition };
  for (const [key, inside] of Object.entries(schema)) {
    if (NAMED.includes(key)) for (const [name, one] of Object.entries(inside)) yield* parts(one, `${at}/${key}/${name}`, isCondition);
    if (LISTS.includes(key)) for (const [index, one] of inside.entries()) yield* parts(one, `${at}/${key}/${index}`, isCondition || key !== "anyOf" || !one.type);
    if (INSIDE.includes(key) && typeof inside === "object") yield* parts(inside, `${at}/${key}`, isCondition || !["items", "additionalProperties"].includes(key));
  }
}

const explained = (root, { description, $ref, anyOf = [] }) => description ?? root.$defs?.[$ref?.replace("#/$defs/", "")]?.description ?? anyOf.map((one) => explained(root, one)).find(Boolean);

test("every schema uses only what the checker knows, explains every field, and has valid examples", () => {
  for (const [name, root] of Object.entries(schemas)) {
    for (const { schema, at, isCondition } of parts(root, name)) {
      assert.deepEqual(Object.keys(schema).filter((key) => !KNOWN.has(key)), [], at);
      if (schema.$ref) assert.ok(root.$defs[schema.$ref.replace("#/$defs/", "")], `${at}: ${schema.$ref} is not there`);
      if (!isCondition) for (const [field, one] of Object.entries(schema.properties ?? {})) assert.ok(explained(root, one), `${at}/${field} has no description`);
    }
    assert.ok(root.examples?.length, `${name} has no example`);
    for (const example of root.examples) assert.deepEqual(check(name, example), { errors: [], warnings: [], hints: [] }, name);
  }
});

const some = (key, found) => (found.length ? { [key]: [...new Set(found)].sort() } : {});
/** What the checker says, in the form of edges.json. */
function verdict(kind, { errors, warnings, hints }) {
  const at = ({ path }) => path || "body";
  if (errors.length) return some("errors", errors.map(at));
  return { ...some("warnings", warnings.map((one) => (["activity", "widget"].includes(kind) ? `${one.code} ${one.path}` : one.path))), ...some("hints", hints.map(at)) };
}

test("the checker says what the app and the cloud said about the edge cases", () => {
  for (const { name, kind, value, text = JSON.stringify(value), route = true, ...said } of edges.cases) assert.deepEqual(verdict(kind, checkText(kind, text, { route })), said, name ?? text);
  for (const { name, kind, text, route = true, checker } of edges.disputed) assert.deepEqual(verdict(kind, checkText(kind, text, { route })), checker, name);
});

test("the checker agrees with the golden activities", () => {
  for (const { name, activity, warnings = [] } of golden.valid) {
    const found = check("activity", activity, { route: false });
    assert.deepEqual([found.errors, found.warnings.map(({ code }) => code)], [[], warnings], name);
  }
  for (const { name, activity, field, code } of golden.invalid) {
    const [first] = check("activity", activity, { route: false }).errors;
    assert.deepEqual([first?.path, first?.code ?? "invalid_field"], [field, code], name);
  }
});

test("every manifest and recipe of the kit is valid", () => {
  const found = ["plugins", "recipes", "templates"].flatMap((folder) => readdirSync(new URL(folder, kit), { recursive: true }).map((file) => `${folder}/${file}`)).filter(kindOf);
  assert.ok(found.length);
  for (const file of found) assert.deepEqual(checkText(kindOf(file), read(file)).errors, [], file);
});

test("strict, the sender and the size change the verdict", () => {
  const first = (text, options) => checkText("activity", text, options).errors[0]?.path;
  const slip = '{"title":"A","progres":1}', file = '{"title":"A","icon":"file:///a.png"}', button = '{"title":"A","actions":[{"id":"a","label":"A"}]}', long = JSON.stringify({ title: "A", detail: "x".repeat(8192) });
  assert.deepEqual([first(slip), first(slip, { strict: true })], [undefined, "progres"]);
  assert.deepEqual([first(file), first(file, { source: "cloud_key" })], [undefined, "icon"]);
  assert.deepEqual([first(button), first(button, { route: false })], [undefined, "actions[0]"]);
  assert.deepEqual([first(long), first(long, { source: "cloud_key" })], ["detail", ""]);
  const crowd = (count) => check("layout", { v: 1, name: "A", designed_for: "large", sizes: { large: { pages: [{ widgets: Array(count).fill({ kind: "inkbead.clock", x: 0, y: 0, w: 1, h: 1 }) }] } } }).errors[0]?.path;
  assert.deepEqual([crowd(499), crowd(500)], [undefined, "sizes.large.pages"]);
  assert.deepEqual(repeatedKeys('{"a":[{"b":1},{"b":2,"c":{"d":"{\\"d\\":1","d":2}}],"b":3}'), ["a[1].c.d"]);
});

test("openapi.yaml holds together", () => {
  const names = [], roots = Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [`./${name}.schema.json`, schema]));
  const walk = (node) => {
    if (node === null || typeof node !== "object") return;
    if (typeof node.$ref === "string") {
      const [file, path = ""] = node.$ref.split("#"), root = file ? roots[file] : openapi;
      assert.ok(path.split("/").slice(1).reduce((inside, key) => inside?.[key], root), `${node.$ref} is not there`);
    }
    Object.values(node).forEach(walk);
  };
  walk(openapi);
  for (const [path, item] of Object.entries({ ...openapi.paths, ...openapi.webhooks })) {
    const parameters = (list = []) => list.map((one) => (one.$ref ? openapi.components.parameters[one.$ref.split("/").at(-1)] : one));
    for (const [method, operation] of Object.entries(item)) {
      if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;
      names.push(operation.operationId);
      assert.ok(operation.summary && operation.description, `${method} ${path}`);
      assert.deepEqual(parameters(item.parameters).concat(parameters(operation.parameters)).filter((one) => one.in === "path").map((one) => `{${one.name}}`), path.match(/\{\w+\}/g) ?? [], path);
      const { schema, examples = {} } = operation.requestBody?.content["application/json"] ?? {};
      if (schema?.$ref) for (const { value } of Object.values(examples)) assert.deepEqual(check(schema.$ref.endsWith("Event") ? "event" : "activity", { title: "Patched", ...value }).errors, [], operation.operationId);
    }
  }
  assert.equal(new Set(names).size, names.length);
});

test("the differences of the two servers are read from the conformance files", () => {
  const { limits, differences: named } = differences();
  assert.deepEqual([limits.local.payload_bytes, limits.cloud.payload_bytes, Object.keys(limits.local).length], [65536, 8192, Object.keys(limits.cloud).length]);
  for (const text of Object.values(named)) assert.ok(openapi.info.description.includes(`- ${text}`));
});

test("the command names the place, and fails when a file is wrong", () => {
  const folder = mkdtempSync(join(tmpdir(), "check-")), tool = fileURLToPath(new URL("../check.mjs", import.meta.url));
  const run = (...given) => spawnSync(process.execPath, [tool, ...given], { encoding: "utf8" });
  writeFileSync(join(folder, "manifest.json"), '{"id":"example.a","name":"A","version":"1.0"}');
  const wrong = run(folder);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stdout, /not valid manifest\n +error +version: must be /);
  assert.equal(run(join(fileURLToPath(kit), "templates/js")).status, 0);
  assert.equal(run().status, 2);
  assert.match(run("--source", "somebody", folder).stderr, /^--source is /);
});

test("three sentences about a widget are the same wherever they stand", () => {
  const TYPES = "plugin-types/inkbead.d.ts", PAGE = "docs/home-widgets.md", count = (path, text) => read(path).split(text).length - 1;
  assert.equal(read("templates/js/inkbead.d.ts"), read(TYPES), "the template has a copy of the types");
  for (const [text, ...places] of [
    ["For a pushed widget: it dims after three times this long without an update. How often a plugin runs is in its manifest.", "tools/schema/source/activity.mjs", PAGE, TYPES],
    ["for a plugin's widget the manifest decides these; what the plugin sends is not used.", PAGE, TYPES],
    ["For numbers that not everybody should see. Hidden while presenting.", TYPES],
  ]) for (const place of places) assert.equal(count(place, text), 1, `${place}: ${text}`);
});
