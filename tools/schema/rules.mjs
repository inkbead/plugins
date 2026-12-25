// What a schema cannot say, under the name it has in "x-rule". A rule gets the value, its path, who sends it, and `say`
// with `error(path, message, code)`, `warn(…)` and `hint(…)`. A value that holds {{…}} is only known later, so it passes.
import { characters, checkPath, ruleNames, singleName, templateParts } from "./language.mjs";

const SPACES = "\\t-\\r \\u0085\\u00a0\\u1680\\u2000-\\u200b\\u2028\\u2029\\u202f\\u205f\\u3000";
const EDGES = new RegExp(`^[${SPACES}]+|[${SPACES}]+$`, "g");
export const trim = (text) => text.replace(EDGES, "");
export const join = (at, key) => (at ? `${at}.${key}` : key);

/** Who is on this Mac, and so may use files and other kinds of links. */
const LOCAL = new Set(["cli", "token", "automation", "script", "builtin"]);
export const SENDERS = [...LOCAL, "plugin", "recipe", "cloud_key", "webhook", "url_app"];
const list = (value) => (Array.isArray(value) ? value : []);

/** This Mac or the user's own network, by what is written alone, as the app's `HostPort.isOwnNetwork`. */
export const isOwnNetwork = (host) => {
  const name = host.toLowerCase().replace(/:\d+$/, ""), [a, b] = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(name)?.slice(1).map(Number) ?? [];
  return /^(.+\.)?localhost$|\.local$|^\[(::1\]|f[cd]|fe[89ab])/.test(name) || a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254);
};
const fields = (value) => (value !== null && typeof value === "object" && !Array.isArray(value) ? value : {});
const text = (value) => (typeof value === "string" ? trim(value) : "");
const isGiven = (value) => value !== undefined && value !== null;
const isFilled = (value) => typeof value === "string" && value.includes("{{");
/** `run`, or the message of the Error it throws. */
const attempt = (run, failed) => { try { return run(); } catch (error) { failed(error.message); return undefined; } };

const isEmoji = (value) => characters(value).length === 1
  && (/^\p{Emoji_Presentation}/u.test(value) || (/^\p{Emoji}/u.test(value) && ([...value].length > 1 || value.codePointAt(0) > 0x238c)));

const HOST = /^(?:(?=.{1,253}(?::|$))[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[[0-9a-f:.]*:[0-9a-f:.]*\])(?::\+?0*([1-9]\d{0,4}))?$/;
/** `host` or `host:port` in one form, or undefined when it is neither. */
export function hostOf(value) {
  const host = value.toLowerCase(), found = HOST.exec(host);
  if (!found || Number(found[1] ?? 1) > 65_535) return undefined;
  return found[1] ? `${host.slice(0, host.lastIndexOf(":"))}:${Number(found[1])}` : host;
}

function unique(items, key, at, { error }, message = "is used twice") {
  const seen = new Set();
  items.forEach((item, index) => {
    const value = fields(item)[key], name = text(value);
    if (!name || isFilled(value)) return;
    if (seen.has(name)) error(`${at}[${index}].${key}`, message);
    seen.add(name);
  });
}

// The app's regular expressions are the system's own. JavaScript lacks some of what they allow, and is laxer elsewhere.
const NOT_JAVASCRIPT = /\(\?(?:[a-z#>-]|<[=!])|[*+?}]\+|[$^][*+?]|\\[0AGHNQRXZhz]|\\[ux]\{|\[(?:\^?\]|:)|&&|--/;
/** The pattern as a RegExp for a whole text, null when only the app can tell, undefined when it is wrong. */
export function regexOf(pattern) {
  if (/[{}]/.test(pattern.replace(/\\(?:[xNpPu]\{[^}]*\}|.)|\[(?:\\.|[^\]\\])*\]|\{\d+(?:,\d*)?\}/gs, ""))) return undefined;
  // JavaScript's strict mode knows no escaped hyphen or quote, which many people write.
  const strict = pattern.replace(/\\([\s\-_"'`~!@#%&=:;,<>])/g, (_, sign) => `\\x${sign.charCodeAt(0).toString(16).padStart(2, "0")}`);
  try { new RegExp(strict, "u"); return NOT_JAVASCRIPT.test(pattern) ? null : new RegExp(`^(?:${strict})$`, "u"); } catch { /* perhaps only the strict mode minds */ }
  try { new RegExp(pattern); return null; } catch { return NOT_JAVASCRIPT.test(pattern) ? null : undefined; }
}

/** Whether a setting's `default` fits what the field itself says; its type is the schema's part. */
function fits(field, value) {
  if (value === "" || (Array.isArray(value) && !value.length)) return field.required !== true;
  if (typeof value === "number") return !(value < (field.min ?? -Infinity) || value > (field.max ?? Infinity));
  const type = text(field.type), regex = text(field.pattern) ? regexOf(text(field.pattern)) : null;
  if (type === "select") return list(field.options).some((option) => (typeof option === "string" ? option : text(fields(option).value)) === value);
  if (type === "colour" || type === "toggle") return true;
  if (type === "host" && !hostOf(value)) return false;
  return [value].flat().every((one) => characters(one).length <= 2000 && (!regex || regex.test(one)));
}

/** What a manifest and a recipe have in common. */
function plugin(json, verify, { level }, { error }) {
  const settings = list(json.settings).map(fields), names = new Set(settings.map(({ key }) => text(key)));
  settings.forEach(({ visibleIf }, index) => {
    const at = `settings[${index}].visibleIf`, rule = text(visibleIf), fail = (message) => error(at, message);
    const unknown = rule && [...attempt(() => ruleNames(rule), fail) ?? []].find((name) => !names.has(name.replace(/^settings\./, "")));
    if (unknown) fail(`${unknown} is not a setting`);
  });
  const secret = text(fields(verify.value).secret);
  if (secret && text(verify.value.scheme) !== "none" && !list(json.secrets).some((one) => text(fields(one).key) === secret)) error(`${verify.at}.secret`, `${secret} is not a declared secret`);
  if (level === "gallery") for (const key of ["description", "licence"]) if (!text(json[key])) error(key, "is required in the plugin store");
}

export const rules = {
  icon(icon, at, { source }, { error, warn }) {
    const lower = icon.toLowerCase();
    if (lower.startsWith("file:") && !LOCAL.has(source)) error(at, "a file icon works only for senders on this Mac");
    else if (lower.startsWith("plugin:")) { if (source !== "plugin") error(at, "a plugin: icon works only in a plugin"); } else if (lower.includes("://")) { if (source === "url_app") warn(at, "a link never loads images", "image_skipped"); }
    // Only a Mac knows which symbols it has.
    else if (!/^[a-z0-9.]+$/.test(icon) && !isEmoji(icon)) warn(at, "is not a symbol name or one emoji: the template's own icon is drawn", "unknown_icon");
  },

  image(src, at, { source }, { error, warn }) {
    if (/^file:\/\//i.test(src) && !LOCAL.has(source)) error(at, "a file image works only for senders on this Mac");
    else if (/^plugin:/i.test(src) && source !== "plugin") error(at, "a plugin: image works only in a plugin");
    else if (/^https:\/\//i.test(src) && source === "url_app") warn(at, "a link never loads images", "image_skipped");
  },

  link(url, at, { source, schemes }, { error }) {
    const scheme = url.slice(0, url.indexOf(":")).toLowerCase();
    if (!["https", ...(LOCAL.has(source) ? ["http", "file", "mailto", ...schemes] : [])].includes(scheme)) error(at, `${scheme}: links do not work from this sender`);
    // The app and the cloud read odd addresses differently, so what either of them refuses is refused.
    else if (/^https?$/.test(scheme) && (/^[^/]*\/\/[^/?#]*[\s\\\p{Cc}]/u.test(url) || !URL.canParse(url))) error(at, "is not a web address");
  },

  sound(sound, at, { source }, { warn }) { if (source !== "plugin") warn(at, "a plugin: sound works only in a plugin: the default plays", "ignored_field"); },

  actions(actions, at, _, say) { unique(actions, "id", at, say, "each button needs an id of its own"); },
  ids(items, at, _, say) { unique(items, "id", at, say); },
  keys(items, at, _, say) { unique(items, "key", at, say); },

  layout(blocks, at, { source }, { error }) {
    const buttons = blocks.flatMap(({ type }, index) => (type === "buttons" ? [`${at}[${index}]`] : []));
    if (blocks.reduce((sum, { type, items }) => sum + 1 + (type === "row" ? list(items).length : 0), 0) > 24) error(at, "is at most 24 blocks, counting the ones inside rows");
    if (buttons.length > 1) error(buttons[1], "a layout has at most one buttons block");
    else if (buttons.length && blocks.at(-1).type !== "buttons") error(buttons[0], "the buttons block comes last");
    if (buttons.length && source === "url_app") error(buttons[0], "a link cannot carry buttons");
  },

  activity(card, at, { source, route }, { error, warn }) {
    const has = (key) => isGiven(card[key]), inferred = ["layout", "timer", "score", "steps"].find(has);
    const buttons = list(card.layout).findIndex((block) => fields(block).type === "buttons");
    const template = has("template") ? card.template : inferred === "layout" ? "custom" : inferred ?? ((has("actions") && card.state === "needs_action") ? "approval" : "status");
    if (card.v > 1) warn(join(at, "v"), "this version reads format 1", "newer_schema");
    if (has("device") && source !== "cloud_key") warn(join(at, "device"), "is for the cloud only", "ignored_field");
    if (source === "url_app") {
      if (has("actions")) error(join(at, "actions"), "a link cannot carry buttons");
      if (template === "approval") error(join(at, "template"), "a link cannot ask for an approval");
      if (card.priority === "high") warn(join(at, "priority"), "a link is never above normal", "ignored_field");
      return;
    }
    if (route || source === "builtin") return;
    const [items, path] = has("actions") ? [list(card.actions), "actions"] : buttons >= 0 ? [list(card.layout[buttons].items), `layout[${buttons}].items`] : [[], ""];
    items.forEach(({ id, url }, index) => {
      if (isGiven(url) || (template === "timer" && ["pause", "reset"].includes(id))) return;
      error(join(at, `${path}[${index}]`), "needs a url, because nothing of yours is listening for the press", "no_delivery_route");
    });
  },

  widget(widget, at, { route }, { error, warn }) {
    if (widget.v > 1) warn(join(at, "v"), "this version reads format 1", "newer_schema");
    if (route) return;
    for (const [path, blocks] of Array.isArray(widget.layout) ? [["layout", widget.layout]] : Object.entries(fields(widget.layout)).map(([size, blocks]) => [`layout.${size}`, list(blocks)])) {
      blocks.forEach(({ type, items }, index) => type === "buttons" && items.forEach(({ url }, item) => {
        if (!isGiven(url)) error(join(at, `${path}[${index}].items[${item}]`), "needs a url, because nothing of yours is listening for the press", "no_delivery_route");
      }));
    }
  },

  setting(field, at, _, { error, hint }) {
    const pattern = text(field.pattern), regex = pattern && regexOf(pattern);
    if (isGiven(field.min) && isGiven(field.max) && field.min > field.max) error(`${at}.min`, "is larger than max");
    if (regex === undefined) error(`${at}.pattern`, "is not a valid regular expression");
    if (regex === null) hint(`${at}.pattern`, "could not be tried here: only the app can tell what it matches");
    if (isGiven(field.default) && text(field.type) !== "info" && !fits(field, field.default)) error(`${at}.default`, "is not a value this field accepts");
  },

  safePath(path, at, _, { error }) {
    const parts = path.replace(/^\.\//, "").split("/");
    if (/[\\\x00-\x1f\x7f]/.test(path) || new TextEncoder().encode(path).length > 200 || parts.some((part) => ["", ".", ".."].includes(part))) error(at, "must be a file in the plugin folder");
  },

  manifest(manifest, _, ctx, say) {
    const { error, warn } = say, network = fields(manifest.network), settings = list(manifest.settings).map(fields);
    plugin(manifest, { value: fields(fields(manifest.webhook).verify), at: "webhook.verify" }, ctx, say);
    list(network.allowedHosts).forEach((host, index) => {
      const key = typeof host === "string" && /^\{settings\.(.*)\}$/s.exec(host)?.[1];
      if (typeof key === "string" && !settings.some((one) => text(one.key) === key && text(one.type) === "host")) error(`network.allowedHosts[${index}]`, `needs a setting ${key} of type host`);
      const at = typeof key === "string" ? settings.find((one) => text(one.key) === key)?.default : host;
      if (manifest.localNetwork !== true && typeof at === "string" && isOwnNetwork(at)) warn(`network.allowedHosts[${index}]`, 'is in your own network, which a plugin can only ask with "localNetwork": true');
    });
    if (ctx.level !== "gallery") return;
    if (text(manifest.type) === "script") error("type", "script plugins are not allowed in the plugin store");
    if (list(network.devAllowedHosts).length) error("network.devAllowedHosts", "must be empty in the plugin store");
  },

  recipe(recipe, _, ctx, say) {
    const { error, warn } = say, source = fields(recipe.source), extract = fields(recipe.extract), names = new Set(Object.keys(extract));
    plugin(recipe, { value: fields(source.verify), at: "source.verify" }, ctx, say);
    if (!isGiven(recipe.source)) return;
    const settings = list(recipe.settings).map(fields), isSetting = (name, type) => settings.some((one) => text(one.key) === name && (type ? text(one.type) === type : text(one.type) !== "info"));
    const secrets = new Set(list(recipe.secrets).map((one) => text(fields(one).key))), hasItems = Boolean(text(source.items));
    let readsStatus = false;

    const use = (name, at, inSource) => {
      const [head, ...tail] = name.split("."), rest = tail.join(".");
      if (head === "settings") { if (!isSetting(rest)) error(at, `${rest} is not a setting`); } else if (head === "secrets") {
        if (!secrets.has(rest)) error(at, `${rest} is not a declared secret`);
        else if (!inSource) error(at, "secrets can only be used inside source");
      } else if (inSource) error(at, `${name} is not known yet when the request is made; use settings or secrets`);
      else if (name === "status" || name === "prev.status") readsStatus = true;
      else if (!((head === "headers" && rest) || (head === "item" && hasItems) || (["prev", "delta"].includes(head) && names.has(rest)) || (!tail.length && names.has(name)))) error(at, `${name} is not a name in extract`);
    };
    const template = (value, at, inSource = false) => {
      const parts = attempt(() => templateParts(value), (message) => error(at, message));
      for (const { name, filters } of parts?.filter((part) => part.name) ?? []) {
        use(name, at, inSource);
        if (name.startsWith("secrets.") && filters.length) error(at, "a secret is used as it is, without a filter");
      }
      return parts;
    };
    const rule = (value, at) => { if (typeof value === "string") for (const name of attempt(() => ruleNames(trim(value)), (message) => error(at, message)) ?? []) use(name, at); };
    /** Every text in a value, and every `{"from": name}` in it. */
    const walk = (value, at, visit) => {
      if (typeof value === "string") visit(value, at);
      else if (Array.isArray(value)) value.forEach((item, index) => walk(item, `${at}[${index}]`, visit));
      else if (isGiven(fields(value).from) && !("type" in value)) {
        if (!names.has(value.from)) error(`${at}.from`, "must be a name in extract");
        if (value.window !== undefined && !(value.window >= 60 && value.window <= 2_592_000)) error(`${at}.window`, "must be 60 to 2592000 seconds");
      } else for (const [key, item] of Object.entries(fields(value))) walk(item, `${at}.${key}`, visit);
    };

    // The request.
    const address = text(source.url), [, authority = "", tail = ""] = /^https:\/\/([^/?#]*)(.*)$/s.exec(address) ?? [];
    const own = authority.includes("{{") ? undefined : hostOf(authority), open = new Set(list(recipe.openHosts).map((host) => typeof host === "string" && hostOf(host)));
    if (authority.includes("{{")) {
      const name = singleName(attempt(() => templateParts(authority), () => {}) ?? []);
      if (!name?.startsWith("settings.") || !isSetting(name.slice(9), "host")) error("source.url", "the host must be written out, or be one {{settings.name}} of type host");
    }
    // No mistake: somebody may still type a server on the internet.
    const typed = settings.findIndex((one) => `settings.${text(one.key)}` === singleName(attempt(() => templateParts(authority), () => {}) ?? []));
    if (isOwnNetwork(typed < 0 ? authority : text(settings[typed].default))) warn(typed < 0 ? "source.url" : `settings[${typed}].default`, "is in your own network, and a recipe can only ask the internet. A plugin with code can ask for your network too");
    if (template(tail, "source.url", true)?.some(({ name }) => name?.startsWith("secrets."))) error("source.url", "secrets go in headers, query or body, not in the address");
    for (const part of ["headers", "query"]) for (const [name, value] of Object.entries(fields(source[part]))) if (typeof value === "string") template(value, `source.${part}.${name}`, true);
    walk(source.body, "source.body", (value, at) => template(value, at, true));

    // The values.
    if (hasItems) {
      attempt(() => checkPath(text(source.items)), (message) => error("source.items", message));
      if (!isGiven(recipe.activity)) error("source.items", "makes one activity per entry, so it needs an activity");
    }
    for (const [name, value] of Object.entries(extract)) {
      const given = typeof value === "string" ? value : text(fields(value).path), at = typeof value === "string" ? `extract.${name}` : `extract.${name}.path`;
      if (!given && typeof value !== "string") continue;
      if (!given.includes("{{")) attempt(() => checkPath(given), (message) => error(at, message));
      else if (!singleName(template(given, at) ?? [])?.startsWith("settings.")) error(at, "must be a path such as $.count, or one {{settings.name}}");
    }

    // What is shown. A card may link to a declared host, but the app loads a picture by itself, so only from the recipe's own.
    const link = (value, parts, at, isImage) => {
      const [literal] = value.split("{{"), hasValues = parts.some(({ name }) => name), end = literal.slice(8).search(/[/?#]/);
      const unsure = () => warn(at, "is checked against the declared hosts at every update");
      if (!literal.startsWith("https://")) return hasValues && !literal ? unsure() : error(at, "must start with https://");
      const host = end < 0 && hasValues ? undefined : hostOf(end < 0 ? literal.slice(8) : literal.slice(8, end + 8));
      if (!host) unsure();
      else if (host !== own && (isImage || !open.has(host))) error(at, `${host} is not the recipe's host${isImage ? ", so an image cannot come from it" : "; add it to openHosts"}`);
      return undefined;
    };
    const output = (value, at) => walk(value, at, (one, path) => {
      if (path === "activity.when") return;
      const parts = template(one, path);
      if (parts && path.endsWith(".url")) link(one, parts, path, false);
      if (parts && (path.endsWith(".src") || (path.endsWith(".icon") && one.includes("://")))) link(one, parts, path, true);
    });
    const buttons = (card, at) => [["actions", card.actions], ...list(card.layout).flatMap((block, index) => (fields(block).type === "buttons" ? [[`layout[${index}].items`, block.items]] : []))]
      .flatMap(([path, items]) => list(items).flatMap((item, index) => (isGiven(fields(item).url) ? [] : [`${at}.${path}[${index}].url`])));
    const card = (value, at) => { for (const path of buttons(fields(value), at)) error(path, "is required: a recipe's button can only open a link"); };

    list(recipe.rules).map(fields).forEach(({ when, set, alert, push }, index) => {
      const at = `rules[${index}]`;
      rule(when, `${at}.when`);
      for (const [key, value] of Object.entries({ set, alert, push })) output(value, `${at}.${key}`);
      card(push, `${at}.push`);
    });
    output(recipe.widget, "widget");
    for (const layout of [recipe.widget, ...Object.values(fields(fields(recipe.widget).layout)).map((blocks) => ({ layout: blocks }))]) for (const path of buttons({ layout: fields(layout).layout }, "widget")) error(path, "is required: a recipe's button can only open a link");
    output(recipe.activity, "activity");
    rule(fields(recipe.activity).when, "activity.when");
    card(recipe.activity, "activity");
    if (hasItems && isGiven(recipe.activity) && !(attempt(() => templateParts(text(fields(recipe.activity).id)), () => {}) ?? []).some(({ name }) => name?.startsWith("item"))) {
      error("activity.id", "needs a value of the entry, such as {{item.id}}, so that each one gets a card of its own");
    }
    if (!hasItems && !readsStatus && !Object.values(extract).some(isGiven)) error("extract", "names no value to show");
  },

  /** The cells of each Home size. What does not fit is moved, so this is a warning. */
  grid(sizes, at, { level }, { error, hint, warn }) {
    for (const [size, [columns, rows]] of Object.entries({ small: [6, 2], medium: [8, 2], large: [10, 3] })) {
      const { pages = [] } = fields(sizes[size]);
      if (pages.length + pages.flatMap(({ widgets }) => widgets).length > 500) { error(`${at}.${size}.pages`, "has more than 500 pages and widgets"); continue; }
      if (pages.length > 6) (level === "gallery" ? error : hint)(`${at}.${size}.pages`, "has more than 6 pages, so nobody else can open the layout");
      pages.forEach(({ widgets }, index) => {
        const taken = new Set();
        widgets.forEach((widget, number) => {
          const [x, y, w, h] = [widget.x, widget.y, widget.w, widget.h].map(Math.round), path = `${at}.${size}.pages[${index}].widgets[${number}]`;
          if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > columns || y + h > rows) { warn(path, `is outside the ${columns} by ${rows} cells of ${size}: the app moves it`, "ignored_field"); return; }
          const cells = Array.from({ length: w * h }, (_cell, cell) => `${x + (cell % w)},${y + Math.floor(cell / w)}`);
          if (cells.some((cell) => taken.has(cell))) warn(path, "covers another widget: the app moves one of them", "ignored_field");
          cells.forEach((cell) => taken.add(cell));
        });
      });
    }
  },

  /** Two profiles whose names differ only in capitals cannot be told apart: the app keeps the first. */
  profiles(profiles, at, _, { warn }) {
    const seen = new Set();
    profiles.forEach(({ name }, index) => {
      if (seen.has(name.toLowerCase())) warn(`${at}[${index}].name`, "is used twice: the app keeps the first profile with a name", "ignored_field");
      seen.add(name.toLowerCase());
    });
  },
};
