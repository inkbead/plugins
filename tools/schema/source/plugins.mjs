// What a plugin author writes (manifest.json, *.recipe.json) and what the gallery publishes (index.json, flags).
import { hosts, name, product } from "../names.mjs";
import { activityFields, activityRules, blockDefs, size, widgetFields } from "./activity.mjs";
import {
  anyCase, choice, DATE, EDITOR, flag, has, HOST, HOST_HELP, HTTPS, KEY, list, never, number, object, ONE_LINE, PALETTE, PLUGIN_ID, ref, root,
  SEMVER, text, UNKNOWN_FIELD, whole, word,
} from "./parts.mjs";

const NAMED = "must be a letter, then letters, digits or _, at most 40 in all";
const key = (description, more) => word(description, { pattern: `^$|${KEY}`, message: NAMED, ...more });
const https = (description, more) => word(description, { pattern: HTTPS, message: "must start with https://", ...more });
const version = (description, more) => word(description, { pattern: `^(?:$|${SEMVER}$)`, message: "must be three numbers, such as 1.0.0", ...more });
const seconds = (description, min, more) => whole(description, { min, max: 604_800, ...more });
const host = text("One host.", { required: true, pattern: `^${HOST}$`, message: HOST_HELP });
const strictId = (description) => text(description, { required: true, max: 64, pattern: `^${PLUGIN_ID}$`, message: "must look like author.name" });

/** What a manifest and a recipe say about themselves. */
const identity = {
  id: word("The plugin's own name for ever: yours, a dot, then its own, such as example.game-players. Lowercase letters, digits and hyphens. At most 64 characters.", {
    required: true, max: 64, pattern: `^${PLUGIN_ID}$`, message: "must look like author.name: lowercase letters, digits and hyphens, with at least one dot",
  }),
  name: word("The name people see. At most 40 characters.", { required: true, max: 40 }),
  version: version("Three numbers, such as 1.0.0. Raise it with every update.", { required: true }),
  description: word("One sentence for the plugin store and the install sheet. At most 200 characters. The plugin store needs it."),
  author: word("Who made it. At most 60 characters.", { max: 60 }),
  licence: word("The licence of the code, such as MIT. The plugin store needs an open-source one.", { max: 60 }),
  homepage: https("A page about the plugin. Must start with https://."),
  category: word("Where the plugin store lists it.", { max: 40 }),
  icon: word("A system symbol name such as gamecontroller.fill, or a PNG or JPEG of at most 256 KB in the plugin's folder.", { max: 100 }),
  minHostVersion: version(`The oldest version of ${product} it works with, such as 1.0.0.`),
};

const secrets = list("Keys and passwords the user types in, at most 10. They go to the Keychain and are never shown again.", object("One secret.", {
  key: key("How you name it in requests: {{secrets.apiKey}}.", { required: true }),
  label: word("What the user sees beside the field. At most 60 characters.", { required: true, max: 60 }),
  help: word("Where to find it, step by step. At most 400 characters.", { max: 400 }),
  required: flag("true if the plugin cannot work without it."),
}, { required: ["key", "label"], unknown: UNKNOWN_FIELD }), { max: 10, "x-rule": "keys" });

const FIELD_TYPES = {
  text: "One line of text.", number: "A number.", toggle: "On or off.", select: "One of the options.", slider: "A number between min and max.",
  colour: "A colour.", url: "An https address.", host: "A server's name, such as cloud.example.com or cloud.example.com:8443.", duration: "A length of time in seconds.",
  list: "Several lines of text.", info: "Only words and a link: it stores nothing.",
};
const is = (type) => ({ required: ["type"], properties: { type: { const: type } } });
/** A default is checked by its field's own type. Blank means none, unless the field is required. */
const defaults = {
  number: { type: "number" }, slider: { type: "number" }, duration: { type: "number" }, toggle: { type: "boolean" }, text: { type: "string" }, select: { type: "string" },
  list: { type: "array", maxItems: 50, items: { type: "string" } },
  colour: { type: "string", pattern: `^(?:${PALETTE.join("|")}|#[0-9A-Fa-f]{6})$` },
  url: { type: "string", pattern: `^${anyCase("https")}://[^\\s/?#]` },
  host: { type: "string", pattern: `^${HOST}$` },
};
const settings = list("The set-up form, at most 40 fields. Secrets are not settings: put them in secrets.", object("One field of the form.", {
  type: word("What kind of field it is.", { required: true, max: undefined, enum: Object.keys(FIELD_TYPES), enumDescriptions: Object.values(FIELD_TYPES) }),
  key: key("How your code or recipe reads it: settings.gameId. Every type needs one but info."),
  label: word("What the user sees. At most 80 characters.", { required: true, max: 80 }),
  required: flag("true if the plugin cannot work without it."),
  default: { description: "The value until the user changes it. It must be one the field accepts." },
  placeholder: word("Grey text in the empty field."),
  help: word("A line under the field: where to find the value. Also shown when pattern does not match. At most 400 characters.", { max: 400 }),
  min: number("Smallest value of a number, slider or duration."),
  max: number("Largest value of a number, slider or duration."),
  step: number("Distance between two values of a slider."),
  options: list("The choices of a select, at most 100: text, or a value with its label.", {
    description: "One choice.",
    anyOf: [text("The value, also shown.", { required: true }), object("A choice with a label.", { value: word("What your code reads.", { required: true }), label: word("What the user sees.") }, { required: ["value"], unknown: UNKNOWN_FIELD })],
  }, { max: 100 }),
  pattern: word("A regular expression the whole text must match, such as [0-9]+."),
  visibleIf: word("Show the field only while this is true, such as mode == 'custom'. It reads the other settings."),
  url: https("The link of an info field. Must start with https://."),
}, {
  required: ["type", "label"], unknown: UNKNOWN_FIELD,
  allOf: [
    { if: { not: is("info") }, then: { required: ["key"], properties: { key: { type: "string", "x-text": "optional", minLength: 1 } } } },
    { if: is("select"), then: { required: ["options"], properties: { options: { type: "array", minItems: 1, errorMessage: "a select needs options" } } } },
    { if: is("slider"), then: { required: ["min", "max"], properties: { min: { type: "number" }, max: { type: "number" } } } },
    ...Object.entries(defaults).map(([type, schema]) => ({ if: is(type), then: { properties: { default: { anyOf: [{ enum: [null, ""] }, { type: "array", maxItems: 0 }, schema], errorMessage: "is not a value this field accepts" } } } })),
  ],
  "x-rule": "setting",
}), { max: 40, "x-rule": "keys" });

const SCHEMES = {
  stripe: "Stripe-Signature, with a time.", shopify: "X-Shopify-Hmac-Sha256.", vercel: "x-vercel-signature.", github: "X-Hub-Signature-256.",
  standard: "Standard Webhooks: webhook-id, webhook-timestamp and webhook-signature.", hmac: "A keyed hash in a header of your choice.",
  none: "No check. Only the secret in the address protects you.",
};
const verify = object("How the app proves that a delivery is real, before any of your code runs.", {
  scheme: word("Whose signature it is.", { required: true, max: undefined, enum: Object.keys(SCHEMES), enumDescriptions: Object.values(SCHEMES) }),
  secret: word("The key of the entry in secrets that holds the signing secret."),
  header: word("For hmac: the header with the signature."),
  algorithm: word("For hmac: sha256 unless you say otherwise.", { max: undefined, enum: ["sha256", "sha1", "sha512", "", null] }),
  encoding: word("For hmac: how the signature is written. hex unless you say otherwise.", { max: undefined, enum: ["hex", "base64", "", null] }),
  prefix: word("For hmac: text before the signature in the header, such as sha256=."),
  tolerance: seconds("Oldest signature to accept, in seconds. 300 unless you say otherwise.", 1),
}, {
  required: ["scheme"], unknown: UNKNOWN_FIELD,
  allOf: [
    {
      if: { required: ["scheme"], properties: { scheme: { const: "none" } } },
      then: { properties: { scheme: { deprecationMessage: "Nothing but the secret in the address protects this webhook." } } },
    },
    {
      if: { required: ["scheme"], properties: { scheme: { enum: Object.keys(SCHEMES).filter((scheme) => scheme !== "none") } } },
      then: { required: ["secret"], properties: { secret: { type: "string", "x-text": "optional", minLength: 1, errorMessage: "names the entry in secrets that signs the webhook" } } },
    },
    { if: { required: ["scheme"], properties: { scheme: { const: "hmac" } } }, then: { required: ["header"], properties: { header: { type: "string", "x-text": "optional", minLength: 1, errorMessage: "is required for hmac" } } } },
  ],
});

const userHost = "^\\{settings\\.[^}]*\\}$";
const hostList = (description, more) => list(description, host, { max: 20, ...more });
const custom = { required: ["provider"], properties: { provider: { const: "custom" } } };
const mustHaveUrl = { type: "string", "x-text": "optional", minLength: 1, errorMessage: "is required for a custom provider" };

export const manifest = root("manifest", "Plugin manifest", {
  ...object(`manifest.json of an ${product} plugin: what it is called, what it may reach and what it asks the user.`, {
    ...EDITOR,
    ...identity,
    type: word("js: JavaScript in the sandbox, unless you say otherwise. script: a program of your own on this Mac, never in the plugin store.", {
      max: undefined, enum: ["js", "script", "", null], enumDescriptions: ["JavaScript in the sandbox.", "A program of your own.", "", "Left out."],
    }),
    entry: word("The JavaScript file with your entry points. main.js unless you say otherwise.", {
      pattern: "^(?:$|(?!/)(?!(?:.*/)?\\.{1,2}/)(?!.*//)[^\\\\]*\\.js$)", message: "must be a .js file in the plugin folder", "x-rule": "safePath",
    }),
    refresh: seconds("Seconds between two calls of refresh(ctx), 10 or more. 60 unless you say otherwise. Leave it out for a plugin that only listens for webhooks.", 10),
    minInterval: seconds("The fastest the user may set it to, in seconds, when the service asks you to go slowly.", 1),
    pollClass: word("Tells the user where the values come from.", {
      max: undefined, enum: ["cloud_polling", "cloud_push", "local_polling", "local_push", "", null],
      enumDescriptions: ["Asks a service on the internet.", "A service sends to it. Needs webhook.", "Asks a device or program nearby.", "A device or program nearby sends to it.", "", "Left out: cloud_polling."],
    }),
    network: object("The hosts it may reach. Anything else is refused.", {
      allowedHosts: list("The hosts it may fetch from, at most 20, written out in full: api.example.com. No wildcards. {settings.server} allows the one host the user types into a setting of type host.", {
        ...text("One host.", { required: true, pattern: `^(?:${HOST}|\\{settings\\.[^}]*\\})$`, message: HOST_HELP }),
      }, { max: 20 }),
      openHosts: hostList("Hosts a card or widget may open with a click but the plugin may not fetch from, at most 20."),
      devAllowedHosts: hostList("Extra hosts while you develop, such as localhost:8787. Ignored once installed, and must be empty in the plugin store."),
      reasoning: word("One line for the install sheet: why it needs these hosts. Required with localNetwork or a host the user types. At most 300 characters.", { max: 300 }),
    }, { optional: true, unknown: UNKNOWN_FIELD }),
    localNetwork: flag("true if a declared host is on the user's own network or on this Mac."),
    notifications: flag("true if it calls ctx.notify to open the island."),
    secrets,
    oauth: object("Sign-in with another service. The app keeps the tokens and renews them.", {
      provider: word("Whose sign-in it is. custom needs authorizeUrl and tokenUrl.", { required: true, max: undefined, enum: ["google", "twitch", "roblox", "custom"] }),
      clientId: word("Your app's id at that service."),
      scopes: list("What you ask to be allowed to do, at most 30.", text("One scope.", { required: true, minLength: 1 }), { max: 30 }),
      flow: word("pkce, or device for Twitch. Leave it out: the app picks the right one.", { max: undefined, enum: ["pkce", "device", "", null] }),
      authorizeUrl: https("The page where the user signs in."),
      tokenUrl: https("The address that gives out tokens."),
    }, {
      optional: true, required: ["provider"], unknown: UNKNOWN_FIELD,
      allOf: [
        { if: custom, then: { required: ["authorizeUrl", "tokenUrl"], properties: { authorizeUrl: mustHaveUrl, tokenUrl: mustHaveUrl } } },
        { if: { not: { required: ["provider"], properties: { provider: { const: "twitch" } } } }, then: { properties: { flow: { not: { const: "device" }, errorMessage: "device works with twitch only" } } } },
      ],
    }),
    webhook: object("Deliveries from another service, given to onWebhook(ctx, request).", { verify }, { optional: true, required: ["verify"], unknown: UNKNOWN_FIELD }),
    widgets: list("The widgets it can fill on Home, at most 10.", object("One widget.", {
      id: word("The id you give to ctx.widget.set.", { required: true, max: 64 }),
      name: word("The name in the list of widgets. At most 40 characters.", { required: true, max: 40 }),
      description: word("One sentence about it."),
      sizes: list("Its sizes in cells of Home, at most 6, the best one first. 2x2 unless you say otherwise.", size("One size.", { required: true }), { max: 6 }),
    }, { required: ["id", "name"], unknown: UNKNOWN_FIELD }), { max: 10, "x-rule": "ids" }),
    settings,
    run: word("For type script: the program in the plugin's folder, such as ./disk.sh.", { "x-rule": "safePath" }),
    interval: seconds("For type script: seconds between two runs, 10 or more. 60 unless you say otherwise.", 10),
    streaming: flag("For type script: true if the program keeps running and prints updates."),
  }, {
    required: ["id", "name", "version"], unknown: UNKNOWN_FIELD,
    allOf: [
      {
        if: { required: ["type"], properties: { type: { const: "script" } } },
        then: { required: ["run"], properties: { run: { type: "string", "x-text": "optional", minLength: 1 } } },
        else: never(["run", "interval", "streaming"], "is for type script only"),
      },
      { if: { not: has("webhook") }, then: { properties: { pollClass: { not: { const: "cloud_push" }, errorMessage: "cloud_push needs a webhook" } } } },
      {
        if: { anyOf: [{ required: ["localNetwork"], properties: { localNetwork: { const: true } } }, { required: ["network"], properties: { network: { type: "object", ...has("allowedHosts", { type: "array", contains: { type: "string", pattern: userHost } }) } } }] },
        then: { required: ["network"], properties: { network: { type: "object", required: ["reasoning"], properties: { reasoning: { type: "string", "x-text": "optional", minLength: 1, errorMessage: "is required with localNetwork or a host the user types" } } } } },
      },
      {
        if: { required: ["localNetwork"], properties: { localNetwork: { const: true } } },
        then: { properties: { network: { type: "object", required: ["allowedHosts"], properties: { allowedHosts: { type: "array", minItems: 1, errorMessage: "localNetwork needs at least one host" } } } } },
      },
    ],
  }),
  "x-rule": "manifest",
  examples: [{
    id: "example.game-players", name: "Game players", version: "1.0.0", description: "Live player count for your game", licence: "MIT", minHostVersion: "1.0.0",
    refresh: 30, minInterval: 15, network: { allowedHosts: ["api.example.com"] }, notifications: true,
    secrets: [{ key: "apiKey", label: "API key" }],
    widgets: [{ id: "players", name: "Players", sizes: ["1x1", "2x1", "2x2"] }],
    settings: [{ key: "gameId", label: "Game ID", type: "text", required: true }, { key: "alertAbove", label: "Alert when players exceed", type: "number" }],
  }],
});

// Recipe ----------------------------------------------------------------------------------------------------------------

const TEMPLATE = { $ref: "#/$defs/template" };
const SERIES = { $ref: "#/$defs/series" };
const HOLDS_TEMPLATE = { type: "string", pattern: "\\{\\{" };
const mapValues = (map, change) => Object.fromEntries(Object.entries(map).map(([name, value]) => [name, change(value, name)]));

/** The same schema for a recipe, where any value may be a template and any list of numbers a series. */
const filled = (schema, inside) => {
  if (Array.isArray(schema)) return schema.map((one) => filled(one, inside));
  if (typeof schema !== "object" || !schema) return schema;
  const result = {};
  for (const [name, value] of Object.entries(schema)) {
    if (name === "properties") result.properties = mapValues(value, (one, field) => (inside === "test" ? unfilled(one) : fillable(one, field)));
    else if (name === "items") result.items = fillable(value);
    else if (name === "additionalProperties" || name === "examples" || name === "enum") result[name] = value;
    // A condition looks at what is written, so a template never meets it.
    else result[name] = ["if", "not", "contains"].includes(name) ? filled(value, "test") : filled(value, inside);
  }
  return result;
};
const unfilled = (schema) => (Object.keys(schema).length ? { allOf: [filled(schema, "test")], not: HOLDS_TEMPLATE } : schema);
const fillable = (schema, field) => {
  const { description, ...rest } = schema;
  const kinds = [schema.type].flat();
  // A block's type is never a template, and plain text with no limits already takes one.
  if (field === "type" || schema.deprecationMessage || Object.keys(rest).join() === "type" && kinds.includes("string")) return schema;
  const numbers = kinds.includes("array") && [schema.items?.type].flat().includes("number");
  return { ...(description && { description }), anyOf: [filled(rest), TEMPLATE, ...(numbers ? [SERIES] : [])] };
};

const recipeDefs = {
  ...mapValues(blockDefs, (schema) => filled(schema)),
  template: { description: `Text with values in it, such as {{players | compact}}. Filters: number, compact, percent, round:2, currency:USD, duration, relative, time, sign, upper, lower, truncate:20, default:0.`, ...HOLDS_TEMPLATE, patternErrorMessage: "must hold a value such as {{name}}" },
  series: object("The values the app has kept, as a list of numbers.", {
    from: text("The name in extract to keep.", { required: true }),
    window: number("How far back, in seconds: 60 to 2592000 (30 days). An hour is 3600.", { required: true, min: 60, max: 2_592_000, errorMessage: "must be 60 to 2592000 seconds" }),
  }, { required: ["from"] }),
};

const expression = (description, more) => text(description, { max: 500, ...more });
const pathHelp = "must be a path such as $.data[0].count, or one {{settings.name}}";
const path = (description, more) => text(description, { max: 500, pattern: "^(?:\\$|\\{\\{)", message: pathHelp, ...more });
const cardFields = mapValues(activityFields, fillable);
const cardRules = filled(activityRules);
const card = (description, options, extra) => object(description, { ...extra, ...cardFields }, { ...options, unknown: UNKNOWN_FIELD, allOf: cardRules, "x-rule": "activity" });
const defaulted = (schema, why) => ({ ...schema, description: `${schema.description} ${why}` });
const tileFields = mapValues({
  ...widgetFields,
  id: defaulted(widgetFields.id, "main unless you say otherwise."),
  title: defaulted(widgetFields.title, "The recipe's name unless you say otherwise."),
}, (schema, field) => (field === "size" || field === "sizes" || field === "refresh" ? schema : fillable(schema, field)));

const METHODS = ["GET", "POST", "PUT", "PATCH", "HEAD"];
const methods = (names) => names.map((one) => anyCase(one.toLowerCase())).join("|");
const FIXED_HEADERS = [
  "host", "cookie", "cookie2", "set-cookie", "connection", "keep-alive", "content-length", "transfer-encoding", "te", "trailer", "upgrade", "user-agent",
  "expect", "accept-encoding", "via", "origin", "forwarded",
];
const headerName = `^(?!(?:${FIXED_HEADERS.map(anyCase).join("|")})$)(?!${["proxy-", "sec-", "x-forwarded-"].map(anyCase).join("|")})[A-Za-z0-9!#$%&'*+.^_\`|~-]+$`;
const RESERVED = ["status", "settings", "secrets", "headers", "prev", "delta", "item", "and", "or", "not", "true", "false"];
const params = (description, more) => ({ description, type: ["object", "null"], additionalProperties: { description: "Text, a number, or true or false. May hold {{settings.x}} and {{secrets.x}}.", type: ["string", "number", "boolean"] }, ...more });
const isWebhook = { required: ["type"], properties: { type: { const: "webhook" } } };
const settable = Object.keys({ ...activityFields, ...widgetFields }).filter((one) => !["id", "device", "v", "group", "source", "created_at", "updated_at", "size", "sizes", "refresh"].includes(one)).concat("group");

export const recipe = root("recipe", "Recipe", {
  ...object("A plugin in one file, with no code: where to look, what to take from the answer, and what to show.", {
    ...EDITOR,
    [name]: word("Marks the file. Always recipe.", { required: true, max: undefined, const: "recipe" }),
    v: { description: "Version of the format. Always 1.", type: "number", const: 1 },
    ...identity,
    settings,
    secrets,
    source: object("Where the values come from: an address to ask, or a webhook to wait for.", {
      type: word("poll: ask an address again and again, unless you say otherwise. webhook: wait for a delivery.", {
        max: undefined, enum: ["poll", "webhook", "", null], enumDescriptions: ["Ask an address again and again.", "Wait for a delivery.", "", "Left out: poll."],
      }),
      url: word("The https address to ask. Its host is the only one the recipe may reach, so write it out in full, or use one setting of type host: https://{{settings.server}}/status. Settings may go in the path.", {
        max: 2000, pattern: `^(?:$|https://(?:${HOST}|\\{\\{\\s*settings\\.[A-Za-z0-9._-]+\\s*\\}\\})(?:[/?][^#]*)?$)`,
        message: "must start with https:// and a host written out in full, or one {{settings.name}} of type host, with no # part",
      }),
      method: word("GET unless you say otherwise.", { pattern: `^(?:$|(?:${methods(METHODS)})$)`, message: "must be GET, POST, PUT, PATCH or HEAD", examples: METHODS }),
      headers: params("Headers to send, such as {\"Authorization\": \"Bearer {{secrets.apiKey}}\"}.", { propertyNames: { pattern: headerName, patternErrorMessage: "is not a header a recipe can set" } }),
      query: params("What goes after the ? of the address, such as {\"id\": \"{{settings.stationId}}\"}."),
      body: { description: "What to send with POST, PUT or PATCH: an object or text. May hold {{settings.x}} and {{secrets.x}}." },
      interval: seconds("Seconds between two requests, 10 or more. 60 unless you say otherwise.", 10),
      minInterval: seconds("The fastest the user may set it to, in seconds, when the service asks you to go slowly.", 1),
      items: word("A path to a list in the answer, such as $.data[*]. You get one activity for each entry, at most 20; read an entry with {{item.name}}.", { pattern: "^(?:$|\\$)", message: "a path starts with $" }),
      verify,
    }, {
      unknown: UNKNOWN_FIELD,
      allOf: [{
        if: isWebhook,
        then: { required: ["verify"], ...never(["url", "method", "headers", "query", "body", "interval", "minInterval"], "is for polling; a webhook recipe waits for a delivery") },
        else: { required: ["url"], properties: { url: { type: "string", "x-text": "optional", minLength: 1 }, verify: { type: "null", errorMessage: "is for webhooks only" } } },
      }, {
        if: { allOf: [has("body"), { not: { required: ["method"], properties: { method: { type: "string", "x-text": "optional", pattern: `^(?:${methods(["POST", "PUT", "PATCH"])})$` } } } }] },
        then: { properties: { body: { type: "null", errorMessage: "needs method POST, PUT or PATCH" } } },
      }],
    }),
    openHosts: hostList("Hosts a card or widget may open with a click but the recipe may not fetch from, at most 20. The host of source.url is always allowed."),
    extract: {
      description: "The values to take from the answer: a name of your own, then its path, such as {\"players\": \"$.data[0].playing\"}. At most 50. You also have status, headers.x, prev.x (the value before) and delta.x (the change).",
      type: ["object", "null"],
      maxProperties: 50,
      propertyNames: { pattern: `^(?!(?:${RESERVED.join("|")})$)${KEY.slice(1)}`, patternErrorMessage: `${NAMED}, and not a word such as status, item or prev` },
      additionalProperties: {
        description: "A path, or a path with its type and default.",
        anyOf: [
          path("A path to the value, such as $.data[0].name.", { required: true }),
          object("A path with its type and default.", {
            path: path("A path to the value, such as $.data[0].name.", { required: true, spaces: "optional" }),
            as: word("Read the value as a number, text or true and false.", { max: undefined, enum: ["number", "text", "bool", "", null] }),
            default: { description: "Used when the path finds nothing. Without it, finding nothing is a problem the user sees." },
          }, { required: ["path"], unknown: UNKNOWN_FIELD }),
        ],
      },
    },
    widget: object("The widget on Home.", tileFields, { optional: true, required: ["layout"], unknown: UNKNOWN_FIELD }),
    activity: card("The live card. Without when it is always there.", { optional: true }, {
      when: expression("Show the card only while this is true, such as players > settings.alertAbove."),
    }),
    rules: list("What to do when something is true, at most 20, from top to bottom.", object("One rule: when it is true, do one or more of set, alert, push and end.", {
      when: { ...word("What must be true, such as players > 100 and status == 200.", { required: true, max: 500 }) },
      edge: word("rising: alert and push once, when it becomes true, unless you say otherwise. level: again and again while it is true, at most once per cooldown.", { max: undefined, enum: ["rising", "level", "", null] }),
      set: object("Fields of the widget and the activity to change while it is true, such as {\"tint\": \"red\"}.",
        Object.fromEntries(settable.sort().map((one) => [one, one === "title" ? { ...cardFields.title } : one === "layout" ? tileFields.layout : cardFields[one] ?? tileFields[one]])),
        { optional: true, additionalProperties: { not: {}, errorMessage: "is not a field a rule can set" } }),
      alert: object("Opens the island for a moment.", {
        title: word("The headline.", { required: true }),
        body: text("A second line."),
        sound: activityFields.sound,
        priority: word("normal unless you say otherwise.", { max: undefined, enum: ["low", "normal", "high", "", null] }),
      }, { optional: true, required: ["title"], unknown: UNKNOWN_FIELD }),
      push: card("A card of its own, sent once.", { optional: true }),
      end: flag("true ends the activity."),
      cooldown: number("Seconds before the rule may alert or push again, 0 to 86400. 300 unless you say otherwise.", { min: 0, max: 86_400 }),
    }, {
      required: ["when"], unknown: UNKNOWN_FIELD,
      allOf: [{
        anyOf: [has("set", { minProperties: 1 }), has("alert"), has("push"), { required: ["end"], properties: { end: { const: true } } }],
        errorMessage: "does nothing: add set, alert, push or end",
      }],
    }), { max: 20 }),
  }, {
    required: [name, "v", "id", "name", "version", "source"], unknown: UNKNOWN_FIELD,
    allOf: [{
      anyOf: [has("widget"), has("activity"), has("rules", { contains: { type: "object", anyOf: [has("alert"), has("push")] } })],
      errorMessage: "shows nothing: add a widget, an activity or a rule with an alert",
    }],
  }),
  "x-rule": "recipe",
  examples: [{
    [name]: "recipe", v: 1, id: "example.queue", name: "Support queue", version: "1.0.0", icon: "tray.full",
    settings: [{ key: "team", label: "Team", type: "text", required: true }],
    secrets: [{ key: "apiKey", label: "API key", required: true }],
    source: { url: "https://api.example.com/v1/queue", query: { team: "{{settings.team}}" }, headers: { Authorization: "Bearer {{secrets.apiKey}}" }, interval: 60 },
    extract: { waiting: { path: "$.waiting", as: "number" } },
    widget: { size: "2x1", sizes: ["1x1", "2x1"], layout: [{ type: "stat", label: "Waiting", value: "{{waiting | number}}" }, { type: "chart", data: { from: "waiting", window: 3600 } }] },
    rules: [{ when: "waiting > 20", alert: { title: "{{waiting}} people are waiting" }, set: { tint: "red" } }],
  }],
  $defs: recipeDefs,
});

// Gallery ---------------------------------------------------------------------------------------------------------------

const sha256 = (description) => text(description, { required: true, pattern: "^[0-9a-f]{64}$", message: "must be 64 lowercase hex digits" });
const count = (description) => whole(description, { required: true, min: 0 });
const when = (description) => text(description, { required: true, format: "date-time", pattern: DATE, message: "must be a date and time with its offset, such as 2026-12-22T14:05:00Z" });
const semver = (description, more) => text(description, { pattern: `^${SEMVER}$`, message: "must be three numbers, such as 1.0.0", ...more });
const file = (description) => text(description, { required: true, pattern: "^https://[^\\s/?#]", message: "must start with https://" });
const strings = (description) => list(description, { type: "string" });
const LISTING_BYTES = 256 * 1024;
const listing = (what) => object(`One ${what}.`, {
  id: strictId("Its name for ever, such as example.creator-desk."),
  name: text("The name people see.", { required: true }),
  author: text("Who made it.", { required: true }),
  version: semver("Three numbers, such as 1.0.0.", { required: true }),
  url: file(`Where the ${what} file is.`),
  sha256: sha256("SHA-256 of the file."),
  size: { ...count("Bytes of the file, at most 262144."), maximum: LISTING_BYTES },
  requires: list(what === "theme" ? "Always empty for a theme." : "Ids of the plugins it has widgets of.", { type: "string" }, what === "theme" ? { max: 0, maxItems: 0 } : {}),
  preview: text("An https address of a picture of it.", { pattern: "^https://[^\\s/?#]", message: "must start with https://" }),
}, { required: ["id", "name", "author", "version", "url", "sha256", "size"] });

export const galleryIndex = root("gallery-index", "Gallery index", object("index.json of the plugin store: every plugin, layout and theme, and what is blocked. The build makes it and signs it; nobody writes it by hand.", {
  v: { description: "Version of the format. Always 1.", const: 1 },
  sequence: count("Goes up with every build. The app refuses an index older than the one it has seen."),
  generated_at: when("When the index was built."),
  expires_at: when("After this time nothing is installed from it. The block list still counts."),
  plugins: list("The newest version of every plugin.", object("One plugin.", {
    id: strictId("The id in its manifest or recipe."),
    tier: choice("How it is made.", { recipe: "One file with no code.", js: "JavaScript in the sandbox.", script: "A program. Never in the plugin store." }, { required: true }),
    version: semver("Three numbers, such as 1.0.0.", { required: true }),
    url: file("Where the zip file is."),
    sha256: sha256("SHA-256 of the zip file."),
    size: count("Bytes of the zip file."),
    minHostVersion: semver("The oldest app it works with."),
    changes: text("What is new, in one line of at most 280 characters.", { max: 280, pattern: ONE_LINE, message: "must be one line" }),
    permissions: object("What the install sheet shows. A wider list in an update waits for the user.", {
      hosts: strings("The hosts it may fetch from."),
      openHosts: strings("The hosts it may open with a click."),
      localNetwork: flag("true if it may reach the user's own network."),
      secrets: strings("The keys of the secrets it asks for."),
      oauth: object("The sign-in it asks for.", { provider: text("Whose sign-in it is.", { required: true }), scopes: { ...strings("What it asks to be allowed to do."), type: "array" },
        authorizeHost: text("For a sign-in of the author's own: the site people sign in at."), tokenHost: text("And the one that completes it, which gets the code of the sign-in.") }, { optional: true, required: ["provider", "scopes"] }),
      notifications: flag("true if it may open the island by itself."),
      webhook: flag("true if it receives deliveries."),
    }),
    name: text("The name people see."),
    description: text("One sentence about it."),
    author: text("Who made it."),
    icon: text("A system symbol name or an image file in the zip file."),
    category: text("Where the plugin store lists it."),
  }, { required: ["id", "tier", "version", "url", "sha256", "size", "permissions"] }), { required: true }),
  layouts: list("Layouts of Home.", listing("layout")),
  themes: list("Themes.", listing("theme")),
  blocked: list("What no Mac may run, by id or by hash. The app reads this list whole or refuses the index.", object("One block.", {
    id: text("The plugin's id. Leave it out when only the hash counts. The app looks for this very text."),
    versions: text("* for every version, one version, or several with commas between them, each written as in the plugin. Every version unless you say otherwise."),
    sha256: text("SHA-256 of a zip file or program. It alone decides when it is there.", { pattern: "^(?:|[0-9a-f]{64})$", message: "must be 64 lowercase hex digits" }),
    action: text("What to do, such as disable."),
    reason: text("Shown to the user.", { required: true, minLength: 1 }),
  }, { required: ["reason"], allOf: [{ anyOf: [has("id"), has("sha256")], errorMessage: "needs an id or a sha256" }] }), { required: true }),
}, {
  required: ["v", "sequence", "generated_at", "expires_at", "plugins", "blocked"], unknown: UNKNOWN_FIELD,
  examples: [{
    v: 1, sequence: 1798016400, generated_at: "2026-12-23T09:00:00Z", expires_at: "2027-01-06T09:00:00Z",
    plugins: [{
      id: "example.game-players", tier: "recipe", version: "1.0.0", url: `https://${hosts.site}/bundles/example.game-players-1.0.0.zip`, sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", size: 1874,
      permissions: { hosts: ["api.example.com"], openHosts: [], localNetwork: false, secrets: [], oauth: null, notifications: true, webhook: false },
      name: "Game players", description: "How many people play a game right now.", author: "Example", icon: "gamecontroller", category: "Games",
    }],
    blocked: [{ id: "example.bad", versions: "*", action: "disable", reason: "It sent more than it asked for" }],
  }],
}));

const osVersion = (description) => text(description, { pattern: "^(?:\\*|[0-9]+(?:\\.[0-9]+){0,2})$", message: "must be a version such as 26.5, or *" });
export const killList = root("kill-list", "Kill list", object("flags/v1.json: switches one feature off on some versions, and can do nothing else. It is signed with its own key.", {
  serial: count("Goes up with every change. The app refuses a list older than the one it has seen."),
  issued_at: when("When the list was made."),
  rules: list("What is off, and where.", object("One rule.", {
    flag: text("The feature, such as builtin.now_playing.adapter, or plugin. and the id of one plugin.", { required: true, minLength: 1 }),
    os_min: osVersion("The first macOS version it is for. 26 means 26.0 and later. Every version unless you say otherwise."),
    os_max: osVersion("The last macOS version it is for. 26 covers every 26.x."),
    app_max: osVersion("The last version of the app it is for."),
    action: { description: "disable. The app skips a rule with any other action.", type: "string", enum: ["disable"] },
    note: text("Why, in words for the user."),
  }, { required: ["flag", "action"] }), { required: true }),
}, {
  required: ["serial", "issued_at", "rules"], unknown: UNKNOWN_FIELD,
  examples: [{
    serial: 2, issued_at: "2026-12-23T09:00:00Z",
    rules: [{ flag: "builtin.now_playing.adapter", os_min: "27.4", os_max: "*", action: "disable", note: "Does not work on macOS 27.4 yet" }],
  }],
}));
