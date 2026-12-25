#!/usr/bin/env node
// Builds what the app and the website read: a bundle per plugin, the signed index of them all, and the catalogue.
//   node tools/gallery/build.mjs --out <folder> [--key <delegated key>] [--now <time>]
// The key may come in GALLERY_KEY instead, which is how the release job has it. Without one everything is written but the signature.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { check as checkShape } from "../schema/check.mjs";
import { check, oneLine } from "./check.mjs";
import { readKey, readKeyFile, signature, stamp, verify } from "./keys.mjs";
import { days, moments, tintOf } from "./moments.mjs";
import { Problem, brand, changelog, folders, isId, isPicture, isVersion, kit, permissionRows, permissions, readEntry, shipped, widgets } from "./read.mjs";
import { zip } from "./zip.mjs";

const DAY = 86_400_000;
const json = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** One good example per look of a card and of each widget, and one alert, out of what the fixtures say comes out. Those of the first moment stand before them.
    `now` is when it was: whoever draws one moves its dates from there to the present, or every countdown would be over. */
function previews(entry) {
  const all = days(entry), tint = tintOf(entry, all), shown = moments(entry), first = shown[0]?.bad === false ? shown[0].day : { cards: [], widgets: [], alerts: [] };
  // English before any other language, then fixtures with the plainest names ("works", not "works-without-a-key"), then the fullest.
  const best = { activity: new Map(), widget: new Map(), alert: new Map() };
  for (const { fixture, now, locale, cards, widgets: tiles, alerts } of all) {
    const add = (kind, group, value) => {
      const rank = (/^(en|$)/.test(locale ?? "") ? 1e9 : 0) - fixture.split("-").length * 1e7 + JSON.stringify(value).length;
      if (!(best[kind].get(group)?.rank >= rank)) best[kind].set(group, { rank, fixture, now, value });
    };
    for (const card of cards) add("activity", `${card.state} ${card.tint}`, card);
    for (const widget of tiles) add("widget", `${widget.id} ${widget.tint}`, widget);
    for (const alert of alerts) add("alert", "", alert);
  }
  // In its own colour next, because another one is often for a bad day.
  const isOwn = ({ value }) => Number((value.tint ?? tint) === tint);
  const list = (kind, front) => {
    const seen = new Set(), all = [...front.map((value) => ({ fixture: first.fixture, now: first.now, value })), ...[...best[kind].values()].sort((a, b) => isOwn(b) - isOwn(a))];
    return all.filter(({ value }) => { const text = JSON.stringify(value); return !seen.has(text) && seen.add(text); }).map(({ fixture, now, value }) => ({ fixture, ...(now && { now }), [kind]: value }));
  };
  return { tint, activities: list("activity", first.cards), widgets: list("widget", first.widgets), alerts: list("alert", first.alerts), moments: shown.map(({ day, ...moment }) => moment) };
}

/** What the website shows of one entry. */
function card(entry, listed) {
  const { json: own, id, kind } = entry;
  const readme = entry.files.get("README.md")?.toString("utf8").replace(/^\s*# .*\n+/, "").trim();
  const common = {
    id, name: entry.name, author: entry.author, version: entry.version, licence: own.licence,
    description: entry.description, readme: readme || entry.description,
    versions: changelog(entry), url: listed.url, size: listed.size, source: entry.source,
  };
  if (kind !== "plugins") {
    return { ...common, requires: listed.requires, preview: listed.preview, install: kind === "layouts" ? `${brand.scheme}://install?layout=${id}` : undefined };
  }
  const { tint, ...shown } = previews(entry), inside = shipped(entry);
  const picture = (path) => (isPicture(path, inside.get(path)) ? `${brand.site}/pictures/${id}-${entry.version}/${path.split("/").map(encodeURIComponent).join("/")}` : undefined);
  const needsKey = (own.secrets ?? []).some((secret) => secret.required);
  return {
    ...common, homepage: own.homepage, tier: entry.tier, categories: [brand.categories[own.category]], icon: picture(own.icon) ? { url: picture(own.icon), tint } : { symbol: own.icon, tint },
    badges: [entry.tier === "recipe" ? "Recipe" : "JavaScript", ...(needsKey ? ["Needs your own key"] : []), ...(listed.permissions.webhook ? [`Needs ${brand.name} Cloud`] : [])],
    // Seconds between two looks at the service; absent for what only waits for a webhook.
    every: entry.tier === "recipe" && own.source.type === "poll" ? own.source.interval ?? 60 : own.refresh,
    permissions: permissionRows(entry), reasoning: own.network?.reasoning,
    settings: (own.settings ?? []).filter((field) => field.type !== "info").map(({ label, type, required = false, help, default: start, placeholder, options }) => (
      { label, type, required, help, default: options?.find((option) => option.value === start)?.label ?? start, placeholder })),
    secrets: (own.secrets ?? []).map(({ label, required = false, help }) => ({ label, required, help })),
    widgets: widgets(entry),
    previews: shown, files: [...inside].map(([path, data]) => ({ path, size: data.length, url: picture(path) })),
    install: `${brand.scheme}://install?plugin=${id}`,
  };
}

/** Every file of the gallery, by path. Nothing is written here, and nothing at all comes out if one entry is wrong. */
export function build({ root = kit, key, now = Date.now(), roots = brand.rootKeys.map((root) => Buffer.from(root, "base64")) } = {}) {
  const files = new Map(), problems = [], entries = [];
  for (const folder of folders(root)) {
    try { entries.push(readEntry(folder, root)); } catch (error) {
      if (!(error instanceof Problem)) throw error;
      problems.push(oneLine(`${folder}: ${error.message}`));
    }
  }
  for (const entry of entries) {
    // Fixtures are not in a bundle, so a gap in them is a matter for the review and never holds back a signature.
    const wrong = check(entry, { entries }).filter(({ level, rule }) => level === "error" && rule !== "fixtures");
    problems.push(...wrong.map(({ message }) => oneLine(`${entry.source}: ${message}`)));
  }
  if (problems.length) throw new Problem("build", problems.join("\n"));

  const publish = (path, data) => {
    // kate.a 1.0.0-1.0.0 and kate.a-1.0.0 1.0.0 would share one address.
    if (files.has(path)) throw new Problem("build", `Two entries would both be ${path}. Give one of them another version.`);
    files.set(path, data);
    return { url: `${brand.site}/${path}`, sha256: sha256(data), size: data.length };
  };
  let blocked;
  try { blocked = JSON.parse(readFileSync(join(root, "gallery/blocked.json"), "utf8")); } catch (error) { throw new Problem("build", `gallery/blocked.json: ${error.message}`); }
  const index = { v: 1, sequence: Math.floor(now / 1000), generated_at: stamp(now), expires_at: stamp(now + 14 * DAY), plugins: [], layouts: [], themes: [], blocked };
  const all = entries.map((entry) => {
    const { kind, id, version, name, author, json: own } = entry;
    let listed;
    if (kind === "plugins") {
      listed = {
        id, tier: entry.tier, version, ...publish(`bundles/${id}-${version}.zip`, zip(shipped(entry))), minHostVersion: own.minHostVersion,
        changes: changelog(entry).find((item) => item.version === version).changes, permissions: permissions(entry),
        name, description: entry.description, author, icon: own.icon, category: own.category,
      };
    } else {
      const end = kind === "layouts" ? brand.layoutFile : brand.themeFile, image = entry.files.get("preview.png");
      listed = {
        id, name, author, version, ...publish(`${kind}/${id}-${version}${end}`, entry.files.get(entry.file)), requires: own.requires ?? [],
        preview: image && publish(`${kind}/${id}-${version}.png`, image).url,
      };
    }
    index[kind].push(listed);
    return { entry, listed };
  });
  files.set("index.json", json(index));
  // The app reads blocked whole or not at all, so one bad line there would take the entire gallery away.
  const { errors } = checkShape("gallery-index", JSON.parse(files.get("index.json")));
  if (errors.length) throw new Problem("build", errors.map(({ path, message }) => `index.json: ${path}: ${message}`).join("\n"));
  // It takes any text for an id and a version, though, and compares letter by letter: a slip would block nothing, and nobody would know.
  blocked.forEach(({ id, versions = "*", sha256 }, index) => {
    const isWrong = !sha256 && !isId(id) ? "id must look like author.name" : versions !== null && versions !== "*" && !versions.split(",").every((one) => isVersion(one.trim())) ? "versions must be *, or versions such as 1.0.0 with commas between them" : "";
    if (isWrong) throw new Problem("build", `gallery/blocked.json: [${index}].${isWrong}`);
  });

  const catalogue = { v: 1, generated_at: index.generated_at, categories: [...new Set(Object.values(brand.categories))], plugins: [], layouts: [], themes: [] };
  for (const { entry, listed: { id, version, sha256 }, listed } of all) {
    const isBlocked = blocked.some((block) => (block.sha256 ? block.sha256 === sha256 : block.id === id && ["*", version].some((v) => (block.versions ?? "*").split(",").map((v) => v.trim()).includes(v))));
    if (isBlocked) continue;
    catalogue[entry.kind].push(card(entry, listed));
    // An icon, a picture in the README and a card's plugin:name.png are files of the bundle, which a browser cannot look into.
    if (entry.kind === "plugins") for (const [path, data] of shipped(entry)) if (isPicture(path, data)) files.set(`pictures/${id}-${version}/${path}`, data);
  }
  files.set("catalogue.json", json(catalogue));
  if (key) {
    const delegation = json(key.delegation), signed = signature(key, files.get("index.json"));
    const until = JSON.parse(Buffer.from(key.delegation.statement, "base64")).expires_at;
    if (!(Date.parse(until) > now)) throw new Problem("keys", `The delegated key ended on ${until}. Make a new one with keys.mjs delegate.`);
    // What the app would refuse is not published. Without root keys there is nothing to hold it against.
    if (roots.length) verify({ index: files.get("index.json"), signature: signed, delegation }, roots, { now });
    files.set("index.json.sig", signed);
    files.set("delegation.json", delegation);
    return { files, index, catalogue, until };
  }
  return { files, index, catalogue };
}

function main() {
  const { values } = parseArgs({ options: { out: { type: "string" }, key: { type: "string" }, now: { type: "string" } } });
  const now = values.now === undefined ? Date.now() : Date.parse(values.now);
  if (!values.out || Number.isNaN(now)) {
    console.error("Usage: node tools/gallery/build.mjs --out <folder> [--key <delegated key>] [--now 2026-12-23T09:00:00Z]");
    process.exit(2);
  }
  const key = values.key ? readKeyFile(values.key, "gallery-index") : process.env.GALLERY_KEY ? readKey(process.env.GALLERY_KEY, "gallery-index") : undefined;
  const { files, index, until } = build({ key, now });
  // An earlier signature does not fit a new index, and a missing one says so more clearly.
  if (!key) for (const path of ["index.json.sig", "delegation.json"]) rmSync(join(values.out, path), { force: true });
  for (const [path, data] of files) {
    mkdirSync(dirname(join(values.out, path)), { recursive: true });
    writeFileSync(join(values.out, path), data);
  }
  const count = (kind) => `${index[kind].length} ${index[kind].length === 1 ? kind.slice(0, -1) : kind}`;
  console.log(`${count("plugins")}, ${count("layouts")} and ${count("themes")} in ${values.out}`);
  if (!key) return console.log("Not signed: no key was given, so the app will not accept this index.");
  console.log(`Signed, sequence ${index.sequence}. The index is good until ${index.expires_at}, its key until ${until}.`);
  // GitHub shows a line like this on the run's page.
  const warn = (text) => console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}${text}`);
  if (!brand.rootKeys.length) warn("gallery/gallery.json names no root key yet, so nobody checked who vouches for this key.");
  if (Date.parse(until) - now < 10 * DAY) warn(`The delegated key ends on ${until}. Make the next one now.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { main(); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
