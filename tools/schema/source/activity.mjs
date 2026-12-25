// The activity, its layout blocks and the widget: what a sender may push.
import { name } from "../names.mjs";
import {
  anyCase, choice, DATE, flag, has, line, list, never, number, object, ONE_LINE, openChoice, PALETTE, ref, root, SIX_LINES, SIZE, text,
  UNKNOWN_FIELD, whole,
} from "./parts.mjs";

const scheme = (word) => `${anyCase(word)}:`;
const DEFAULT_USED = "Not a known value: the default is used.";
const style = (description, values) => openChoice(description, values, "ignored_field", DEFAULT_USED);
const ID = "^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$";
const ID_HELP = "must be 1 to 64 letters, digits, dots, underscores, colons or hyphens, and start with a letter or digit";
const SET_BY_APP = { deprecationMessage: "Set by the app: what you send is skipped.", "x-code": "ignored_field" };
const stamped = (description) => ({ description, ...SET_BY_APP });

export const TEMPLATES = {
  progress: "A headline and a bar.",
  status: "An icon, a headline and one large status word.",
  counter: "A number, with a chart of its history.",
  steps: "Dots joined by a line, for something with 2 to 8 stages.",
  approval: "A question with one or two buttons. Needs actions.",
  timer: "A clock that counts down or up by itself.",
  score: "Two sides and their scores.",
  custom: "Your own blocks. Needs layout.",
};

export const SOUNDS = {
  none: "Silent.", default: "The user's own alert sound.", chime: "", ping: "", pop: "", knock: "", success: "", failure: "",
};

/** `labels` has `total` entries and `current` is not past `total`. */
const stepRules = [2, 3, 4, 5, 6, 7, 8].map((total) => ({
  if: { required: ["total"], properties: { total: { const: total } } },
  then: {
    properties: {
      current: { maximum: total, errorMessage: "must be 0 to total" },
      labels: { minItems: total, maxItems: total, errorMessage: "must have as many entries as total" },
    },
  },
}));
const stepFields = {
  current: whole("How many steps are done, from 0 to total.", { required: true, min: 0 }),
  total: whole("How many steps there are, 2 to 8.", { required: true, min: 2, max: 8 }),
  labels: list("One short name per step, each at most 16 characters. Give as many as total.", text("Name of the step.", { required: true, max: 16 })),
};

// Blocks ----------------------------------------------------------------------------------------------------------------

const shared = {
  key: text("Any name of your own. Give a block the same key in every update and it moves smoothly to its new place."),
  tint: ref("tint", { description: "Colour of this block, in place of the card's tint." }),
  fallback: text("Text drawn in place of this block by an app too old to know its type."),
};
const block = (type, description, fields = {}, required = [], more = {}) =>
  object(description, { type: { description, const: type }, ...fields, ...shared }, { required: ["type", ...required], unknown: UNKNOWN_FIELD, ...more });

const inRow = {
  text: block("text", "A paragraph.", {
    text: text("At most 280 characters.", { required: true, max: 280 }),
    style: style("How it looks. body unless you say otherwise.", {
      body: "Normal text.", caption: "Small and quiet.", title: "Large.", mono: "Fixed width, for commands and file names.",
    }),
    lines: whole("Most lines to draw, 1 to 4. 2 unless you say otherwise.", { min: 1, max: 4 }),
  }, ["text"]),
  stat: block("stat", "One number with a small label.", {
    label: text("What the number is. At most 24 characters.", { max: 24 }),
    value: text("The number as text, such as 1,284 or 48.2K. At most 12 characters.", { required: true, max: 12 }),
    trend: style("A small arrow beside the number.", { up: "Going up.", down: "Going down.", flat: "No change." }),
  }, ["value"]),
  progress: block("progress", "A bar.", {
    value: number("How full it is, 0 to 1. Leave it out for a dotted track that does not move.", { min: 0, max: 1 }),
    label: text("Words beside the bar."),
  }),
  image: block("image", "A picture.", {
    src: text("An https address of a PNG or JPEG of at most 1 MB, plugin:name.png for a file at the top of the plugin's folder, or file:// from this Mac.", {
      required: true, max: 2048, pattern: `^(?:${anyCase("https")}://|${anyCase("file")}://|(?![\\s\\S]*://))`, message: "must be an https address", "x-rule": "image",
    }),
    size: style("medium unless you say otherwise.", { small: "32 points.", medium: "56 points.", large: "96 points." }),
    shape: style("rounded unless you say otherwise.", { square: "Square corners.", rounded: "Rounded corners.", circle: "A circle." }),
    alt: text("What the picture shows, for VoiceOver and for when it cannot be loaded."),
  }, ["src"]),
  spacer: block("spacer", "Empty space.", { size: style("m unless you say otherwise.", { s: "4 points.", m: "8 points.", l: "16 points." }) }),
  divider: block("divider", "A thin line. Inside a row it stands upright."),
  badge: block("badge", "A word or icon in a small coloured shape.", {
    text: text("At most 16 characters.", { max: 16 }),
    icon: ref("icon"),
    style: style("soft unless you say otherwise.", { filled: "The full tint.", soft: "A pale tint." }),
  }),
  gauge: block("gauge", "A round meter.", {
    value: number("How full it is, 0 to 1.", { required: true, min: 0, max: 1 }),
    text: text("Text in the middle, such as 72%. At most 6 characters.", { max: 6 }),
    label: text("What it measures."),
    style: style("ring unless you say otherwise.", { ring: "A full circle.", arc: "An open curve." }),
  }, ["value"]),
  list: block("list", "Up to 6 lines, each with an icon, a title and a value.", {
    items: list("The lines, at most 6.", object("One line.", {
      icon: ref("icon"),
      title: text("At most 40 characters.", { required: true, max: 40 }),
      value: text("Drawn at the end of the line. At most 12 characters.", { max: 12 }),
      tint: ref("tint"),
    }, { required: ["title"], unknown: UNKNOWN_FIELD }), { required: true, max: 6 }),
    max_rows: whole("Most lines to draw."),
  }, ["items"]),
};
const alone = {
  header: block("header", "An icon with a headline and a quieter line.", {
    icon: ref("icon"),
    text: text("The headline. At most 60 characters.", { required: true, max: 60 }),
    detail: text("The quieter line. At most 80 characters.", { max: 80 }),
  }, ["text"]),
  row: block("row", "Two or three blocks side by side, equally wide. A row cannot hold a row, header, chart, steps or buttons block.", {
    items: list("The blocks, from left to right.", ref("rowBlock"), { required: true, min: 2, max: 3 }),
  }, ["items"]),
  chart: block("chart", "A small chart of up to 120 numbers.", {
    data: list("The values, oldest first.", number("One value.", { required: true }), { required: true, max: 120 }),
    kind: style("line unless you say otherwise.", { line: "A line.", bar: "Bars." }),
    min: number("Value at the bottom edge. The smallest value unless you give one."),
    max: number("Value at the top edge. The largest value unless you give one."),
  }, ["data"]),
  steps: block("steps", "Dots joined by a line, filled up to the current step.", stepFields, ["current", "total"], { allOf: stepRules }),
  buttons: block("buttons", "Up to two buttons. The last block of a layout, and not together with actions.", {
    items: list("The buttons, at most 2.", ref("action"), { required: true, max: 2, "x-rule": "actions" }),
  }, ["items"]),
};
export const BLOCKS = ["header", "text", "stat", "row", "progress", "chart", "steps", "image", "buttons", "spacer", "divider", "badge", "gauge", "list"];
const NOT_IN_ROW = Object.keys(alone);

const defOf = (type) => (type === "steps" ? "stepsBlock" : type);
const unknownBlock = (errorMessage) => ({
  description: "A block of a newer app. Older ones draw its fallback text, or nothing.",
  type: "object",
  properties: { type: { description: "What kind of block it is.", type: "string", not: { enum: BLOCKS }, errorMessage, deprecationMessage: "Not a known block: its fallback text is drawn, or nothing.", "x-code": "unknown_block" }, ...shared },
});
const anyBlock = (types, errorMessage) => ({
  type: "object",
  required: ["type"],
  // Editors offer examples, and no enum here would leave room for newer blocks.
  properties: { type: { description: "What the block is.", examples: types } },
  anyOf: [...types.map((type) => ref(defOf(type))), unknownBlock(errorMessage)],
});

export const blockDefs = {
  icon: text("A system symbol name such as arrow.down.circle, one emoji, an https address of a PNG or JPEG of at most 1 MB, plugin:name.png for a file at the top of the plugin's folder, or file:// from this Mac. A symbol this Mac does not have draws the template's own icon.", {
    spaces: "optional", max: 2048, pattern: `^(?:${anyCase("https")}://|${anyCase("file")}://|${scheme("plugin")}|(?![\\s\\S]*://))`, message: "must be a symbol name, one emoji or an https image", "x-rule": "icon",
  }),
  tint: {
    description: "A palette name or #RRGGBB.",
    "x-text": "trim",
    anyOf: [
      { enum: [...PALETTE, null], errorMessage: "must be a palette name such as blue, or #RRGGBB" },
      { type: "string", pattern: "^#[0-9A-Fa-f]{6}$" },
      { type: "string", pattern: "^[a-z]+$", deprecationMessage: "Not in the palette: the default tint is used.", "x-code": "ignored_field" },
    ],
    errorMessage: "must be a palette name such as blue, or #RRGGBB",
  },
  link: text("Opened with a click. https always works. Senders on this Mac may also use http, file and mailto, and schemes added in Settings > Sources. A plugin or recipe may open only the hosts it declares.", {
    spaces: "trim", max: 2048,
    pattern: `^(?:${anyCase("http")}[Ss]?://[^\\s/?#]|(?!${anyCase("http")}[Ss]?:|${scheme("javascript")}|${scheme("data")}|${scheme(name)})[A-Za-z][A-Za-z0-9+.-]*:)`,
    message: "must be a link such as https://example.com", "x-rule": "link",
  }),
  action: object("A button.", {
    id: text("Comes back to you when the button is pressed. 1 to 32 of a-z, 0-9, _ and -, and different for each button.", {
      required: true, pattern: "^[a-z0-9_-]{1,32}$", message: "must be 1 to 32 of a-z, 0-9, _ and -",
    }),
    label: text("Words on the button. At most 24 characters.", { required: true, spaces: "clean", max: 24 }),
    style: style("How it looks. With no style on any button, the last one is primary.", { default: "Quiet.", primary: "In the tint.", danger: "Red, for something that cannot be undone." }),
    url: ref("link", { description: "Opened when the button is pressed. Needed when nothing of yours is listening for the press: in a recipe, a webhook card or a plain push." }),
  }, { required: ["id", "label"], unknown: UNKNOWN_FIELD }),
  ...Object.fromEntries([...Object.entries(inRow), ...Object.entries(alone)].map(([type, schema]) => [defOf(type), schema])),
  rowBlock: { description: "A block that fits in a row.", ...anyBlock(Object.keys(inRow), `a row cannot hold ${NOT_IN_ROW.slice(0, -1).join(", ")} or ${NOT_IN_ROW.at(-1)}`) },
  block: { description: "One block of a layout.", ...anyBlock(BLOCKS) },
};

const LAYOUT_HELP = "At most 12 blocks, and 24 counting the ones inside rows. A buttons block comes last.";
const layout = (description, options) => list(description, ref("block"), { max: 12, "x-rule": "layout", ...options });

export const blocks = root("blocks", "Layout", {
  ...layout(`Blocks drawn from top to bottom. ${LAYOUT_HELP}`, { required: true, min: 1 }),
  examples: [[{ type: "header", icon: "video", text: "Live for 1h 12m" }, { type: "row", items: [{ type: "stat", label: "Viewers", value: "412" }, { type: "stat", label: "Followers", value: "+38", trend: "up" }] }, { type: "divider" }]],
  $defs: blockDefs,
});

// Activity --------------------------------------------------------------------------------------------------------------

const id = (description, options) => text(description, { spaces: "trim", pattern: ID, message: ID_HELP, ...options });
const side = {
  description: "One side: a number, or its name and score.",
  anyOf: [
    { type: "number" },
    object("One side with its name.", {
      name: text("At most 12 characters.", { max: 12 }),
      score: { description: "A number, or a short text such as 6-4.", type: ["number", "string"] },
      icon: ref("icon"),
      tint: ref("tint"),
    }, { required: ["score"], unknown: UNKNOWN_FIELD }),
  ],
  errorMessage: "must be a number, or an object with name and score",
};
const date = (description) => text(description, { format: "date-time", pattern: DATE, message: "must be a date and time with its offset, such as 2026-12-22T14:05:00Z" });

const buttonsBlock = (items) => ({ type: "object", ...has("type", { const: "buttons" }), ...(items && { required: ["type", "items"], properties: { type: { const: "buttons" }, items } }) });
const some = { type: "array", minItems: 1 };
const without = (...names) => names.map((name) => ({ not: has(name) }));

export const activityFields = {
  id: id("Names the card. Sending the same id again replaces the card. Left out, it is made from the title: Export video becomes export-video."),
  title: line("What is going on, such as Export or Deploy. One line, at most 40 characters.", 40, { required: true }),
  subtitle: text("The headline of the open card. At most 200 characters on up to two lines; a line break is drawn as a space.", { spaces: "joined", max: 200 }),
  detail: text("A line in a fixed-width font, such as a file name. In an approval: the exact command or thing to approve. At most 500 characters and 6 lines.", {
    spaces: "clean", max: 500, pattern: SIX_LINES, message: "must be at most 6 lines",
  }),
  value: line("The one thing beside the notch, such as 64% or $48. At most 16 characters; about 7 fit.", 16),
  progress: number("How far along it is, from 0 to 1. Draws a bar. A value outside is refused, not cut off.", { min: 0, max: 1 }),
  template: openChoice(
    "How the card is drawn. Left out, the other fields decide, in this order: layout, timer, score, steps, actions with needs_action, history, progress.",
    TEMPLATES, "unknown_template", "Not a known template: drawn as status."),
  icon: ref("icon"),
  tint: ref("tint", { description: "Colour of the title, the icon, bars and the main button: a palette name or #RRGGBB." }),
  state: choice("Where it stands. running unless you say otherwise.", {
    running: "Going on.",
    needs_action: "Waits for the user: the card moves to the front.",
    done: "Finished: a tick, then the card ends.",
    failed: "Went wrong: a cross, then the card ends.",
  }, { errorMessage: "must be running, needs_action, done or failed" }),
  actions: list("Up to two buttons. An approval needs at least one. An empty list hides the Pause and Reset buttons of a timer.", ref("action"), { max: 2, "x-rule": "actions" }),
  priority: openChoice("How much the card may interrupt. normal unless you say otherwise.", {
    low: "Never opens the island.",
    normal: "Opens the island for a moment when it needs the user.",
    high: "Also opens it when it starts, finishes or fails, with a sound where the user allows one.",
  }, "ignored_field", "Not a known priority: normal is used."),
  ttl: whole("Seconds until the card ends by itself, counted from your last update. 1 to 604800 (7 days). An approval gets 600 unless you say otherwise.", { min: 1, max: 604_800 }),
  url: ref("link", { description: "Opened when the card is clicked. https always works. Senders on this Mac may also use http, file and mailto, and schemes added in Settings > Sources. A plugin or recipe may open only the hosts it declares." }),
  status: line("A short word at the top right, such as Uploading. Left out, it follows the state. At most 16 characters.", 16),
  history: list("Recent values, oldest first, at most 120: drawn as a small chart. Left out on a counter, the app keeps them itself.", number("One value.", { required: true }), { max: 120 }),
  steps: object("Progress in whole steps, such as a parcel on its way.", stepFields, { optional: true, required: ["current", "total"], unknown: UNKNOWN_FIELD, allOf: stepRules }),
  timer: object("A clock the app runs by itself. Give one of ends_at and started_at.", {
    ends_at: date("Counts down to this time."),
    started_at: date("Counts up from this time."),
    paused: flag("true stops the clock where it is."),
    paused_at: { ...date("When the clock was stopped. Set by the app."), ...SET_BY_APP },
  }, {
    optional: true, unknown: UNKNOWN_FIELD, oneOf: [{ type: "null" }, { type: "object", ...has("ends_at") }, { type: "object", ...has("started_at") }], errorMessage: "needs exactly one of ends_at and started_at",
  }),
  score: object("Two sides and their scores.", {
    home: side,
    away: side,
    clock: text("The time of play, such as 67'. At most 10 characters.", { max: 10 }),
  }, { optional: true, required: ["home", "away"], unknown: UNKNOWN_FIELD }),
  layout: layout(`Your own card, drawn by the custom template. ${LAYOUT_HELP} Send a buttons block or actions, not both.`),
  group: text("Cards of yours with the same group stay together. 1 to 32 letters, digits, dots, underscores, colons or hyphens.", {
    pattern: "^[A-Za-z0-9._:-]{1,32}$", message: "must be 1 to 32 letters, digits, dots, underscores, colons or hyphens",
  }),
  sound: {
    description: "Played if this card may make a sound at all. A plugin can name a file at the top of its own folder: plugin:ding.wav, a wav, aiff, caf or m4a of at most 3 seconds.",
    "x-text": "trim",
    type: ["string", "null"],
    maxLength: 64,
    anyOf: [
      { enum: [...Object.keys(SOUNDS), null], errorMessage: "Not a known sound: the default plays." },
      { type: "string", pattern: "^plugin:", "x-rule": "sound" },
      { type: "string", deprecationMessage: "Not a known sound: the default plays.", "x-code": "ignored_field" },
    ],
  },
  sensitive: flag("true hides the text where others could read it. true for an approval unless you say otherwise."),
  device: text("For the cloud: which Mac shows the card. all, or the id or name of a Mac. On this Mac it means nothing."),
  v: whole("Version of this format. 1, or left out.", { min: 1 }),
  source: stamped("Who sent the card. Set by the app."),
  created_at: stamped("When the card was made. Set by the app."),
  updated_at: stamped("When the card last changed. Set by the app."),
};

const isCustom = [{ required: ["template"], properties: { template: { const: "custom" } } }, { allOf: [has("layout"), ...without("template")] }];

export const activityRules = [
  // custom draws a layout, so it needs one.
  { if: { required: ["template"], properties: { template: { const: "custom" } } }, then: { required: ["layout"], properties: { layout: { type: "array", errorMessage: "custom needs a layout" } } } },
  // An approval needs a button, in actions or in a buttons block.
  {
    if: { allOf: [{ required: ["template"], properties: { template: { const: "approval" } } }, { not: has("layout", { type: "array", contains: buttonsBlock(some) }) }] },
    then: { required: ["actions"], properties: { actions: { type: "array", minItems: 1, errorMessage: "an approval needs 1 or 2 actions" } } },
  },
  // Buttons with needs_action make an approval when nothing else decides the template.
  {
    if: { allOf: [has("actions", { type: "array" }), { required: ["state"], properties: { state: { const: "needs_action" } } }, ...without("template", "layout", "timer", "score", "steps")] },
    then: { properties: { actions: { minItems: 1, errorMessage: "an approval needs 1 or 2 actions" } } },
  },
  {
    if: { allOf: [has("actions", { type: "array" }), has("layout", { type: "array", contains: buttonsBlock() })] },
    then: { properties: { layout: { not: { contains: buttonsBlock() }, errorMessage: "send actions or a buttons block, not both" } } },
  },
  {
    if: { allOf: [has("layout"), has("template", { type: "string", not: { const: "custom" } })] },
    then: { properties: { layout: { deprecationMessage: "Only the custom template draws a layout.", "x-code": "ignored_field" } } },
  },
  {
    if: { allOf: [{ anyOf: isCustom }, has("detail", { type: "string", "x-text": "clean", minLength: 1 })] },
    then: { properties: { detail: { deprecationMessage: "The custom template does not draw detail: use a text block with style mono.", "x-code": "ignored_field" } } },
  },
];

export const activity = root("activity", "Activity", {
  ...object("One live card on the island. Only title is needed.", activityFields, { required: ["title"], unknown: UNKNOWN_FIELD, allOf: activityRules }),
  "x-rule": "activity",
  examples: [
    { title: "Export", status: "Rendering", progress: 0.64, subtitle: "final-cut.mov", detail: "2.1 of 3.3 GB" },
    { id: "players", title: "Players", value: "1,284", subtitle: "Peak today 2,012", history: [1100, 1180, 1240, 1284] },
    { id: "parcel", title: "Parcel", status: "In transit", steps: { current: 3, total: 5, labels: ["Ordered", "Shipped", "Transit", "Out", "Delivered"] } },
    { id: "agent-42", title: "Agent", state: "needs_action", subtitle: "Wants to run", detail: "npm test", actions: [{ id: "deny", label: "Deny" }, { id: "allow", label: "Allow once" }] },
    { id: "tea", title: "Tea", timer: { ends_at: "2026-12-22T14:05:00Z" } },
    { id: "final", title: "Final", status: "Live", score: { home: { name: "ARS", score: 2 }, away: { name: "CHE", score: 1 }, clock: "67'" } },
    { id: "stream", title: "Stream", layout: [
      { type: "header", icon: "video", text: "Live for 1h 12m" },
      { type: "row", items: [{ type: "stat", label: "Viewers", value: "412" }, { type: "stat", label: "Followers", value: "+38" }] },
      { type: "chart", data: [380, 395, 401, 412] },
    ] },
  ],
  $defs: blockDefs,
});

// Widget ----------------------------------------------------------------------------------------------------------------

const SIZE_HELP = "must be WIDTHxHEIGHT in cells of Home, up to 10x3, such as 2x1";
export const size = (description, options) => text(description, { pattern: SIZE, message: SIZE_HELP, ...options });
const tile = (description) => layout(description, { required: true, min: 1 });

export const widgetFields = {
  id: id("Names the widget. Sending the same id again replaces it.", { required: true }),
  title: line("Shown while Home is edited and in the list of widgets. One line, at most 40 characters.", 40, { required: true }),
  size: size("The size it is made for, in cells of Home, such as 2x1. 2x2 unless you say otherwise."),
  sizes: list("The sizes the user may choose, at most 6.", size("One size.", { required: true }), { max: 6 }),
  layout: {
    description: `What the widget draws: one list of blocks for every size, or a list for each size, such as {"1x1": [...], "2x2": [...]}. ${LAYOUT_HELP} Blocks that do not fit are left out, the last first.`,
    anyOf: [
      tile("One list of blocks for every size."),
      { description: "A list of blocks for each size.", type: "object", minProperties: 1, propertyNames: { pattern: SIZE, patternErrorMessage: SIZE_HELP }, additionalProperties: tile("The blocks at this size.") },
    ],
  },
  refresh: whole("Seconds, 10 to 604800. For a pushed widget: it dims after three times this long without an update. How often a plugin runs is in its manifest.", { min: 10, max: 604_800 }),
  icon: ref("icon"),
  tint: ref("tint", { description: "Main colour: a palette name or #RRGGBB." }),
  url: ref("link", { description: "Opened when the widget is clicked. A plugin or recipe may open only the hosts it declares." }),
  sensitive: flag("true hides the values where others could read them."),
  v: whole("Version of this format. 1, or left out.", { min: 1 }),
  source: stamped("Who sent the widget. Set by the app."),
  updated_at: stamped("When the widget last changed. Set by the app."),
};

export const widget = root("widget", "Widget", {
  ...object("A widget on Home. The user places it; a sender cannot.", widgetFields, { required: ["id", "title", "layout"], unknown: UNKNOWN_FIELD }),
  "x-rule": "widget",
  examples: [
    { id: "subs", title: "Subscribers", size: "2x1", sizes: ["1x1", "2x1", "2x2"], refresh: 600, tint: "red", layout: {
      "1x1": [{ type: "stat", label: "Subs", value: "48.2K" }],
      "2x1": [{ type: "stat", label: "Subscribers", value: "48.2K", trend: "up" }],
      "2x2": [{ type: "stat", label: "Subscribers", value: "48.2K", trend: "up" }, { type: "chart", data: [47.1, 47.6, 48, 48.2] }],
    } },
  ],
  $defs: blockDefs,
});
