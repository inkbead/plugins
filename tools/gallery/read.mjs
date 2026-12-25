// Reads the gallery's folders. A recipe, a JavaScript plugin, a layout and a theme all become the same kind of `entry`.
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extensions, hosts as sites, keyPrefix, name, product } from "../schema/names.mjs";

export const kit = fileURLToPath(new URL("../../", import.meta.url));
/** The product's names, from the kit's one place for them, and what the maintainers set in gallery/gallery.json. */
export const brand = {
  name: product, cli: name, scheme: name, namespace: name, keyPrefix, site: `https://${sites.site}`,
  recipeFile: extensions.recipe, layoutFile: extensions.layout, themeFile: extensions.theme,
  ...JSON.parse(readFileSync(join(kit, "gallery/gallery.json"), "utf8")),
};

// The app's own limits for a plugin folder (PluginBundle).
export const MAX_BYTES = 1_048_576;
const MAX_FILES = 200;

/** Something wrong with a folder, under the name of the check that it breaks. */
export class Problem extends Error {
  constructor(rule, message, file) {
    super(message);
    this.rule = rule;
    this.file = file;
  }
}

export const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Every entry folder of a kit, and whatever else lies where one should be: `readEntry` says what is wrong with that. */
export function folders(root = kit) {
  return ["plugins", "recipes", "gallery/layouts", "gallery/themes"].map((path) => join(root, path)).filter((at) => existsSync(at))
    .flatMap((at) => readdirSync(at).filter((name) => !name.startsWith(".") && name !== "README.md").sort(byName).map((name) => join(at, name)));
}

/** A folder's files as the app reads them: path to bytes, in order. What the app skips goes into `skipped`. */
function readFiles(folder, skipped) {
  const files = new Map(), seen = new Set();
  let total = 0;
  const walk = (at) => {
    for (const item of readdirSync(join(folder, at), { withFileTypes: true }).sort((a, b) => byName(a.name, b.name))) {
      const path = at ? `${at}/${item.name}` : item.name;
      if (item.name.startsWith(".") || item.name === "__MACOSX" || item.name === "node_modules") {
        if (item.name !== ".DS_Store") skipped.push(path);
        continue;
      }
      if (item.isDirectory()) { walk(path); continue; }
      if (!item.isFile()) throw new Problem("files", `${path} is a link. A plugin holds real files only.`, path);
      if (!/^[\x20-\x7e]{1,200}$/.test(path) || path.includes("\\")) throw new Problem("files", `The name of ${path} needs plain letters, digits, dots and hyphens, and at most 200 of them.`, path);
      if (seen.has(path.toLowerCase())) throw new Problem("files", `Two files are called ${path} but for capitals, which a Mac cannot tell apart.`, path);
      seen.add(path.toLowerCase());
      total += statSync(join(folder, path)).size;
      if (total > MAX_BYTES) throw new Problem("files", "The folder holds more than 1 MB, which is all a plugin may have.");
      files.set(path, readFileSync(join(folder, path)));
      if (files.size > MAX_FILES) throw new Problem("files", `The folder holds more than ${MAX_FILES} files.`);
    }
  };
  walk("");
  return files;
}

/** What is installed: everything but the tests, as in the app's own copies of its recipes. */
export const shipped = (entry) => new Map([...entry.files].filter(([path]) => !path.startsWith("fixtures/")));

const PNG = Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), JPEG = Buffer.from([0xff, 0xd8, 0xff]);
/**
 * The size of a PNG or JPEG in pixels as it says itself, and whether the file goes on to its end. Nothing is unpacked. As InkbeadCore/Pictures.swift reads it.
 * `isHeavy`: a small file that takes much to unpack: a large PNG that is interlaced or has a palette, or a JPEG in more passes over the picture than any tool writes.
 */
export function measured(data) {
  if (data.subarray(0, 8).equals(PNG)) {
    if (data.length < 33 || data.toString("latin1", 12, 16) !== "IHDR") return { pixels: 0, isWhole: false };
    const pixels = data.readUInt32BE(16) * data.readUInt32BE(20), [bits, colour] = data.subarray(24);
    const isHeavy = (data[28] !== 0 || colour === 3) && pixels * ({ 0: 1, 4: 2 }[colour] ?? 4) * (bits === 16 ? 2 : 1) > 64e6;
    for (let at = 33; at + 12 <= data.length; at += 12 + data.readUInt32BE(at)) if (data.toString("latin1", at + 4, at + 8) === "IEND") return { pixels, isWhole: true, isHeavy };
    return { pixels, isWhole: false, isHeavy };
  }
  const isHeavy = data.toString("latin1").split("\xff\xda").length > 101;
  for (let at = 2, pixels = 0; at + 4 <= data.length && data[at] === 0xff;) {
    const mark = data[at + 1];
    if (mark === 0xff) { at += 1; continue; }
    if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd7)) { at += 2; continue; }
    const length = data.readUInt16BE(at + 2);
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark) && at + 9 <= data.length) pixels = data.readUInt16BE(at + 5) * data.readUInt16BE(at + 7);
    at += 2 + length;
    // A small picture packed into it has an end of its own, which does not count.
    if (mark === 0xda) return { pixels, isWhole: data.includes(Buffer.from([0xff, 0xd9]), at), isHeavy };
    if (mark === 0xd9 || length < 2) break;
  }
  return { pixels: 0, isWhole: false, isHeavy };
}
/** Whether there is a file and it is the picture that its name says, of at most 40 megapixels and not much work to unpack. */
export const isPicture = (path, data) => data !== undefined && (/\.png$/i.test(path) ? data.subarray(0, 8).equals(PNG) : /\.jpe?g$/i.test(path) && data.subarray(0, 3).equals(JPEG)) && measured(data).pixels <= 40e6 && !measured(data).isHeavy;
/** Whether the app draws it as `plugin:cat.png`: it lies at the top of the folder, is whole and has at most 256 KB. */
export const isDrawn = (path, data) => !path.includes("/") && isPicture(path, data) && data.length <= 256 * 1024 && measured(data).isWhole && measured(data).pixels > 0;

/** Whether it is the sound that its name says, at the top of the folder, where the app finds it for `plugin:ding.wav`. */
export const isSound = (path, data) => {
  const at = (start, text) => data.subarray(start, start + 4).toString("latin1") === text, kind = /^[^/]+\.(wav|aiff|caf|m4a)$/i.exec(path)?.[1].toLowerCase();
  return { wav: () => at(0, "RIFF") && at(8, "WAVE"), aiff: () => at(0, "FORM") && (at(8, "AIFF") || at(8, "AIFC")), caf: () => at(0, "caff"), m4a: () => at(4, "ftyp") }[kind]?.() ?? false;
};

function parse(files, path) {
  try { return JSON.parse(files.get(path).toString("utf8")); } catch (error) { throw new Problem("schema", `${path} is not valid JSON: ${error.message}`, path); }
}

/** One folder. `json` is what the author says about it, `main` the file that says so. */
export function readEntry(folder, root = kit) {
  folder = resolve(folder);
  const at = lstatSync(folder), skipped = [];
  if (!at.isDirectory()) throw new Problem("folder", `${basename(folder)} is a ${at.isSymbolicLink() ? "link" : "file"}. Every plugin, recipe, layout or theme is a folder of its own.`);
  const files = readFiles(folder, skipped);
  const main = [...files.keys()].filter((path) => !path.includes("/") && (path === "manifest.json" || [brand.recipeFile, brand.layoutFile, brand.themeFile].some((end) => path.endsWith(end))));
  if (main.length !== 1) {
    throw new Problem("folder", `The folder needs exactly one of manifest.json, a ${brand.recipeFile}, a ${brand.layoutFile} or a ${brand.themeFile} file, and has ${main.length ? main.join(" and ") : "none"}.`);
  }
  const entry = { folder, source: relative(resolve(root), folder), files, skipped, main: main[0] };
  const kind = main[0].endsWith(brand.layoutFile) ? "layouts" : main[0].endsWith(brand.themeFile) ? "themes" : "plugins";
  if (kind !== "plugins") {
    // The file is only what the app exports, so who made it and which version it is stand beside it.
    if (!files.has("entry.json")) throw new Problem("folder", "A layout or theme needs an entry.json with its id, name, author, version, licence and description.");
    Object.assign(entry, { kind, content: parse(files, main[0]), file: main[0], main: "entry.json" });
  }
  const json = parse(files, entry.main);
  if (json === null || typeof json !== "object" || Array.isArray(json)) throw new Problem("schema", `${entry.main} must hold one JSON object.`, entry.main);
  const text = (key) => (typeof json[key] === "string" ? json[key].trim() : "");
  return {
    ...entry, kind, json, id: text("id"), name: text("name"), version: text("version"), author: text("author"), description: text("description"),
    tier: kind !== "plugins" ? undefined : entry.main === "manifest.json" ? (json.type === "script" ? "script" : "js") : "recipe",
  };
}

const list = (value) => (Array.isArray(value) ? value : []);
const hosts = (value) => [...new Set(list(value).filter((host) => typeof host === "string").map((host) => (host.startsWith("{") ? host : host.toLowerCase())))].sort(byName);

/** What the app will ask the user to allow, in the shape of the signed index. The app works it out again and refuses a difference. */
export function permissions({ tier, json }) {
  const secrets = list(json.secrets).map((secret) => secret?.key).filter((key) => typeof key === "string").sort(byName);
  if (tier === "recipe") {
    const host = /^https:\/\/([^/?#]*)/.exec(json.source?.url ?? "")?.[1];
    const setting = /^\{\{\s*settings\.(\w+)\s*\}\}$/.exec(host ?? "")?.[1];
    return {
      hosts: host ? [setting ? `{settings.${setting}}` : host.toLowerCase()] : [], openHosts: hosts(json.openHosts), localNetwork: false, secrets, oauth: null,
      notifications: list(json.rules).some((rule) => rule?.alert || rule?.push?.priority === "high"), webhook: json.source?.type === "webhook",
    };
  }
  const { provider, scopes, authorizeUrl, tokenUrl } = json.oauth ?? {}, site = (link) => (URL.canParse(link) ? new URL(link).hostname : undefined);
  // At a service of the author's own: the site people sign in at, and the one that gets the code of it.
  const sites = provider === "custom" && { authorizeHost: site(authorizeUrl), tokenHost: site(tokenUrl) };
  return {
    hosts: hosts(json.network?.allowedHosts), openHosts: hosts(json.network?.openHosts), localNetwork: json.localNetwork === true, secrets,
    oauth: json.oauth ? { provider, scopes: list(scopes).toSorted(byName), ...sites } : null,
    notifications: json.notifications === true, webhook: Boolean(json.webhook),
  };
}

/** The widgets that a plugin declares, for the Home. A recipe has one at most. */
export function widgets({ tier, json, name }) {
  if (tier !== "recipe") return list(json.widgets).map((widget) => ({ id: widget?.id, name: widget?.name, sizes: widget?.sizes }));
  return json.widget ? [{ id: json.widget.id ?? "main", name, sizes: json.widget.sizes }] : [];
}

const capital = (text) => String(text).charAt(0).toUpperCase() + String(text).slice(1);
const hostName = (host) => (host.startsWith("{") ? "a host you choose" : host);

/** The permission sheet's lines, in the app's words. */
export function permissionRows(entry) {
  const p = permissions(entry), { json } = entry;
  const signIn = p.oauth?.provider === "custom" ? [...new Set([p.oauth.authorizeHost, p.oauth.tokenHost])].filter(Boolean).join(", completed at ") || "another service" : capital(p.oauth?.provider);
  const verify = (entry.tier === "recipe" ? json.source : json.webhook)?.verify;
  const row = (id, title, granted, detail, otherwise = "not requested") => ({ id, title, granted, detail: granted ? detail : otherwise });
  return [
    row("hosts", "Connect to", p.hosts.length > 0, p.hosts.map(hostName).join(", "), "no site"),
    row("notifications", "Alert you", p.notifications, "open the island by itself"),
    row("secrets", "Keep a secret", p.secrets.length > 0, `${list(json.secrets).map((secret) => secret?.label).join(", ")}, in your Keychain`),
    row("openHosts", "Open links to", p.openHosts.length > 0, p.openHosts.join(", "), "no other site"),
    row("localNetwork", "Local network", p.localNetwork, "reach devices on your network"),
    row("oauth", "Sign in", p.oauth !== null, signIn),
    row("webhook", "Receive webhooks", p.webhook, verify?.scheme === "none" ? "without a signature check" : "signed deliveries only"),
  ];
}

/** Everything `now` asks for that `old` did not, in the words of the app's update row. */
export function widened(now, old) {
  const more = (key) => now[key].filter((item) => !old[key].includes(item));
  const isMoved = now.oauth && ["provider", "authorizeHost", "tokenHost"].some((key) => now.oauth[key] !== old.oauth?.[key]);
  return [
    ...more("hosts").map((host) => `Connect to ${hostName(host)}`),
    ...more("openHosts").filter((host) => !old.hosts.includes(host)).map((host) => `Open links to ${host}`),
    ...(now.localNetwork && !old.localNetwork ? ["Use your local network"] : []),
    ...more("secrets").map((key) => `Keep a secret: ${key}`),
    ...(!isMoved ? [] : now.oauth.provider !== "custom" ? [`Sign in with ${capital(now.oauth.provider)}`]
      : [`Sign in at ${[...new Set([now.oauth.authorizeHost, now.oauth.tokenHost])].join(", completed at ")}`]),
    ...(now.oauth && now.oauth.provider === old.oauth?.provider
      ? now.oauth.scopes.filter((scope) => !old.oauth.scopes.includes(scope)).map((scope) => `Ask ${capital(now.oauth.provider)} for ${scope}`) : []),
    ...(now.notifications && !old.notifications ? ["Alert you"] : []),
    ...(now.webhook && !old.webhook ? ["Receive webhooks"] : []),
  ];
}

/** `## 1.2.0` and the text under it, newest first as the author wrote them; each as one line. */
export function changelog(entry) {
  const text = entry.files.get("CHANGELOG.md")?.toString("utf8") ?? "";
  return text.split(/^## +/m).slice(1).map((part) => {
    const [heading, ...lines] = part.split(/\r?\n/);
    const changes = lines.map((line) => line.trim()).filter(Boolean)
      .map((line) => (/^[-*] /.test(line) ? line.slice(2).trim().replace(/([^.!?])$/, "$1.") : line)).join(" ");
    return { version: heading.trim().split(/\s/)[0].replace(/^\[?v?|\]$/g, ""), changes };
  });
}

/** What the fixtures say comes out, one item per step and in one shape for both tiers. A broken file gives nothing here. */
export function results(entry) {
  const read = (path) => { try { return JSON.parse(entry.files.get(path).toString("utf8")) ?? {}; } catch { return {}; } };
  const objects = (value) => list(value).filter((item) => item !== null && typeof item === "object");
  return [...entry.files.keys()].filter((path) => /^fixtures\/[^/]+\.expected\.json$/.test(path)).flatMap((path) => {
    const fixture = path.slice("fixtures/".length, -".expected.json".length), { title, locale, settings, now, steps } = read(`fixtures/${fixture}.json`);
    const clock = new Date(now ?? NaN);
    return list(read(path).steps).map((step, index) => {
      const isRecipe = entry.tier === "recipe", out = (isRecipe ? step?.output : step) ?? {};
      clock.setTime(clock.getTime() + (Number(list(steps)[index]?.after) || 0) * 1000);
      return {
        fixture, step: index, title, locale, settings, activities: objects([...list(out.activities), ...list(out.pushes)]), widgets: objects(isRecipe ? [out.widget] : out.widgets),
        alerts: objects(out.alerts), ended: objects(list(out.ended).map((end) => (typeof end === "string" ? { id: end } : end))),
        problem: step?.problem ?? (["ok", undefined].includes(step?.outcome) ? undefined : step.outcome),
        // When it was on the sample's clock.
        ...(!Number.isNaN(clock.getTime()) && { now: clock.toISOString() }),
      };
    });
  });
}

export const isId = (text) => text.length <= 64 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(text);
/** No 01.0.0: the app calls that 1.0.0, so the block list, which compares texts, would miss it. */
export const isVersion = (text) => /^(0|[1-9]\d{0,8})(\.(0|[1-9]\d{0,8})){2}(-[0-9A-Za-z.-]+)?$/.test(text);

/** Whether version `a` comes after `b`, by the app's rules: names such as beta.10 by their numbers, letters by their code. */
export function isNewer(a, b) {
  const parts = (text) => { const [numbers, ...rest] = text.split("-"); return [numbers.split(".").map(Number), rest.join("-").match(/\d+|\D/g) ?? []]; };
  const [[x, name], [y, old]] = [parts(a), parts(b)];
  const first = x.findIndex((number, index) => number !== y[index]);
  if (first >= 0) return x[first] > y[first];
  if (!name.length || !old.length) return !name.length && old.length > 0;
  const isNumber = (part) => /^\d/.test(part), at = name.findIndex((part, i) => old[i] === undefined || (isNumber(part) && isNumber(old[i]) ? Number(part) !== Number(old[i]) : part !== old[i]));
  if (at < 0) return false;
  return old[at] === undefined || (isNumber(name[at]) && isNumber(old[at]) ? Number(name[at]) > Number(old[at]) : name[at] > old[at]);
}
