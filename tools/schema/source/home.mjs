// The files of Home: layouts, themes and profiles. The app takes the default for a value it does not know, so here that is
// a warning, and only what makes the app set the whole file aside is an error.
import { name, product } from "../names.mjs";
import { choice, EDITOR, flag, list, object, PLUGIN_ID, root, text } from "./parts.mjs";

const skipped = (message) => ({ deprecationMessage: message, "x-code": "ignored_field" });
const KEPT = { deprecationMessage: "Not a field this version knows: the app keeps it and does nothing with it.", "x-code": "hint" };
/** A field whose unknown values do no harm: `standard` is what the app takes instead. */
const lenient = ({ description, ...known }, standard, otherwise = `Not a value the app knows: it takes ${standard}.`) => ({
  description, ...(standard !== undefined && { default: standard }), anyOf: [known, skipped(otherwise)],
});
const within = (description, min, max, standard) => ({
  description: `${description} From ${min} to ${max}; ${standard} unless you say otherwise.`,
  default: standard,
  anyOf: [{ type: ["number", "null"], minimum: min, maximum: max }, { type: "number", ...skipped(`Outside ${min} to ${max}: the app takes the nearer end.`) }, skipped(`Not a number: the app takes ${standard}.`)],
});
const version = { description: "Version of the format. Always 1.", type: "number", maximum: 1, default: 1, errorMessage: "must be 1: a higher number is from a newer version of the app" };
const title = (description) => text(description, { required: true, minLength: 1 });

const SIZES = { small: "6 by 2 cells.", medium: "8 by 2 cells.", large: "10 by 3 cells." };

// Layout -----------------------------------------------------------------------------------------------------------------

/** The widgets in the app and the sizes each is drawn for, the usual one first. */
const WIDGETS = {
  "now-playing.classic": "Now Playing: 4x2, 3x2.", "now-playing.scrubber": "Now Playing with a scrubber: 4x2, 6x2.", "now-playing.artwork": "The artwork alone: 2x2.",
  "now-playing.mini": "Now Playing in one row: 4x1, 2x1.", sound: "Volume and output: 2x1, 4x1.", date: "Today's date: 2x2, 1x1.",
  "date-next-event": "The date and the next events: 4x2, 3x2.", agenda: "The day's events: 4x2, 6x2, 4x3.", "next-event": "The next event: 2x1, 2x2.", "mini-month": "This month: 2x2, 3x2.",
  weather: "Weather: 2x2, 1x1, 2x1, 3x2, 4x2.", clock: "Clock: 2x2, 1x1, 2x1, 3x2.", "world-clock": "Clocks of other places: 2x2, 4x1, 4x2.", timer: "Timer: 2x2, 2x1.", stopwatch: "Stopwatch: 2x1.",
  pomodoro: "Pomodoro: 2x2, 4x1.", "day-countdown": "Days until a date: 2x1, 1x1.", battery: "Battery: 2x1, 1x1.", "accessory-batteries": "Batteries of accessories: 2x1, 2x2, 4x1.",
  reminders: "Reminders: 2x2, 4x2.", notes: "Notes: 2x2, 4x2, 4x3.", clipboard: "What you copied: 2x2, 4x2.", shortcuts: "Shortcuts: 2x1, 1x1, 2x2.", downloads: "Downloads: 2x1, 2x2.", launcher: "Apps: 2x2, 1x1, 4x1.",
  "system-stats": "Processor, memory and more: 2x2, 1x1, 2x1, 4x1.", mirror: "The camera: 2x2, 3x2.", "tray-preview": "The tray: 2x1, 4x1.", "live-strip": "What is live: 2x1, 4x1, 6x1, 8x1, 10x1.", toggles: "Switches: 2x1, 1x1, 4x1.",
  photo: "A photo: 2x2, 1x1.", label: "Your own words: 2x1, 1x1, 1x2, 2x2, 3x1, 3x2, 4x1, 4x2, 6x1, 8x1, 10x1.", "pushed-value": "A value your scripts send: 2x1, 1x1, 2x2.",
};
const PLUGIN_WIDGET = `^${PLUGIN_ID}/[^/]+$`;

const cells = (description) => ({ description, anyOf: [{ type: "integer" }, { type: "number", ...skipped("Not a whole number of cells: the app rounds it.") }] });
const opens = (description, key, value) => object(description, { [key]: value }, { required: [key], unknown: skipped("Not part of a click: the app leaves it out.") });

const placement = object("One widget and where it stands.", {
  kind: {
    description: `Which widget: one of the app's, such as ${name}.clock, or a plugin's id, a slash and the id of its widget, such as example.game-players/players.`,
    anyOf: [
      { enum: Object.keys(WIDGETS).map((id) => `${name}.${id}`), enumDescriptions: Object.values(WIDGETS) },
      { type: "string", pattern: PLUGIN_WIDGET },
      { type: "string", minLength: 1, ...skipped("Not a widget the app has: an empty widget with its name is drawn.") },
    ],
  },
  x: cells("The column of its left edge. The first is 0."),
  y: cells("The row of its top edge. The first is 0."),
  w: cells("Its width in cells."),
  h: cells("Its height in cells."),
  config: lenient(object("The widget's own settings. Leave it out for the widget's defaults.", {}, { optional: true }), undefined, "Not an object: the widget takes its defaults."),
  options: lenient(object("Settings every widget has.", {
    title: lenient(text("A title of your own."), undefined, "Not text: the widget keeps its own title."),
    accent: lenient(text("A colour of its own, as #RRGGBB.", { pattern: "^#[0-9A-Fa-f]{6}$", message: "must be #RRGGBB" }), undefined, "Not #RRGGBB: the widget takes the theme's colour."),
    hide_when_empty: lenient(flag("true leaves its place empty while it has nothing to show."), false),
    tap: lenient({
      description: "What a click does instead of what the widget does by itself.",
      anyOf: [
        { enum: ["nothing", null], enumDescriptions: ["A click does nothing.", "Left out: what the widget does by itself."] },
        opens("Opens an app.", "open_app", text("The app's bundle id, such as com.apple.Music.", { required: true })),
        opens("Opens a link.", "open_url", {
          description: "The address. In a file you share, only https is kept.",
          anyOf: [{ type: "string", pattern: "^https://[^\\s/?#@]+(?:[/?#]|$)" }, { type: "string", deprecationMessage: "Works only in a layout of your own: the app takes it out of a file from somebody else.", "x-code": "hint" }],
        }),
        opens("Runs a Shortcut.", "run_shortcut", { description: "The Shortcut's name.", type: "string", deprecationMessage: "Works only in a layout of your own: the app takes it out of a file from somebody else.", "x-code": "hint" }),
      ],
    }, undefined, "Not a click the app knows: the widget does what it does by itself."),
  }, { optional: true, unknown: KEPT }), undefined, "Not an object: the widget takes the defaults."),
}, { required: ["kind", "x", "y", "w", "h"], unknown: KEPT });

const pages = (size) => object(`The pages at ${size}: ${SIZES[size]}`, {
  pages: list("The pages from left to right, at most 6 in a file you share.", object("One page.", {
    name: lenient(text("Shown when the pointer is on its symbol."), "Home"),
    symbol: lenient(text("A system symbol name, for the row of pages."), "house"),
    widgets: list("The widgets on it. One that covers another or does not fit is moved to the nearest free place, or to a new page.", placement, { required: true }),
  }, { required: ["widgets"], unknown: KEPT }), { required: true }),
}, { required: ["pages"], unknown: KEPT });

export const layout = root("layout", "Layout", object("The pages and widgets of Home, for one or more of its three sizes. The app makes the sizes that are missing.", {
  ...EDITOR,
  v: version,
  name: title("The name people see, and the file's name: leave out / and :."),
  designed_for: choice("The size it was drawn for. The app makes the others from it.", SIZES, { required: true }),
  requires: lenient(list("Ids of the plugins its widgets come from. The app writes them when you share a layout.", text("A plugin's id.", { required: true })), undefined, "Not a list of ids: the app skips it."),
  sizes: object("The widgets at each size you drew. At least one.", Object.fromEntries(Object.keys(SIZES).map((size) => [size, pages(size)])), {
    unknown: KEPT, "x-rule": "grid", allOf: [{ anyOf: Object.keys(SIZES).map((size) => ({ required: [size] })), errorMessage: "needs small, medium or large with its pages" }],
  }),
}, {
  required: ["v", "name", "designed_for", "sizes"], unknown: KEPT,
  examples: [{
    v: 1, name: "Classic", designed_for: "medium",
    sizes: {
      medium: { pages: [{ name: "Home", symbol: "house", widgets: [
        { kind: `${name}.now-playing.classic`, x: 0, y: 0, w: 4, h: 2, config: {} }, { kind: `${name}.date-next-event`, x: 4, y: 0, w: 4, h: 2, config: { events: 2 } },
      ] }] },
      small: { pages: [{ name: "Home", symbol: "house", widgets: [
        { kind: `${name}.now-playing.classic`, x: 0, y: 0, w: 3, h: 2, config: {} }, { kind: `${name}.date-next-event`, x: 3, y: 0, w: 3, h: 2, config: { events: 1 } },
      ] }] },
    },
  }],
}));

// Theme ------------------------------------------------------------------------------------------------------------------

/** The first value is the app's default. */
const style = (description, values) => lenient(choice(`${description} ${Object.keys(values)[0]} unless you say otherwise.`, values), Object.keys(values)[0]);

export const theme = root("theme", "Theme", object(`How ${product} looks. Every field but v and name may be left out.`, {
  ...EDITOR,
  v: version,
  name: title("The name people see, and the file's name: leave out / and :."),
  skin: style("What the island is made of.", { black: "Black, so that it is one with the notch.", glass: "Glass on a screen without a notch, from macOS 26. Black everywhere else." }),
  tint_strength: style("How far the colour of a card reaches.", { subtle: "The icon and the bars.", none: "Nowhere: everything is white.", strong: "Also the value and the glow." }),
  glow: style("The light the artwork throws while music plays.", { soft: "A soft glow.", off: "None.", vivid: "A bright glow." }),
  corner_style: style("The shape of corners.", { continuous: "Smooth, as the Mac draws them.", round: "Parts of a circle.", tight: "Small corners." }),
  corner_scale: within("How large corners are.", 0.7, 1.3, 1),
  pill_scale: within("How large the closed island is.", 0.9, 1.15, 1),
  wing_cap_left: within("The most points the closed island may grow to the left of the notch.", 0, 64, 64),
  wing_cap_right: within("The most points the closed island may grow to the right of the notch.", 0, 64, 64),
  grow_left_only: lenient(flag("true if the closed island grows only to the left, away from the icons of the menu bar."), false),
  dividers: style("The lines between widgets.", { hairline: "A thin line.", none: "None.", dotted: "Dots." }),
  widget_backdrop: style("What a widget stands on.", { none: "The island itself.", tile: "A soft background behind each widget.", outline: "A line round each widget." }),
  type_scale: style("The size of text.", { m: "Medium.", s: "Small.", l: "Large.", xl: "Very large." }),
  type_face: style("The typeface.", { sf_pro: "The Mac's own.", rounded: "Rounded.", mono: "Digits of equal width." }),
  number_weight: style("How bold large numbers are.", { thin: "Thin.", light: "Light.", regular: "Regular." }),
  accent: lenient({
    description: "The colour of what has none of its own: reference, system, artwork, or a colour as #RRGGBB. reference unless you say otherwise.",
    anyOf: [
      { enum: ["reference", "system", "artwork", null], enumDescriptions: ["Red, on the weekday.", "The accent colour in System Settings.", "Taken from the artwork while music plays.", "Left out: reference."] },
      { type: "string", pattern: "^#[0-9A-Fa-f]{6}$" },
    ],
  }, "reference"),
  event_chips: style("The colour of calendar events.", { calendar: "Each calendar's own.", accent: "The accent." }),
  icon_style: style("How symbols are drawn.", { hierarchical: "One colour in several strengths.", monochrome: "One colour.", multicolour: "Their own colours." }),
  shadow: style("The shadow under the open island.", { soft: "A soft shadow.", off: "None." }),
}, {
  required: ["v", "name"], unknown: KEPT,
  examples: [{
    v: 1, name: "Classic", skin: "black", tint_strength: "subtle", glow: "soft", corner_style: "continuous", corner_scale: 1, pill_scale: 1, wing_cap_left: 64, wing_cap_right: 64, grow_left_only: false,
    dividers: "hairline", widget_backdrop: "none", type_scale: "m", type_face: "sf_pro", number_weight: "thin", accent: "reference", event_chips: "calendar", icon_style: "hierarchical", shadow: "soft",
  }],
}));

// Profiles ---------------------------------------------------------------------------------------------------------------

const slot = (description) => ({
  description,
  default: "nothing",
  anyOf: [
    {
      enum: ["nothing", "clock", "date", "weather", "now_playing_bars", "battery", "next_event", "quiet_moon", "", null],
      enumDescriptions: ["Nothing.", "The time.", "The date.", "The weather.", "Bars that move while something plays.", "The battery.", "The time until the next event.", "A moon while the island is quiet.", "", "Left out: nothing."],
    },
    { type: "string", pattern: `^${name}\\.|${PLUGIN_WIDGET}` },
    skipped("Not a choice the app knows: nothing is shown."),
  ],
});
const DAYS = { mon: "Monday.", tue: "Tuesday.", wed: "Wednesday.", thu: "Thursday.", fri: "Friday.", sat: "Saturday.", sun: "Sunday." };
const time = (description) => text(description, { required: true, pattern: "^(?:[01]?[0-9]|2[0-3]):[0-5]?[0-9]$", message: "must be a time such as 09:00" });
const when = (kind, description, properties = {}) => object(description, { when: { description, const: kind }, ...properties }, { required: ["when", ...Object.keys(properties)], unknown: KEPT });
const rule = {
  description: "When the profile comes on. The app skips a rule it cannot read.",
  anyOf: [
    when("focus", "While a Focus is on whose filter names this profile."),
    when("time", "At these times, by the Mac's clock. A time from the evening to the morning goes past midnight.", {
      days: list("The days it starts on.", lenient(choice("A day.", DAYS, { required: true }), undefined, "Not a day: the app skips it."), { required: true, contains: { enum: Object.keys(DAYS) } }),
      from: time("When it starts, such as 09:00."),
      to: time("When it ends, such as 17:00."),
    }),
    when("app", "While this app is in front.", { bundle_id: text("The app's bundle id, such as com.apple.dt.Xcode.", { required: true }) }),
    when("display", "While this screen is connected.", {
      display: { description: "built_in, external, or the name of a screen.", anyOf: [{ enum: ["built_in", "external"], enumDescriptions: ["The Mac's own screen and no other.", "Any other screen."] }, { type: "string" }] },
    }),
    when("power", "While the Mac saves power.", { state: choice("Which of the two.", { battery: "On battery.", low_power: "In Low Power Mode." }, { required: true }) }),
    skipped("The app cannot read this rule, so the profile never comes on by it. when is focus, time (days, from, to), app (bundle_id), display (display) or power (state)."),
  ],
};

export const profiles = root("profiles", "Profiles", object("profiles.json: which layout and theme Home uses, and when. The first profile whose rule is true is used.", {
  ...EDITOR,
  v: version,
  profiles: list("The profiles, in the order they are tried. At least one.", object("One profile.", {
    name: title("The name people see. Two names that differ only in capitals count as one."),
    layout: lenient(text("The name of a layout."), "Classic"),
    theme: lenient(text("The name of a theme."), "Classic"),
    home_size: lenient(choice("The size of Home. medium unless you say otherwise.", SIZES), "medium"),
    idle_face: lenient(object("What the closed island shows while nothing is live.", {
      ...Object.fromEntries(["left", "right"].flatMap((side) => [
        [side, slot(`What stands ${side} of the notch: one of these, or the kind of a small widget, such as example.game-players/players. nothing unless you say otherwise.`)],
        [`${side}_before`, slot(`What stands ${side} of the notch while the widget chosen for it has nothing to show, or hides while you present. nothing unless you say otherwise.`)],
      ])),
      show: lenient(choice("When it shows.", { menu_bar: "Only while the pointer is in the menu bar." }), undefined, "Anything else: it always shows."),
    }, { optional: true, unknown: KEPT }), undefined, "Not an object: nothing is shown."),
    alert_policy: lenient(choice("What may open the island by itself. default unless you say otherwise.", {
      default: "What Settings says.", nothing: "Nothing.", approvals_only: "Only what waits for your answer.", everything: "Everything that wants to.",
    }), "default"),
    rules: lenient(list("When it comes on: when any one of these is true. Without rules you pick it by hand, and the first one without rules is used when no other is.", rule), undefined, "Not a list: the profile has no rules."),
  }, { required: ["name"], unknown: KEPT }), { required: true, min: 1, max: 200, "x-rule": "profiles" }),
}, {
  required: ["v", "profiles"], unknown: KEPT,
  examples: [{
    v: 1,
    profiles: [
      {
        name: "Work", layout: "Focus", theme: "Mono", home_size: "small", idle_face: { left: "weather", right: "clock" }, alert_policy: "approvals_only",
        rules: [{ when: "time", days: ["mon", "tue", "wed", "thu", "fri"], from: "09:00", to: "17:00" }, { when: "app", bundle_id: "com.apple.dt.Xcode" }],
      },
      { name: "Everyday", layout: "Classic", theme: "Classic", home_size: "medium", idle_face: { left: "nothing", right: "nothing" }, alert_policy: "default", rules: [] },
    ],
  }],
}));
