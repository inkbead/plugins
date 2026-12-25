#!/usr/bin/env node
// Checks docs/ and snippets/: runs every command and every sample, and holds the pages against the schemas and the command.
//   node tools/docs/check.mjs                    everything; tools/docs/run.mjs says which programs it needs
//   node tools/docs/check.mjs docs/webhooks.md   only these
//   node tools/docs/check.mjs --static           only what needs no app: links, fields, names
//
// A fenced block runs by its language. The words after the language are for this file, and no reader sees them:
//   skip="why"      cannot run here
//   file="a/b.js"   is this file, for the samples after it
//   kind="activity" for JSON: its schema in schema/, or none. from="webhook" says who sends it, part that it is only a
//                   part of the last whole one, warns that the page speaks about the schema's warning
//   tap="allow"     somebody presses this button while it runs
//   exit="10"       ends with this code, or with any
//   terminal="y"    runs in a terminal, where somebody answers its question with this
//   in="../kit"     starts in this folder, as do the samples after it
//   stop            runs until somebody stops it
//   callback="8080" a server on this port that takes callbacks: it must believe a signed one and no other
//   remote          runs where the app is not, so the command is the one of cli-remote
// A `text` block after another one is what that one prints. In it, … stands for anything.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { parseArgs } from "node:util";
import { schema } from "../schema/check.mjs";
import { hosts, keyPrefix, name } from "../schema/names.mjs";
import { kit, readPage, readPages, readSnippets } from "./read.mjs";
import { command, setting, World } from "./run.mjs";

/** Every name under `properties`, however deep, and every value of an `enum`. */
function names(part, found = { fields: new Set(), values: new Set() }) {
  if (Array.isArray(part)) part.forEach((one) => names(one, found));
  else if (part && typeof part === "object") {
    for (const key of Object.keys(part.properties ?? {})) found.fields.add(key);
    for (const value of part.enum ?? []) if (value !== null) found.values.add(String(value));
    Object.values(part).forEach((one) => names(one, found));
  }
  return found;
}
const every = (part) => { const { fields, values } = names(part); return [...fields, ...values]; };
/** The fourteen blocks, and all that is theirs alone: colours, icons and buttons have pages of their own. */
function blocks() {
  const { tint, icon, link, action, ...own } = schema("blocks").$defs;
  return [...own.block.properties.type.examples, ...every(own)];
}

/** What a page has to name, so that a new field, value or code cannot stay undocumented. */
export const COVERS = {
  "docs/activity.md": () => Object.keys(schema("activity").properties),
  "docs/templates.md": () => schema("activity").properties.template.anyOf[0].enum.filter(Boolean),
  "docs/layout-blocks.md": blocks,
  "docs/buttons-and-questions.md": () => [...Object.keys(schema("blocks").$defs.action.properties), "action", "dismiss", "expired", "ended"],
  // Without the ones that the app sets itself.
  "docs/home-widgets.md": () => Object.entries(schema("widget").properties).flatMap(([field, { deprecationMessage }]) => (deprecationMessage ? [] : field)),
  "docs/limits-and-errors.md": () => every(schema("error")),
  "docs/layouts-themes-profiles.md": () => Object.keys(schema("theme").properties).filter((field) => field !== "$schema"),
  "docs/make-a-recipe.md": () => Object.keys(schema("recipe").properties),
  "docs/make-a-javascript-plugin.md": () => Object.keys(schema("manifest").properties),
};
/** The schema of the rows in a page's tables with the head Field, which must all be real. */
const FIELDS = { "docs/activity.md": "activity", "docs/layout-blocks.md": "blocks", "docs/home-widgets.md": "widget", "docs/layouts-themes-profiles.md": "theme", "docs/make-a-recipe.md": "recipe", "docs/make-a-javascript-plugin.md": "manifest" };

const PRIVATE = [
  ["somebody's folder", /(\/Users|\/home)\/(?!you\b|me\b|runner\b)[\w.-]+/], ["an e-mail address", /[\w.+-]+@(?!example\.com)[\w-]+\.[a-z]{2,}/i],
  ["a key", new RegExp(`\\b${keyPrefix}(live|test|local|wh)_\\w`)], ["an emoji", /\p{Extended_Pictographic}/u],
];
const ALLOWED_HOSTS = new Set(Object.values(hosts));
/** What looks like one of ours: a name under our own, or one that is made up. */
const HOST = new RegExp(`\\b((?:[\\w-]+\\.)*(?:[\\w-]+\\.example|${hosts.site.replaceAll(".", "\\.")}))\\b(?![-.]\\w)`, "g");

/** The commands and options that the app's command knows, from the completions it prints. */
function options() {
  const known = new Map();
  for (const path of setting("CLI")?.split(":") ?? []) {
    for (const [, word, list] of command(path).matchAll(/^ {4}([a-z]+)\) opts="([^"]*)"/gm)) known.set(word, new Set([...list.split(" "), "--json", "--quiet", "-q", "--no-launch", "--socket", "--strict", "-s", "-v", "-p", "-t"]));
  }
  return known;
}

export function checkPages(pages, all = pages) {
  const wrong = [], say = (at, message) => wrong.push(`${at}: ${message}`);
  const byName = new Map([...all, ...pages].map((page) => [page.name, page])), orders = new Map(), known = options();
  for (const page of pages) {
    const { name: file, front, headings, links, spans, tables, prose, samples } = page;
    for (const key of ["title", "summary", "section", "order"]) if (!front[key]) say(file, `its front matter has no ${key}`);
    if (orders.has(front.order)) say(file, `has the order of ${orders.get(front.order)}`);
    orders.set(front.order, file);
    for (const { at, level, text, id } of headings) {
      if (level === 1) say(at, "the title is in the front matter, so headings begin with ##");
      // GitHub leaves a sign out where the website puts a dash, and a link has to work on both.
      if (id !== text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")) say(at, `the website's address of this heading is not #${id}; use plain words`);
    }
    for (const { at, href } of links) {
      if (/^https?:/.test(href)) continue;
      const [path, id] = href.split("#"), target = path ? normalize(join(dirname(file), path)) : file;
      if (!existsSync(join(kit, target)) && !byName.has(target)) say(at, `there is no ${target}`);
      else if (id && !(byName.get(target) ?? readPage(readFileSync(join(kit, target), "utf8"), target)).headings.some((heading) => heading.id === id)) say(at, `${target} has no heading #${id}`);
    }
    for (const { at, text } of [...prose, ...[...spans, ...samples].map(({ at, code }) => ({ at, text: code }))]) {
      for (const [what, pattern] of PRIVATE) if (pattern.test(text)) say(at, `holds ${what}: ${pattern.exec(text)[0]}`);
      for (const [, host] of text.matchAll(HOST)) if (!ALLOWED_HOSTS.has(host)) say(at, `${host} is not one of our hosts`);
    }
    // What the page names: headings, and whole spans and their words, in tables and in the text.
    const named = new Set([...headings.flatMap(({ id }) => id.split("-")), ...spans.flatMap(({ code }) => [code, ...code.split(/[^\w-]+/)])]);
    for (const one of COVERS[file]?.() ?? []) if (!named.has(one)) say(file, `does not name \`${one}\``);
    const real = FIELDS[file] && names(schema(FIELDS[file])).fields;
    for (const { at, head, rows } of real ? tables.filter(({ head }) => head[0] === "Field") : []) {
      for (const [cell] of rows) for (const [, field] of cell.matchAll(/`([^`]+)`/g)) for (const part of field.split(/[.[\]]+/).filter(Boolean)) if (!real.has(part)) say(at, `there is no field ${field}`);
    }
    for (const { at, code } of spans) {
      const [first, word, ...rest] = code.split(/\s+/);
      if (first !== name || !word || !known.size || word.startsWith("-") || word.startsWith("<")) continue;
      if (!known.has(word)) say(at, `there is no command ${name} ${word}`);
      else for (const option of rest.slice(0, rest.includes("--") ? rest.indexOf("--") : undefined)) if (/^--?[a-z]/.test(option) && !known.get(word).has(option.split("=")[0])) say(at, `${name} ${word} has no ${option}`);
    }
    if (file === "docs/command-line.md") {
      for (const [word, list] of known) for (const one of [word, ...list]) if (one && !named.has(one)) say(file, `does not name \`${one}\` of ${name} ${word}`);
    }
    for (const { at, language, options } of samples) if (!language && !("skip" in options)) say(at, "the block has no language");
  }
  return wrong;
}

export function checkSnippets(snippets) {
  const wrong = [], orders = new Set();
  for (const { name: file, snippet } of snippets) {
    const say = (message) => wrong.push(`${file}: ${message}`);
    for (const key of ["title", "for", "shows"]) if (typeof snippet[key] !== "string" || !snippet[key]) say(`has no ${key}`);
    if (!Number.isInteger(snippet.order) || orders.has(snippet.order)) say("needs an order of its own");
    orders.add(snippet.order);
    if (!snippet.docs || !existsSync(join(kit, "docs", snippet.docs))) say(`its page ${snippet.docs} does not exist`);
    for (const id of snippet.plugins ?? []) if (!["plugins", "recipes"].some((folder) => existsSync(join(kit, folder, id)))) say(`there is no plugin ${id}`);
    if (!snippet.languages?.length) say("has no languages");
    for (const { language, label, code } of snippet.languages ?? []) if (!language || !label || !code) say("each language needs language, label and code");
    const text = JSON.stringify(snippet);
    for (const [what, pattern] of PRIVATE) if (pattern.test(text)) say(`holds ${what}: ${pattern.exec(text)[0]}`);
  }
  return wrong;
}

async function main() {
  const { values, positionals } = parseArgs({ options: { static: { type: "boolean" }, verbose: { type: "boolean", short: "v" } }, allowPositionals: true });
  const only = (end) => (positionals.length ? positionals.filter((path) => path.endsWith(end)) : undefined);
  const pages = readPages(only(".md")), snippets = readSnippets(only(".json"));
  const wrong = [...checkPages(pages, readPages()), ...checkSnippets(snippets)];
  if (!values.static) {
    const world = await World.open(), skipped = [];
    let ran = 0;
    // A page is read from top to bottom, but of a snippet a reader takes one language, so each has to work alone.
    const readings = [...pages.map(({ name: file, samples }) => ({ file, id: file.replace(/^docs\/|\.md$/g, ""), samples })),
      ...snippets.flatMap(({ name: file, id, samples, snippet }) => samples.map((sample, i) => ({ file, id: `${id}-${i}`, samples: [sample], card: snippet.card })))];
    const shown = new Set();
    for (const { file, id, samples, card } of readings) {
      const page = await world.page(id);
      for (const [i, sample] of samples.entries()) {
        if ("skip" in sample.options) { skipped.push(`${sample.at}: ${sample.options.skip}`); continue; }
        // What the one before printed is compared there. After a file there is nothing to compare.
        if (sample.language === "text") continue;
        const error = await page.run(sample, samples[i + 1]).catch((error) => error.stack);
        ran++;
        if (card && sample.language !== "json" && (await page.cards()).some(({ title }) => title === card.title)) shown.add(file);
        if (error) wrong.push(`${sample.at}: ${error}`);
        else if (values.verbose) console.log(`ok   ${sample.at}`);
      }
      for (const { entry, error } of await page.plugins()) {
        ran++;
        if (error) wrong.push(`${file}: ${entry}: ${error}`);
        else if (values.verbose) console.log(`ok   ${file}: the fixtures of ${entry}`);
      }
      page.close();
    }
    for (const { name: file, snippet } of snippets) if (!shown.has(file)) wrong.push(`${file}: no language of it shows the card "${snippet.card?.title}"`);
    world.close();
    console.log(`${ran} samples ran, ${skipped.length} cannot run here:\n${skipped.map((line) => `  ${line}`).join("\n")}`);
  }
  for (const line of wrong) console.error(line);
  console.log(wrong.length ? `${wrong.length} wrong` : `${pages.length} pages and ${snippets.length} snippets are right`);
  process.exit(wrong.length ? 1 : 0);
}

if (import.meta.main) await main();
