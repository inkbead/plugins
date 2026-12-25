#!/usr/bin/env node
// The part of a gallery review that a machine can do. People still judge whether a plugin is honest, useful and polite.
//   node tools/gallery/check.mjs plugins/kate.weather            one folder, before you open a pull request
//   node tools/gallery/check.mjs . --base ../before --by kate    all that kate changed, against the kit as it was
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { check as checkShape, checkText, repeatedKeys } from "../schema/check.mjs";
import { hosts as sites } from "../schema/names.mjs";
import { isOwnNetwork } from "../schema/rules.mjs";
import { described, isTitle, moments, TITLE } from "./moments.mjs";
import {
  MAX_BYTES, Problem, brand, changelog, folders, isDrawn, isId, isNewer, isPicture, isSound, isVersion, kit, measured,
  permissionRows, permissions, readEntry, results, shipped, widened, widgets,
} from "./read.mjs";
import { scan } from "./scan.mjs";
import { LONGEST, isTooLong, secondsOf } from "./sound.mjs";
import { zip } from "./zip.mjs";

const LICENCES = [
  "MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "MPL-2.0", "Zlib", "BSL-1.0", "Unlicense", "CC0-1.0", "EUPL-1.2",
  "LGPL-2.1-or-later", "LGPL-3.0-or-later", "GPL-2.0-or-later", "GPL-3.0-or-later", "AGPL-3.0-or-later",
];

/** Keys that services print in a form of their own. A finding never repeats one: the log is public. A stranger chooses the
 * text, so no pattern in this file may take longer than the text is long: `+` and `*` never start all over at every letter. */
const KEYS = {
  "a private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  "an AWS key": /\b(AKIA|ASIA)[0-9A-Z]{16}\b/,
  "a GitHub token": /\b(gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{22})/,
  "a Google key": /\bAIza[\w-]{35}/,
  "a Google sign-in token": /\bya29\.[\w-]{20}/,
  "a Slack token": /\bxox[abeoprs]-[\w-]{10}/,
  "a Stripe key": /\b[sr]k_(live|test)_\w{16}/,
  "a webhook secret": /\bwhsec_[\w+/=]{24}/,
  "an AI provider's key": /\bsk-[\w-]{32}/,
  "an npm token": /\bnpm_[A-Za-z0-9]{36}/,
  "a Discord bot token": /\b[MNO][\w-]{23,25}\.[\w-]{6}\.[\w-]{27}/,
  "a signed web token": /\beyJ[\w-]{10,500}\.eyJ[\w-]{10}/,
  [`an ${brand.name} key`]: new RegExp(`\\b${brand.keyPrefix}(live|test|local|wh)_\\w{16}`),
};
const PERSONAL = {
  "an e-mail address": /\b[\w.+-]{1,64}@(?!([\w-]+\.)*example\.)[\w-]+(\.[\w-]+)*\.[a-z]{2,}\b/i,
  "somebody's home folder": /([\\/]Users|\/home)[\\/]+(?!(you|me|example|user|name|Shared)\b)[\w.-]+/,
  "a cookie": /"(?:set-)?cookie"\s*:\s*"[^"]{8}/i,
  "a key in an address": /[?&](?:api[_-]?key|(?:access|auth)?[_-]?token|key|secret|password)=(?!secret-)[\w.~-]{16}/i,
  "a key in a header": /\bBearer (?!secret-)[\w.~+/-]{20}/,
};
/** A text with the letters that JSON, JavaScript and addresses write as codes, on the same lines. */
const spelled = (text) => text.replace(/(?:\\u00|\\x|%)([2-7][\da-f])/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)));

/** What shows nothing or turns the text around it, so that a person reads something else than a machine. The flags of England, Scotland and Wales are a black flag and such characters. */
const HIDDEN = /\r(?!\n)|[\0-\x08\v\f\x0e-\x1f\x7f-\x9f\xad\u115f\u1160\u180e\u200b\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|(?<!\u{1f3f4}[\u{e0061}-\u{e007a}]{0,6})[\u{e0000}-\u{e0fff}]/u;
const codeOf = (character) => `U+${character.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
/** Every text in a value, with the names of its fields. */
const textsIn = (value) => (typeof value === "string" ? [value] : value === null || typeof value !== "object" ? [] : Object.entries(value).flatMap(([key, item]) => [key, ...textsIn(item)]));

/** Two names with the same shape are easily taken for each other: 1nkbead and inkbead. */
const shape = (name) => name.replace(/rn/g, "m").replace(/vv/g, "w").replace(/[1i]/g, "l").replace(/0/g, "o").replace(/5/g, "s").replace(/-/g, "");

const words = (list) => list.join(", ");
/** Whether a card has one large word. Without a template, the fields decide. */
const isStatus = (card) => (card.template ? card.template === "status" : !["layout", "timer", "score", "steps", "history", "progress"].some((field) => field in card));
const list = (value) => (Array.isArray(value) ? value : []);
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const isText = (data) => !data.includes(0) && Buffer.from(data.toString("utf8")).equals(data);
const scripts = (entry) => [...shipped(entry)].filter(([path, data]) => path.endsWith(".js") && isText(data)).map(([path, data]) => [path, data.toString("utf8")]);

/** Every web address in a text. `isOpen`: what comes next, a `${…}` or `{{…}}`, can still change the host. */
const addresses = ({ text, goesOn = false }) => [...text.matchAll(/\b(https?|wss?):\/\/([^\s/?#"'`\\<>)]*)/gi)].map((match) => ({
  scheme: match[1].toLowerCase(), host: match[2].toLowerCase().split("{{")[0],
  isOpen: match[2].includes("{{") || (goesOn && match.index + match[0].length === text.length),
}));

/** Every address anywhere in a value: what a tap opens, and what the app loads a picture from. */
const links = (value) => (value === null || typeof value !== "object" ? []
  : Object.entries(value).flatMap(([key, item]) => (typeof item !== "string" ? links(item) : ["url", "src", "icon"].includes(key) ? [{ url: item, isPicture: key !== "url" }] : [])));

/**
 * The rules, in the order they are reported. Each gets the entry, `say(level, message, file, line)` and what else is
 * known: `entries` (all of the kit), `before` (this entry in the kit as it was) and `by` (whose change it is).
 */
export const rules = {
  schema(entry, say) {
    const file = entry.file ?? entry.main, kind = { layouts: "layout", themes: "theme" }[entry.kind] ?? (entry.tier === "recipe" ? "recipe" : "manifest");
    const { errors, warnings } = checkText(kind, entry.files.get(file).toString("utf8"), { level: "gallery" });
    for (const [level, found] of Object.entries({ error: errors, warning: warnings })) for (const { path, message } of found) say(level, path ? `${path}: ${message}` : `${file} ${message}`, file);
    // The app would refuse a wrong card, and the website draws these.
    for (const { fixture, activities, widgets } of results(entry)) {
      const wrong = (kind, what) => (value) => { for (const { path, message } of checkShape(kind, value, { source: entry.tier === "recipe" ? "recipe" : "plugin" }).errors) say("error", `A ${what} that comes out is wrong: ${path}: ${message}`, `fixtures/${fixture}.expected.json`); };
      activities.forEach(wrong("activity", "card"));
      widgets.forEach(wrong("widget", "widget"));
    }
  },

  id(entry, say, { entries = [], before, by }) {
    const { id, author } = entry, [space, ...rest] = id.split("."), file = entry.main;
    if (!isId(id)) {
      return say("error", `The id "${id}" must look like your-name.weather: lowercase letters, digits and hyphens, with a dot between.`, file);
    }
    if (space === "my") say("error", `Ids that start with "my." belong to the recipes that people make for themselves in the app. Start it with your GitHub name.`, file);
    if (basename(entry.folder) !== id) say("error", `The folder must be called ${id}, like the id in it.`, file);
    if (slug(author) !== space || /[^ -~]/.test(author)) say("error", `The id starts with "${space}", but the author is "${author}". Both must be the same name.`, file);
    if (entries.some((other) => other.id === id && other.folder !== entry.folder)) say("error", `Another folder already uses the id ${id}.`, file);
    const twin = [brand.namespace, ...entries.map((other) => other.id.split(".")[0])].find((other) => other !== space && shape(other) === shape(space));
    if (twin && !before) say("warning", `${space} is easily taken for ${twin}. A reviewer must know that both are who they seem to be.`, file);
    const same = entry.kind === "plugins" && !before && entries.find((other) => other.kind === "plugins" && other.id.split(".")[0] !== space && other.name.toLowerCase() === entry.name.toLowerCase());
    if (same) say("warning", `${same.id} is called "${same.name}" too. People must be able to tell them apart in the store.`, file);
    if (!by || space === by.toLowerCase()) return;
    const yours = `${by.toLowerCase()}.${rest.join(".")}`;
    if (before) say("warning", `${id} belongs to ${space}, and this change comes from ${by}. A reviewer must know that ${space} agrees.`, file);
    else if (space === brand.namespace) say("error", `Ids that start with ${brand.namespace}. are kept for the project's own plugins. Use ${yours}.`, file);
    else say("error", `Start the id with your own GitHub name, so nobody can take somebody else's: ${yours}.`, file);
  },

  version(entry, say, { before }) {
    if (!isVersion(entry.version)) return say("error", `The version "${entry.version}" must be three numbers with no 0 in front, such as 1.0.0.`, entry.main);
    // It becomes part of a file's name, and one that is too long for a disk would stop the whole list.
    if (entry.version.length > 40) say("error", `The version has ${entry.version.length} characters, and 40 is the most.`, entry.main);
    if (!before || zip(shipped(entry)).equals(zip(shipped(before))) || isNewer(entry.version, before.version)) return;
    say("error", `Files changed, but the version went from ${before.version} to ${entry.version}. It must go up; only fixtures/ may change without that.`, entry.main);
  },

  changelog(entry, say) {
    const { version } = entry, changes = changelog(entry).find((item) => item.version === version)?.changes;
    if (!changes) say("error", `CHANGELOG.md says nothing about ${version}. Add "## ${version}" and a line under it: people read it when they update.`, "CHANGELOG.md");
    else if (changes.length > 280) say("error", `CHANGELOG.md has ${changes.length} characters about ${version}. The app shows at most 280.`, "CHANGELOG.md");
  },

  files(entry, say) {
    for (const [path, data] of entry.files) {
      if (!isText(data) && !isPicture(path, data) && !isSound(path, data)) say("error", `${path} is neither text nor a PNG or JPEG picture of at most 40 megapixels (16 if it is interlaced or has a palette) nor a sound at the top of the folder (wav, aiff, caf or m4a), so nobody can review it.`, path);
    }
    const sounds = [...entry.files].filter(([path, data]) => isSound(path, data)).map(([path, data]) => `${path} (${Math.ceil(data.length / 1024)} KB)`);
    if (sounds.length) say("note", `Brings sounds of its own, which a reviewer must listen to: ${words(sounds)}.`);
    for (const [path, data] of entry.files) {
      if (!isSound(path, data)) continue;
      const seconds = secondsOf(data);
      if (seconds === undefined) say("warning", `${path} does not say how long it is. It may last ${LONGEST} seconds at most, so a reviewer must listen to all of it.`, path);
      else if (isTooLong(seconds)) say("error", `${path} is longer than ${LONGEST} seconds, the most that a plugin's own sound may last; the alert sound plays.`, path);
    }
    for (const [path, script] of scripts(entry)) {
      for (const [, name] of script.matchAll(/\bsound["']?\s*:\s*["'`]plugin:([^"'`\n]*)["'`]/g)) {
        if (!name.includes("${") && !(entry.files.has(name) && isSound(name, entry.files.get(name)))) say("warning", `${path} plays plugin:${name}, which is no sound at the top of the folder, so the app plays the alert sound.`, path);
      }
      for (const [, name] of script.matchAll(/\b(?:icon|src)["']?\s*:\s*["'`]plugin:([^"'`\n]*)["'`]/gi)) {
        if (!name.includes("${") && !isDrawn(name, entry.files.get(name))) say("warning", `${path} shows plugin:${name}, which is no whole PNG or JPEG of at most 256 KB at the top of the folder, so the app draws its usual icon or the alt text.`, path);
      }
    }
    if (zip(shipped(entry)).length > MAX_BYTES) say("error", "The bundle is larger than 1 MB.");
    if (entry.skipped.length) say("warning", `These are not part of a plugin, but everybody could read them in the repository: ${words(entry.skipped)}.`);
  },

  readable(entry, say) {
    const written = [...["README.md", "CHANGELOG.md"].map((path) => [path, [entry.files.get(path)?.toString("utf8") ?? ""]]), ...scripts(entry).map(([path, script]) => [path, [script]]),
      [entry.main, textsIn(entry.json)], [entry.file, textsIn(entry.content)]];
    for (const [path, texts] of written) {
      const found = texts.map((text) => HIDDEN.exec(text)).find(Boolean);
      if (found) say("error", `${path} has a character in it that nobody sees (${codeOf(found[0])}). Take it out: a reviewer must read what the app reads.`, path);
    }
    // A service may send such signs, but in the store they can make a card read otherwise than here.
    for (const { fixture, title, settings, locale, ...shown } of results(entry)) {
      const found = textsIn(shown).map((text) => HIDDEN.exec(text)).find(Boolean), path = `fixtures/${fixture}.expected.json`;
      if (found) say("warning", `${path} has a character in it that nobody sees (${codeOf(found[0])}).`, path);
    }
    for (const [path, script] of scripts(entry)) {
      const letter = /[^\0-\x7f]/u.exec(scan(script).code);
      if (letter) say("error", `${path} has a letter in its code that is easily taken for another (${codeOf(letter[0])}). Use plain letters outside of texts and comments.`, path);
      const lines = script.split("\n"), long = lines.findIndex((line) => line.length > 400);
      if (long >= 0) say("error", `Line ${long + 1} of ${path} has ${lines[long].length} characters. Send the source you write, not a minified file.`, path, long + 1);
      else if (/[#@]\s*sourceMappingURL=|__webpack_require__|\b_0x[0-9a-f]{4}/.test(script)) say("error", `${path} is the output of a build tool. Send what it was made from.`, path);
      else if ((script.match(/\\x[0-9a-f]{2}|\\u(?:[0-9a-f]{4}|\{)/gi) ?? []).length > 20) say("error", `${path} hides text behind codes such as \\x68. Write it out.`, path);
    }
  },

  code(entry, say) {
    const start = entry.json.entry ?? "main.js";
    if (entry.tier === "js" && !entry.files.has(start)) say("error", `The plugin starts with ${start}, which is not in the folder.`, entry.main);
    for (const [path, script] of scripts(entry)) {
      const { code, plain } = scan(script), found = /\beval\b|\bFunction\s*\(|\.constructor\s*\(/.exec(code);
      if (found) say("error", `${path} makes code while it runs (${found[0].replace(/\W+$/, "")}). A reviewer must see all of it, and the app allows none.`, path);
      for (const [, name] of plain.matchAll(/\b(?:import|from)\s*(?:\(\s*)?["']([^"'\n]+)["']/g)) {
        const target = posix.join(posix.dirname(path), name);
        if (!name.startsWith(".") || !name.endsWith(".js") || !shipped(entry).has(target)) say("error", `${path} imports ${name}. Only .js files in the plugin's own folder can be imported.`, path);
      }
    }
  },

  hosts(entry, say) {
    if (entry.kind !== "plugins") return;
    const { json, tier, main } = entry, asked = permissions(entry), isRecipe = tier === "recipe";
    const [reads, opens] = isRecipe ? ["source.url", "openHosts"] : ["network.allowedHosts", "network.openHosts"];
    if (asked.hosts.includes(sites.api) && !json.id.startsWith(`${brand.namespace}.`)) say("error", `${sites.api} answers only the project's own plugins. Ask the service itself.`, main);
    const known = new Set([...asked.hosts, ...asked.openHosts]), used = new Set(isRecipe ? asked.hosts : []);
    for (const [path, script] of scripts(entry)) {
      const { code, texts } = scan(script);
      for (const { line, ...text } of texts) {
        for (const { scheme, host, isOpen } of addresses(text)) {
          used.add(host);
          const at = `Line ${line} of ${path}`;
          if (isOpen) say("warning", `${at} goes on with a value right after "${scheme}://${host}". Write the whole host and a / first, or a reviewer must see where it can lead.`, path, line);
          else if (!known.has(host)) say("error", `${at} names ${host}, which is not in ${reads}. Add it there, or to ${opens} if a card only links to it.`, path, line);
          else if (scheme !== "https" && !asked.localNetwork) say("error", `${at} uses ${scheme}://. ${isOwnNetwork(host) ? 'To ask the local network, set "localNetwork": true in the manifest.' : "Outside the local network only https works."}`, path, line);
        }
      }
      const names = new Set(code.match(/\w+/g));
      for (const host of asked.hosts) if (host.startsWith("{settings.") && names.has(host.slice(10, -1))) used.add(host);
    }
    // A link often comes with the service's answer, so what the fixtures expect counts as well as the source.
    const typed = asked.hosts.filter((host) => host.startsWith("{settings.")).map((host) => host.slice(10, -1));
    const shown = [
      ...(isRecipe ? links([json.widget, json.activity, json.rules]).map((link) => ({ ...link, file: main, own: [] })) : []),
      ...results(entry).flatMap(({ fixture, settings, activities, widgets }) => links([activities, widgets])
        .map((link) => ({ ...link, file: `fixtures/${fixture}.expected.json`, own: typed.map((key) => String(settings?.[key]).toLowerCase()) }))),
    ];
    const wrong = new Map();
    for (const { file, url, isPicture, own } of shown) {
      for (const { host, isOpen } of addresses({ text: url })) {
        if (isOpen || own.includes(host)) continue;
        used.add(host);
        if (isPicture && !asked.hosts.includes(host)) wrong.set(`A picture comes from ${host}, which is not in ${reads}, so the app would not load it.`, file);
        else if (!known.has(host)) wrong.set(`A card links to ${host}, which is not in ${opens}, so the app would not open it.`, file);
      }
    }
    for (const [message, file] of wrong) say("error", message, file);
    for (const host of asked.hosts) if (!used.has(host)) say("error", `${host} is in ${reads}, but the source never uses it. Remove it: people see every host you ask for.`, main);
    for (const host of asked.openHosts) if (!used.has(host)) say("warning", `${host} is in ${opens}, but neither the source nor an expected result links to it.`, main);
  },

  licence(entry, say) {
    const { licence } = entry.json;
    if (!LICENCES.includes(licence)) say("error", `${licence ? `"${licence}"` : "Nothing"} is not an open-source licence we know. Use MIT, or one of: ${words(LICENCES.slice(1))}.`, entry.main);
    else if (licence !== "MIT" && !entry.files.has("LICENSE")) say("error", `The repository's own licence is MIT. To use ${licence}, put its text in the folder as LICENSE.`, entry.main);
  },

  category(entry, say) {
    if (entry.kind === "plugins" && !Object.hasOwn(brand.categories, entry.json.category ?? "")) say("error", `The category must be one of ${words(Object.keys(brand.categories))}.`, entry.main);
  },

  icon(entry, say) {
    if (entry.kind !== "plugins") return;
    const { icon } = entry.json;
    if (typeof icon !== "string") say("error", "Choose an icon: the name of a system symbol such as cloud.sun, or a PNG in the folder.", entry.main);
    else if (/\/|\.(png|jpe?g|pdf|svg|gif|webp)$/i.test(icon)) {
      const data = shipped(entry).get(icon);
      if (!isPicture(icon, data)) say("error", `The icon ${icon} must be a PNG or JPEG in the folder.`, entry.main);
      else if (data.length > 256 * 1024) say("error", `The icon has ${Math.ceil(data.length / 1024)} KB. The app takes at most 256.`, icon);
      else if (!measured(data).isWhole) say("warning", `The icon ${icon} is cut off, so the app draws its usual icon.`, entry.main);
    } else if (!/^[a-z0-9]+(\.[a-z0-9]+)*$/.test(icon)) say("error", `"${icon}" is not the name of a system symbol. Those look like cloud.sun or bell.fill.`, entry.main);
  },

  readme(entry, say) {
    const text = entry.files.get("README.md")?.toString("utf8");
    if (!text) {
      if (entry.kind === "plugins") say("warning", "There is no README.md. Say what people will see, what they enter and what it contacts: it becomes the plugin's page.");
      return;
    }
    if (Buffer.byteLength(text) > 65_536) say("error", "README.md is longer than 64 KB. It is one page, so keep what people need.", "README.md");
    // It becomes a page of the website, so nothing in it may run there or tell another site who reads it. Code is held to the
    // same: where code ends is easy to fake. What is allowed is listed, because there is always one more way to hide the rest.
    const wrong = (found, message) => { if (found) say("error", message, "README.md", text.slice(0, found.index).split("\n").length); };
    wrong(/<(?!https:\/\/[^\s<>]+>)[a-z!/?]/i.exec(text), "README.md has HTML in it, or a < that looks like it. Use plain Markdown, and write <key> as KEY.");
    const pictures = [...text.matchAll(/!\[(?:[^[\]\n]{0,200}\]\((?:\.\/)?([\w-][\w./-]*)\))?/g)];
    wrong(pictures.find(([, path]) => !isPicture(path, shipped(entry).get(path))), "Every picture in README.md must be a PNG or JPEG in the folder, written as ![what it shows](picture.png).");
    wrong(/\](?:\(|:\s)(?!\s*(?:https:\/\/|#|(?:\.\/)?[\w-][\w./-]*(?:[)#\s]|$)))/.exec(text), "Links in README.md must start with https://.");
  },

  fixtures(entry, say) {
    if (entry.kind !== "plugins") return;
    const { json, files } = entry, isRecipe = entry.tier === "recipe";
    const expectedFor = (path) => path.replace(/\.json$/, ".expected.json"), isExpected = (path) => path.endsWith(".expected.json");
    const steps = new Map();
    for (const path of files.keys()) {
      if (!/^fixtures\/[^/]+\.json$/.test(path)) continue;
      const text = files.get(path).toString("utf8");
      try { steps.set(path, JSON.parse(text)); } catch (error) { return say("error", `${path} is not valid JSON: ${error.message}`, path); }
      // The store could show the one while the app compares the other.
      const [twice] = repeatedKeys(text);
      if (twice !== undefined) say("error", `${path} has ${twice} twice.`, path);
    }
    const given = [...steps.keys()].filter((path) => !isExpected(path)), count = (path) => list(steps.get(path)?.steps).length;
    if (!given.length) return say("error", "There are no tests. Put a recorded answer in fixtures/works.json, and what must come of it in fixtures/works.expected.json.");
    for (const path of given) {
      if (!steps.has(expectedFor(path))) say("error", `${path} has no ${basename(expectedFor(path))}, so it tests nothing. If what it shows is right, this writes it: ${writes(entry.source, path)}`, path);
      else if (count(path) !== count(expectedFor(path))) say("error", `${path} has ${count(path)} steps, but its expected file has ${count(expectedFor(path))}.`, path);
    }
    for (const path of steps.keys()) if (isExpected(path) && !given.some((other) => expectedFor(other) === path)) say("error", `${path} belongs to no fixture.`, path);
    for (const path of given) {
      const title = steps.get(path)?.title;
      if (title !== undefined && (!isTitle(title) || HIDDEN.test(title))) say("error", `The title in ${path} ends the sentence "See it when …" in the store: at most ${TITLE} characters on one line, without a full stop, such as "it passes 1,000 stars".`, path);
    }

    const fields = list(json.settings), names = new Set(fields.map((field) => field?.key));
    for (const path of given) {
      const { settings = {}, steps: all } = steps.get(path) ?? {};
      if (settings === null || typeof settings !== "object" || Array.isArray(settings)) { say("error", `settings in ${path} must be an object.`, path); continue; }
      for (const key of Object.keys(settings)) if (!names.has(key)) say("error", `settings.${key} in ${path} is no setting of the plugin.`, path);
      // What the form in the app would not take, no Mac shows. Its own rules for a default say what that is.
      const typed = fields.map((field) => (names.has(field?.key) && ![undefined, null, ""].includes(settings[field?.key]) ? { ...field, default: settings[field.key] } : field));
      for (const { path: at, message } of Object.keys(settings).length ? checkShape(isRecipe ? "recipe" : "manifest", { ...json, settings: typed }).errors : []) {
        const field = fields[/^settings\[(\d+)\]\.default/.exec(at)?.[1]];
        if (field && Object.hasOwn(settings, field.key)) say("error", `settings.${field.key} in ${path} ${message}, so nobody could ever see this.`, path);
      }
      list(all).forEach((step, i) => { if (step?.after !== undefined && !(typeof step.after === "number" && step.after >= 0)) say("error", `Step ${i + 1} of ${path} needs "after", the seconds since the step before it, as a number that is not less than 0.`, path); });
    }

    const out = results(entry), activities = out.flatMap((step) => step.activities), rulesOf = list(json.rules);
    const missing = (what) => say("error", `No fixture shows ${what}. Add one, so that a reviewer can see it.`);
    for (const { id } of widgets(entry)) if (!out.some((step) => step.widgets.some((widget) => widget.id === id))) missing(`the widget "${id}"`);
    const states = new Set([...activities, ...out.flatMap((step) => step.ended)].map((activity) => activity.state));
    const wanted = isRecipe ? [json.activity, ...rulesOf.flatMap((rule) => [rule?.push, rule?.set])].map((part) => part?.state)
      : scripts(entry).flatMap(([, script]) => [...scan(script).plain.matchAll(/\bstate:\s*["'](\w+)["']/g)].map((match) => match[1]));
    for (const state of new Set(wanted)) if (typeof state === "string" && !state.includes("{") && !states.has(state)) missing(`a card whose state is ${state}`);
    // The store has no other picture than these.
    const [first] = moments(entry), makesCard = isRecipe ? json.activity || rulesOf.some((rule) => rule?.push) : scripts(entry).some(([, script]) => /\bactivity\s*\.\s*set\b/.test(scan(script).plain));
    const how = `${isRecipe && typeof json.activity?.when === "string" ? `Add an answer for which "${json.activity.when}" is true` : "Add an answer that makes one"}, such as fixtures/works.json. The store draws the live activity from it.`;
    const [what, seen] = makesCard ? ["the card in the island", "cards"] : widgets(entry).length ? ["a widget", "widgets"] : ["an alert", "alerts"];
    if (!first || first.bad || !first.day[seen].length || !/^(en|$)/.test(first.day.locale ?? "")) say("error", `No fixture shows ${what} in English on a good day, in a step without a problem. ${how}`);
    if (rulesOf.some((rule) => rule?.alert) && !out.some((step) => step.alerts.length)) missing("the alert");
    // A service that is down shows as a problem, unless the plugin makes something of it.
    const isPolling = isRecipe ? json.source?.type !== "webhook" : !json.webhook || json.refresh;
    const answers = given.flatMap((path) => list(steps.get(path)?.steps)).flatMap((step) => [step, ...list(step?.responses)]);
    const hasFailed = out.some((step) => step.problem) || answers.some((answer) => answer?.error || answer?.status === 0 || answer?.status >= 400);
    if (isPolling && !hasFailed) missing("what happens when the service is down or has no answer");
    // A bad day is often written by hand. When nothing at all was recorded, nobody has seen it work.
    if (given.every((path) => steps.get(path)?.unverified)) say("warning", "No fixture is a recorded answer of the service. Tell the reviewer how you tried it with the real one.");
  },

  glance(entry, say) {
    if (entry.kind !== "plugins") return;
    const cards = results(entry).flatMap((step) => step.activities), isOver = ({ state }) => state === "done" || state === "failed";
    const told = (which) => [...new Set(cards.filter(which).map(({ value }) => value).filter((value) => typeof value === "string"))];
    // Of a card that is over the pill shows a tick or a cross, and of a private one a dot.
    const long = told((card) => !isOver(card) && !card.sensitive).filter((value) => [...value].length > 7);
    if (long.length) say("warning", `The pill has room for 7 characters. Longer values in the fixtures: ${words(long.slice(0, 5))}.`);
    const unseen = told((card) => isOver(card) && isStatus(card) && !card.status);
    if (unseen.length) say("warning", `The open card says Done or Failed in large letters, and nowhere what its value is: ${words(unseen.slice(0, 5))}. Put it into status too.`);
  },

  secrets(entry, say) {
    for (const [path, data] of entry.files) {
      if (!isText(data)) continue;
      const text = spelled(data.toString("utf8")), lineOf = (found) => text.slice(0, found.index).split("\n").length;
      for (const [what, pattern] of Object.entries(KEYS)) {
        const found = pattern.exec(text);
        if (found) say("error", `Line ${lineOf(found)} of ${path} looks like ${what}. If it is real, cancel it now: whatever was pushed once is public.`, path, lineOf(found));
      }
      for (const [what, pattern] of Object.entries(PERSONAL)) {
        const found = pattern.exec(text);
        if (found) say(entry.kind === "plugins" ? "warning" : "error", `Line ${lineOf(found)} of ${path} looks like ${what}. Use an invented one, such as kate@example.com or /Users/you.`, path, lineOf(found));
      }
    }
  },

  listing(entry, say, { entries = [] }) {
    if (entry.kind === "plugins") return;
    const { json, files, file } = entry, requires = list(json.requires), preview = files.get("preview.png");
    for (const [key, max] of [["name", 40], ["description", 200], ["author", 60]]) if (!entry[key] || entry[key].length > max) say("error", `entry.json needs a ${key} of at most ${max} characters.`, "entry.json");
    if (files.get(file).length > 256 * 1024) say("error", `${file} is larger than 256 KB, which is all the app takes.`, file);
    if (entry.kind === "themes" && requires.length) say("error", "A theme needs no plugin. Take requires out of entry.json.", "entry.json");
    // A plugin's tile is called <plugin id>/<widget id>.
    const tiles = Object.values(entry.content?.sizes ?? {}).flatMap((size) => list(size?.pages)).flatMap((page) => list(page?.widgets));
    const used = new Map(tiles.map((tile) => String(tile?.kind)).filter((kind) => kind.includes("/")).map((kind) => [kind, kind.split("/")]));
    for (const id of requires) {
      if (!entries.some((other) => other.kind === "plugins" && other.id === id)) say("error", `entry.json requires ${id}, which is not in the plugin store.`, "entry.json");
      else if (![...used.values()].some(([plugin]) => plugin === id)) say("error", `entry.json requires ${id}, but the layout has no widget of it.`, "entry.json");
    }
    for (const [plugin, widget] of used.values()) {
      const owner = entries.find((other) => other.kind === "plugins" && other.id === plugin);
      if (!requires.includes(plugin)) say("error", `The layout has a widget of ${plugin}. Add that to requires in entry.json.`, "entry.json");
      else if (owner && !widgets(owner).some(({ id }) => id === widget)) say("error", `${plugin} has no widget "${widget}".`, file);
    }
    const taps = new Set(tiles.map((tile) => tile?.options?.tap).filter((tap) => tap !== null && typeof tap === "object").flatMap(Object.entries).map(([what, name]) => `${what} ${name}`));
    if (taps.size) say("warning", `A press on a widget does something of the author's choice: ${words([...taps])}. Take it out, or tell the reviewer why.`, file);
    if (!isPicture("preview.png", preview)) say("error", "Add a picture of it as preview.png: people see it before they install.");
  },

  permissions(entry, say, { before }) {
    if (entry.kind !== "plugins") return;
    const now = permissions(entry), asks = permissionRows(entry).filter((row) => row.granted).map((row) => `${row.title.toLowerCase()} (${row.detail})`);
    if (!before) return say("note", asks.length ? `Asks to: ${words(asks)}.` : "Asks for no permission.", entry.main);
    const old = permissions(before), more = widened(now, old), less = widened(old, now);
    if (more.length) say("note", `Asks for more than ${before.version}: ${words(more)}. People must agree again before they get this update.`, entry.main);
    if (less.length) say("note", `No longer asks for what ${before.version} did: ${words(less)}.`, entry.main);
    if (!more.length && !less.length) say("note", `Asks for the same as ${before.version}.`, entry.main);
  },
};

/** The findings of every rule: `{ rule, level, message, file, line }`. An error stops a merge, a warning is for the reviewer. */
export function check(entry, context = {}) {
  const found = [];
  for (const [rule, run] of Object.entries(rules)) {
    // The rule of one field, such as version, has nothing to add once the schema refused that field.
    if (found.some((one) => one.rule === "schema" && one.level === "error" && one.message.startsWith(`${rule}: `))) continue;
    const say = (level, message, file, line) => found.push({ rule, level, message, file, line });
    try { run(entry, say, context); } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      say("error", "A file has lists within lists so deep that it cannot be read.");
    }
  }
  // One line of a script can hold the same mistake thousands of times.
  return [...new Map(found.map((one) => [`${one.rule}\n${one.message}`, one])).values()];
}

/** A command that somebody may copy: a stranger chose the file names. */
const shell = (text) => (/^[\w./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);

/** The command that writes down what comes of a fixture. */
const writes = (source, file) => `${brand.cli} dev ${shell(source)} --simulate ${shell(`${source}/${file}`)} --once --json > ${shell(`${source}/${file.replace(/json$/, "expected.json")}`)}`;

/** A recipe is no program, so its fixtures are played right here, with the app's rules in JavaScript (../schema/recipe.mjs). `seconds`: the most that may take. */
export function playRecipe({ files, folder, main, source }, { seconds = 20 } = {}) {
  const names = [...files.keys()].map((path) => /^fixtures\/([^/]+)\.expected\.json$/.exec(path)?.[1]).filter((name) => name && files.has(`fixtures/${name}.json`));
  const say = (message, file, level = "error") => ({ rule: "test", level, message, file });
  const run = spawnSync(process.execPath, ["--max-old-space-size=256", fileURLToPath(new URL("play.mjs", import.meta.url)), folder, main, ...names], {
    encoding: "utf8", timeout: seconds * 1000, killSignal: "SIGKILL", maxBuffer: 2 ** 24, env: {},
  });
  if (run.status !== 0) {
    const why = run.error?.code === "ETIMEDOUT" ? `it takes longer than ${seconds} seconds` : run.signal || run.error ? "it takes too much memory" : /^\w*Error: .*/m.exec(run.stderr)?.[0] ?? "it stopped";
    return [say(`The fixtures could not be played: ${why}. Make the recipe and the answers in them smaller and simpler.`)];
  }
  return JSON.parse(run.stdout).map(([file, message, isDifference, isUnsure]) => {
    return say(`${file}, ${message}${isDifference ? `. ${isUnsure ? "In this language only the app can tell, so run it there. " : ""}If what it really shows is right, write the expected file again: ${writes(source, file)}` : ""}`, file, isUnsure ? "warning" : "error");
  });
}

/** The app's own test of a plugin. `command`: where its command is, when that is not on the PATH. */
export function testInApp(folder, command = brand.cli, env = process.env) {
  const say = (level, message) => [{ rule: "test", level, message }];
  const run = spawnSync(command, ["test", folder], { encoding: "utf8", timeout: 120_000, env }), output = `${run.stdout ?? ""}${run.stderr ?? ""}`.trim();
  if (run.error?.code === "ENOENT") return say("skipped", `The fixtures were not run, because the ${brand.cli} command is not on this computer.`);
  if (run.status === 2 && output.includes("unknown command")) return say("skipped", `The fixtures were not run, because this version of ${brand.cli} has no test command.`);
  return run.status === 0 ? [] : say("error", `${brand.cli} test: ${output || `stopped with ${run.error?.code ?? run.signal ?? run.status}`}`);
}

/** What comes out of a plugin against what its fixtures claim. Only the app's engine runs JavaScript as the app does. */
export const runFixtures = (entry) => (entry.tier === "recipe" ? playRecipe(entry) : testInApp(entry.folder));

const LABELS = { error: "error  ", warning: "warning", note: "note   ", skipped: "not run" };
// Some of what is printed was written by a stranger, and GitHub obeys lines that start with "::", and "##[" anywhere in one.
export const oneLine = (text) => text.replace(/\s+/g, " ").replace(new RegExp(HIDDEN, "gu"), "").replaceAll("##[", "# #[");
const escaped = (text) => text.replace(/%/g, "%25").replace(/:/g, "%3A").replace(/,/g, "%2C");
const markdown = (text) => oneLine(text).replace(/[\\`*_{}[\]<>()#+!|~&@]/g, "\\$&");

/** `pictures`: what the store will draw, in words and in its order. The author sees it before the pull request, the reviewer before the merge. */
export function report(name, source, found, pictures = []) {
  console.log(oneLine(name));
  for (const { rule, level, message, file, line } of found) {
    if (process.env.GITHUB_ACTIONS) {
      // These show up on the pull request itself, and that needs no right to write there, which a fork must not have.
      const at = file ? `file=${escaped(oneLine(`${source}/${file}`))},${line ? `line=${line},` : ""}` : "";
      console.log(`::${{ error: "error", warning: "warning" }[level] ?? "notice"} ${at}title=${rule}::${oneLine(message).replace(/%/g, "%25")}`);
    } else console.log(`  ${LABELS[level]}  ${rule}: ${oneLine(message)}`);
  }
  if (pictures.length) console.log(["  The store will show:", ...pictures.map((picture, i) => `    ${i + 1}. ${oneLine(picture)}`)].join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### ${markdown(name)}\n\n${found.map(({ rule, level, message }) => `- **${level}** ${rule}: ${markdown(message)}\n`).join("") || "Nothing to say.\n"}${pictures.length ? `\nThe store will show:\n\n${pictures.map((picture, i) => `${i + 1}. ${markdown(picture)}\n`).join("")}` : ""}`);
  }
}

function main() {
  const { values: { base, by }, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: "string" }, by: { type: "string" } } });
  if (!positionals.length) {
    console.error("Usage: node tools/gallery/check.mjs <folder>... [--base <the repository before the change>] [--by <GitHub name>]\nThe folder of the repository itself stands for everything in it.");
    process.exitCode = 2;
    return;
  }
  const isKit = (folder) => existsSync(join(folder, "gallery/gallery.json"));
  // The repository that a folder is in, or this one when it is in none.
  const home = (folder) => (isKit(folder) ? folder : folder === dirname(folder) ? kit : home(dirname(folder)));
  const root = home(resolve(positionals[0]));
  const read = (folder, root) => {
    try { return readEntry(folder, root); } catch (error) {
      if (error instanceof Problem) return error;
      throw error.code === "ENOENT" ? new Error(`There is no folder ${folder}.`) : error;
    }
  };
  const all = new Map(folders(root).map((folder) => [folder, read(folder, root)])), entries = [...all.values()].filter((entry) => !(entry instanceof Problem));
  let folderCount = 0, errors = 0, warnings = 0;
  const tell = (name, source, found, pictures) => {
    folderCount++;
    errors += found.filter(({ level }) => level === "error").length;
    warnings += found.filter(({ level }) => level === "warning").length;
    report(name, source, found, pictures);
  };
  for (const folder of positionals.flatMap((at) => (isKit(at) ? folders(at) : [resolve(at)]))) {
    const near = relative(process.cwd(), folder), name = !near || near.startsWith("..") ? folder : near, entry = all.get(folder) ?? read(folder, root);
    let found, pictures;
    if (entry instanceof Problem) found = [{ rule: entry.rule, level: "error", message: entry.message, file: entry.file }];
    else {
      const old = base && existsSync(join(base, entry.source)) ? read(join(base, entry.source), base) : undefined, before = old instanceof Problem ? undefined : old;
      if (before && zip(entry.files).equals(zip(before.files))) continue;
      found = check(entry, { entries, before, by });
      if (entry.kind === "plugins") {
        // What the schema refuses cannot be played either.
        if (entry.tier !== "recipe" || !found.some(({ rule, level }) => rule === "schema" && level === "error")) found.push(...runFixtures(entry));
        pictures = moments(entry).map(described);
      }
    }
    tell(name, entry.source ?? name, found, pictures);
  }
  if (base && positionals.some(isKit)) {
    for (const folder of folders(resolve(base)).map((folder) => relative(resolve(base), folder))) {
      if (!existsSync(join(root, folder))) tell(folder, folder, [{ rule: "folder", level: "warning", message: "Is gone. Nobody can install it any more, and whoever has it gets no more updates. A reviewer must know that its author agrees." }]);
    }
  }
  const count = (number, what) => `${number} ${what}${number === 1 ? "" : "s"}`;
  console.log(folderCount ? `${count(folderCount, "folder")} checked: ${count(errors, "error")}, ${count(warnings, "warning")}.` : "Nothing to check: no plugin, recipe, layout or theme changed.");
  if (errors) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { main(); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
