// Types for JavaScript plugins. They are for plain JavaScript, so there is nothing to build:
//
//   // @ts-check
//   /** @type {import("./inkbead.d.ts").Plugin} */
//   export default {
//     async refresh(ctx) {
//       ctx.activity.set({ id: "hello", title: "Hello" });
//     },
//   };
//
// What you build before you pass it on needs its type as well: /** @type {import("./inkbead.d.ts").Block[]} */
//
// They help your editor and never run. The app checks every value again, and says in the plugin's log what it refused.
//
// MIT licence. Copyright (c) 2026 The Inkbead authors.

// The plugin ------------------------------------------------------------------------------------------------------------

/**
 * What `main.js` exports by default. Every callback is optional and may be `async`: the app waits for it, but for no
 * longer than 30 seconds, of which 50 ms may be spent computing. No variable lives on from one callback to the next.
 * Keep what you need in `ctx.storage`.
 *
 * An error that a callback throws after a service has answered 401 or 403 stops the plugin, and its message tells the
 * user what to do about the key. After any other failed request the app waits longer before it tries again.
 */
export interface Plugin {
  /** Runs every `refresh` seconds of the manifest, when the plugin is switched on, and after its settings have changed. */
  refresh?(this: any, ctx: Context): unknown;
  /** Somebody pressed a button on a card or a widget. */
  onAction?(this: any, ctx: Context, press: ActionEvent): unknown;
  /** A webhook came in and its signature is right. Needs `webhook` in the manifest. */
  onWebhook?(this: any, ctx: Context, request: WebhookRequest): unknown;
  /** The user saved new settings. `keys` names those that changed. `refresh` follows by itself. */
  onSettingsChanged?(this: any, ctx: Context, keys: string[]): unknown;
  /** Functions of your own. Inside a callback they are `this.name()`. */
  [name: string]: unknown;
}

/** All that a plugin can reach. It stops working when the callback is over. */
export interface Context {
  /**
   * Sends a request over https to a host that `network.allowedHosts` names. An answer such as 404 is no error: look at
   * `ok` or `status`. No answer at all is one.
   *
   * Write `{{secrets.NAME}}` in a header, or behind the `?` of the address, and the app puts the secret in as the request
   * leaves, so your code never holds it. The app also takes care of ETags, and of the pause that `Retry-After` asks for.
   *
   * At most 4 requests at a time, 256 KB sent, 1 MB received and 3 redirects.
   */
  fetch(url: string, options?: FetchOptions): Promise<FetchResponse>;
  /** The plugin's cards in the island. At most 20 at a time. */
  readonly activity: {
    /** Shows a card. The same `id` again replaces it, so always send the whole card. */
    set(activity: ActivityInput): void;
    /** Takes a card away. With a `state` it first shows that for 4 seconds, with `value` in the pill. */
    end(id: string, last?: { state?: "done" | "failed"; value?: string | number }): void;
    /** The plugin's own cards, with finished ones that are still on show. */
    list(): Promise<Activity[]>;
  };
  /** The plugin's widgets on Home. */
  readonly widget: {
    /** Fills a widget that `widgets` in the manifest declares. */
    set(widget: WidgetInput): void;
  };
  /** What the user entered, by the `key` of each setting, or its default. Read only. */
  readonly settings: any;
  /** Keeps JSON values on this Mac between callbacks. At most 1 MB in total. It outlives updates of the plugin. */
  readonly storage: {
    /** `undefined` if nothing is kept under that key. */
    get(key: string): Promise<any>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    keys(): Promise<string[]>;
  };
  /** The secrets that the manifest declares. They are kept in the Keychain and blacked out in the plugin's log. */
  readonly secrets: {
    /** The secret itself, or `null` if the user left it empty. Use `{{secrets.NAME}}` in `fetch` instead whenever you can. */
    get(name: string): Promise<string | null>;
    /** Signs `data` with a secret that your code does not see. */
    hmac(name: string, algorithm: "sha256", data: string, encoding: "hex" | "base64"): Promise<string>;
  };
  /** The sign-in that `oauth` in the manifest asks for. The app runs it and renews it. */
  readonly oauth: {
    /** A valid access token, for an `authorization` header. Throws `AuthRequired` while nobody is signed in. */
    token(): Promise<string>;
    /** `expiresAt` is when the token of this moment ends, as an ISO date. */
    status(): Promise<{ signedIn: boolean; scopes: string[]; expiresAt?: string }>;
  };
  /** Opens the island by itself, at most 6 times an hour. Needs `notifications` in the manifest. */
  notify(alert: Alert): void;
  /** Writes to the plugin's log. `console.log` does the same. */
  readonly log: {
    (...values: unknown[]): void;
    warn(...values: unknown[]): void;
    error(...values: unknown[]): void;
  };
}

/**
 * The `name` of the Error that a call throws. A call that returns nothing throws only `TooLarge`; its other errors go to the log.
 *
 * - `InvalidArgument`: a value has the wrong form, or is too long.
 * - `NotAllowed`: the manifest does not ask for this, or the user did not allow it.
 * - `HostNotAllowed`: the address is not on `allowedHosts`, or not https.
 * - `NetworkError`: there was no answer.
 * - `Timeout`: the answer took too long.
 * - `TooLarge`: too much was sent or received.
 * - `AuthRequired`: nobody is signed in.
 * - `QuotaExceeded`: the storage is full.
 * - `LimitExceeded`: too many calls, cards, widgets or alerts.
 * - `Unavailable`: the app cannot do this right now.
 */
export type ErrorName =
  | "InvalidArgument" | "NotAllowed" | "HostNotAllowed" | "NetworkError" | "Timeout" | "TooLarge" | "AuthRequired" | "QuotaExceeded"
  | "LimitExceeded" | "Unavailable";

export interface FetchOptions {
  /** `GET` unless you say otherwise. */
  method?: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** `user-agent`, `host`, `cookie` and a few others are set by the app and refused here. */
  headers?: Record<string, string>;
  /** Text only. For JSON use `JSON.stringify(value)` and the header `content-type: application/json`. */
  body?: string;
  /** Seconds to wait for the answer, at most 10. */
  timeout?: number;
}

export interface FetchResponse {
  readonly status: number;
  /** True for 200 to 299. */
  readonly ok: boolean;
  /** Nothing changed since the last request to this address. The body is the one from then. */
  readonly notModified: boolean;
  /** Names in any case. `null` if the answer has no such header. */
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
  /** Throws a `SyntaxError` if the body is not JSON. */
  json(): Promise<any>;
}

/** What `onAction` gets. */
export interface ActionEvent {
  /** The `id` of the card with the button. */
  activity?: string;
  /** The `id` of the widget with the button. */
  widget?: string;
  /** The `id` of the button. */
  action: string;
}

/** What `onWebhook` gets. The same delivery never comes twice. */
export interface WebhookRequest {
  id: string;
  /** When the app's cloud took it, as an ISO date. It may have waited up to 24 hours for this Mac. */
  received_at: string;
  /** Names in lower case. `authorization` and `cookie` are left out. */
  headers: Record<string, string>;
  query: Record<string, string>;
  /** The body as text. */
  body: string;
  /** The body read as JSON. Missing if it is not JSON. */
  json?: any;
  /** False only when the manifest says `scheme: "none"`. Then anybody who knows the address may have sent this. */
  verified: boolean;
}

/** What `ctx.notify` shows: the card named by `activity` if its title is the same, or else a small card of its own. */
export interface Alert {
  title: string;
  body?: string;
  /** The `id` of the card that this is about. */
  activity?: string;
  sound?: Sound;
  /** `high` also makes a sound, if the user allows sounds. `normal` unless you say otherwise. */
  priority?: "normal" | "high";
}

// The card --------------------------------------------------------------------------------------------------------------

/** What is going on, for `ctx.activity.set`. Only the title is needed: the app chooses a template that suits the rest. */
export interface ActivityInput {
  /** Names the card. 1 to 64 letters, digits, `.`, `_`, `:` or `-`. Made from the title unless you give one. */
  id?: string;
  /** Such as Export or Deploy. One line, at most 40 characters. */
  title: string;
  /** What is happening now. At most 200 characters, drawn on two lines. */
  subtitle?: string;
  /** Small print in a fixed width, such as a command. At most 500 characters on 6 lines. */
  detail?: string;
  /** The one thing in the closed island. At most 16 characters, of which about 7 fit. */
  value?: string;
  /** 0 to 1. */
  progress?: number;
  /** Chosen from the other fields unless you give one. */
  template?: Template;
  /**
   * The name of a system symbol, one emoji, `plugin:name.png` for a PNG or JPEG of at most 256 KB at the top of the plugin's folder, or the https address
   * of one of at most 1 MB on one of `allowedHosts`. `plugin:name-template.png` takes the card's colour.
   */
  icon?: string;
  tint?: Tint;
  /** `running` unless you say otherwise. `needs_action` is for what only the user can do, and opens the island by itself. */
  state?: State;
  /** One or two buttons. A press comes back as `onAction`. */
  actions?: Action[];
  /** How much it matters. `high` opens the island by itself, and needs `notifications` in the manifest. */
  priority?: "low" | "normal" | "high";
  /** Seconds until the card goes by itself, counted from its last update. 1 to 604800, and at most 300 for a finished card. */
  ttl?: number;
  /** Opened by a click on the card. An https address on one of `allowedHosts` or `openHosts`. */
  url?: string;
  /** A word at the top right, such as Building. At most 16 characters. */
  status?: string;
  /** Numbers for a small chart, oldest first. At most 120. */
  history?: number[];
  steps?: Steps;
  timer?: Timer;
  score?: { home: number | ScoreSide; away: number | ScoreSide; /** Such as 72:10. At most 10 characters. */ clock?: string };
  /** Your own card, for the template `custom`. At most 12 blocks, and 24 with those inside rows. */
  layout?: Block[];
  /** Cards with the same group stand together. At most 32 characters. */
  group?: string;
  sound?: Sound;
  /** For what not everybody should see: the closed island shows a dot in place of `value`, and the history keeps the title only. */
  sensitive?: boolean;
  /** The version of this format. 1. */
  v?: number;
}

/** A card as the app keeps it, from `ctx.activity.list`. */
export interface Activity extends ActivityInput {
  id: string;
  state: State;
  template: Template;
  /** ISO dates. */
  created_at: string;
  updated_at: string;
}

export type State = "running" | "needs_action" | "done" | "failed";

/**
 * - `progress`: a headline and a bar.
 * - `status`: an icon, a headline and one large word.
 * - `counter`: a number with a chart of its history.
 * - `steps`: dots joined by a line.
 * - `approval`: a question with one or two buttons.
 * - `timer`: a clock that runs by itself.
 * - `score`: two sides.
 * - `custom`: your own `layout`.
 */
export type Template = "progress" | "status" | "counter" | "steps" | "approval" | "timer" | "score" | "custom";

/** One of these names, or `#RRGGBB`. `accent` is the colour that the user chose for the app, and stands in for a name it does not know. */
export type Tint =
  | "red" | "orange" | "yellow" | "green" | "mint" | "teal" | "cyan" | "blue" | "indigo" | "purple" | "pink" | "brown" | "gray" | "grey" | "white"
  | "accent" | (string & {});

/** `default` is the sound that the user chose. `plugin:name.wav` is a file at the top of the plugin's folder: a wav, aiff, caf or m4a of at most 3 seconds. */
export type Sound = "none" | "default" | "chime" | "ping" | "pop" | "knock" | "success" | "failure" | `plugin:${string}`;

/** A button. */
export interface Action {
  /** Comes back in `onAction`. 1 to 32 of `a-z`, `0-9`, `_` and `-`. */
  id: string;
  /** At most 24 characters. */
  label: string;
  /** Without one the last button is `primary`. `danger` is red, for what cannot be undone. */
  style?: "default" | "primary" | "danger";
  /** Opened by the press, which still comes back as `onAction`. */
  url?: string;
}

export interface Steps {
  /** How many are done, 0 to `total`. */
  current: number;
  /** 2 to 8. */
  total: number;
  /** One name for each step, at most 16 characters each. */
  labels?: string[];
}

/** Counts down to `ends_at`, or up from `started_at`, without any update. Both are ISO dates. */
export type Timer =
  | { ends_at: string; started_at?: undefined; paused?: boolean }
  | { started_at: string; ends_at?: undefined; paused?: boolean };

export interface ScoreSide {
  /** At most 12 characters. */
  name?: string;
  /** A number, or a short text such as 6-4. */
  score: number | string;
  icon?: string;
  tint?: Tint;
}

// The blocks of a layout -------------------------------------------------------------------------------------------------

interface BlockBase {
  /** Any name of your own. A block that keeps its key moves smoothly when the layout changes. */
  key?: string;
  /** The colour of this block, in place of the card's. */
  tint?: Tint;
  /** Drawn as text by an app that is too old to know the block. */
  fallback?: string;
}

/** An icon with a headline and a quieter line. */
export interface HeaderBlock extends BlockBase {
  type: "header";
  icon?: string;
  /** At most 60 characters. */
  text: string;
  /** At most 80 characters. */
  detail?: string;
}

/** A paragraph. */
export interface TextBlock extends BlockBase {
  type: "text";
  /** At most 280 characters. */
  text: string;
  /** `body` unless you say otherwise. `caption` is small and quiet, `mono` has a fixed width. */
  style?: "body" | "caption" | "title" | "mono";
  /** The most lines to draw, 1 to 4. 2 unless you say otherwise. */
  lines?: number;
}

/** A number with a small label. */
export interface StatBlock extends BlockBase {
  type: "stat";
  /** At most 24 characters. */
  label?: string;
  /** The number as text, such as 48.2K. At most 12 characters. */
  value: string;
  /** A small arrow beside it. */
  trend?: "up" | "down" | "flat";
}

/** A bar. */
export interface ProgressBlock extends BlockBase {
  type: "progress";
  /** 0 to 1. Leave it out while nobody can say how far it is. */
  value?: number;
  label?: string;
}

/** A small chart. */
export interface ChartBlock extends BlockBase {
  type: "chart";
  /** Oldest first, at most 120. */
  data: number[];
  /** `line` unless you say otherwise. */
  kind?: "line" | "bar";
  /** The value at the bottom edge. The smallest one unless you say otherwise. */
  min?: number;
  /** The value at the top edge. The largest one unless you say otherwise. */
  max?: number;
}

/** Dots joined by a line. */
export interface StepsBlock extends BlockBase, Steps {
  type: "steps";
}

/** A picture. */
export interface ImageBlock extends BlockBase {
  type: "image";
  /** `plugin:name.png` for a file at the top of the plugin's folder, or an https address on one of `allowedHosts`. As in `icon` of a card. */
  src: string;
  /** 32, 56 or 96 points. `medium` unless you say otherwise. */
  size?: "small" | "medium" | "large";
  /** `rounded` unless you say otherwise. */
  shape?: "square" | "rounded" | "circle";
  /** What it shows, for VoiceOver. */
  alt?: string;
}

/** One or two buttons. The last block of a layout, and not together with the card's `actions`. */
export interface ButtonsBlock extends BlockBase {
  type: "buttons";
  items: Action[];
}

/** Empty space of 4, 8 or 16 points. */
export interface SpacerBlock extends BlockBase {
  type: "spacer";
  /** `m` unless you say otherwise. */
  size?: "s" | "m" | "l";
}

/** A thin line. It stands upright inside a row. */
export interface DividerBlock extends BlockBase {
  type: "divider";
}

/** A word or an icon in a small coloured shape. */
export interface BadgeBlock extends BlockBase {
  type: "badge";
  /** At most 16 characters. */
  text?: string;
  icon?: string;
  /** `soft` unless you say otherwise. */
  style?: "filled" | "soft";
}

/** A round meter. */
export interface GaugeBlock extends BlockBase {
  type: "gauge";
  /** 0 to 1. */
  value: number;
  /** In the middle. At most 6 characters. */
  text?: string;
  label?: string;
  /** `ring` unless you say otherwise. */
  style?: "ring" | "arc";
}

/** Lines with an icon, a title and a value. */
export interface ListBlock extends BlockBase {
  type: "list";
  /** At most 6. */
  items: ListItem[];
  /** The most lines to draw. */
  max_rows?: number;
}

export interface ListItem {
  icon?: string;
  /** At most 40 characters. */
  title: string;
  /** At the end of the line. At most 12 characters. */
  value?: string;
  tint?: Tint;
}

/** What fits in a row. */
export type RowItem = TextBlock | StatBlock | ProgressBlock | ImageBlock | SpacerBlock | DividerBlock | BadgeBlock | GaugeBlock | ListBlock;

/** Two or three blocks side by side, equally wide. */
export interface RowBlock extends BlockBase {
  type: "row";
  items: RowItem[];
}

export type Block = RowItem | HeaderBlock | ChartBlock | StepsBlock | ButtonsBlock | RowBlock;

// The widget --------------------------------------------------------------------------------------------------------------

/** Width and height in cells of Home, such as `2x1`. At most `10x3`. */
export type Size = `${number}x${number}`;

/**
 * What a widget on Home shows, for `ctx.widget.set`.
 *
 * `size`, `sizes` and `icon`: for a plugin's widget the manifest decides these; what the plugin sends is not used.
 */
export interface WidgetInput {
  /** The `id` of one of `widgets` in the manifest. */
  id: string;
  /** At most 40 characters. */
  title: string;
  /** The size it starts with. `2x2` unless you say otherwise. */
  size?: Size;
  /** The sizes that the user can choose from. At most 6. */
  sizes?: Size[];
  /** One layout for all sizes, or one for each. What does not fit is left out, the last block first. */
  layout: Block[] | { [size: Size]: Block[] };
  /** Seconds. For a pushed widget: it dims after three times this long without an update. How often a plugin runs is in its manifest. */
  refresh?: number;
  icon?: string;
  tint?: Tint;
  /** Opened by a click on the widget. An https address on one of `allowedHosts` or `openHosts`. */
  url?: string;
  /** For numbers that not everybody should see. Hidden while presenting. */
  sensitive?: boolean;
  /** The version of this format. 1. */
  v?: number;
}

// manifest.json -----------------------------------------------------------------------------------------------------------

/** What every `manifest.json` says. */
interface ManifestBase {
  /** `name.plugin` in lower case, such as `kate.weather`. For the plugin store it starts with your GitHub name. */
  id: string;
  /** At most 40 characters. */
  name: string;
  /** Three numbers, such as `1.0.0`. */
  version: string;
  /** One sentence, at most 200 characters. */
  description?: string;
  author?: string;
  /** Such as `MIT`. The plugin store takes open-source licences only. */
  licence?: string;
  /** An https address. */
  homepage?: string;
  category?: "Deliveries" | "Developer" | "Creators" | "Games" | "Sports" | "Finance" | "Business" | "Home" | "AI";
  /** The name of a system symbol such as `cloud.sun`, or a PNG or JPEG in the folder of at most 256 KB. */
  icon?: string;
  /** The oldest version of the app that this works with, such as `1.0.0`. */
  minHostVersion?: string;
  network?: Network;
  /** Asks to open the island by itself, for `ctx.notify` and for cards with priority `high`. */
  notifications?: boolean;
  /** At most 10. */
  secrets?: Secret[];
  /** The widgets. At most 10. */
  widgets?: WidgetDeclaration[];
  /** The form that the user fills in, from top to bottom. At most 40. */
  settings?: Setting[];
}

/** The `manifest.json` of a JavaScript plugin. */
export interface Manifest extends ManifestBase {
  type?: "js";
  /** `main.js` unless you say otherwise. */
  entry?: string;
  /** Seconds between two runs of `refresh`, at least 10. 60 unless you say otherwise, or none at all with a `webhook`. */
  refresh?: number;
  /** The shortest pause in seconds that the service can live with. The user cannot choose a shorter one. */
  minInterval?: number;
  /** Tells the user how news arrives. `cloud_polling` unless you say otherwise. `cloud_push` needs a `webhook`. */
  pollClass?: "cloud_polling" | "cloud_push" | "local_polling" | "local_push";
  /** Asks to reach devices in the user's own network. Needs `network.reasoning`. */
  localNetwork?: boolean;
  oauth?: OAuth;
  /** Takes webhooks, which come in as `onWebhook`. `verify` says how the sender signs them. */
  webhook?: { verify: WebhookCheck };
}

/** The `manifest.json` of a script plugin, which runs a program of your own. The plugin store takes none of these. */
export interface ScriptManifest extends ManifestBase {
  type: "script";
  /** The program, such as `./disk.sh`. Its first line is a `#!` line. */
  run: string;
  /** Seconds between two runs, at least 10. 60 unless you say otherwise. */
  interval?: number;
  /** The program keeps running and prints a line whenever something changes. */
  streaming?: boolean;
}

/** Hosts are exact names such as `api.example.com`: no `https://`, path or wildcard. */
export interface Network {
  /** Where `ctx.fetch` may go, and where pictures may come from. `{settings.KEY}` stands for a setting of type `host`. At most 20. */
  allowedHosts?: string[];
  /** Other sites that a click on a card or a widget may open. At most 20. */
  openHosts?: string[];
  /** Why the plugin needs this, for the user. At most 300 characters. Needed for the local network and for a host that the user types. */
  reasoning?: string;
  /** More hosts while you develop, such as `localhost:8080`. Empty it before you publish. */
  devAllowedHosts?: string[];
}

/** A key or token that the user pastes. It is kept in the Keychain. */
export interface Secret {
  /** A letter, then letters, digits or `_`. The name for `{{secrets.KEY}}` and `ctx.secrets`. */
  key: string;
  /** At most 60 characters. */
  label: string;
  /** Where to find it, and which rights it needs. At most 400 characters. */
  help?: string;
  /** The plugin does not run without it. */
  required?: boolean;
}

export interface WidgetDeclaration {
  /** Used again in `ctx.widget.set`. */
  id: string;
  /** At most 40 characters. */
  name: string;
  description?: string;
  /** At most 6. `2x2` unless you say otherwise. */
  sizes?: Size[];
}

/** A sign-in that the app runs. The user sees the `scopes` before. */
export type OAuth =
  | { provider: "google" | "roblox"; clientId?: string; scopes?: string[]; flow?: "pkce" }
  /** Twitch shows a code to type in, `device`, unless you say otherwise. Name the `clientId` of an app of your own. */
  | { provider: "twitch"; clientId?: string; scopes?: string[]; flow?: "pkce" | "device" }
  /** Any other service that offers PKCE. Both addresses are https. */
  | { provider: "custom"; authorizeUrl: string; tokenUrl: string; clientId?: string; scopes?: string[]; flow?: "pkce" };

/** How the app checks that a webhook is genuine before the plugin sees it. `secret` is the `key` of one of `secrets`. */
export type WebhookCheck =
  | {
      scheme: "stripe" | "shopify" | "vercel" | "github" | "standard";
      secret: string;
      /** For schemes that sign the time: how many seconds the sender's clock may be off. 300 unless you say otherwise. */
      tolerance?: number;
    }
  /** The header holds `prefix` and then the HMAC of the body. */
  | {
      scheme: "hmac";
      secret: string;
      header: string;
      /** `sha256` unless you say otherwise. */
      algorithm?: "sha256" | "sha1" | "sha512";
      /** `hex` unless you say otherwise. */
      encoding?: "hex" | "base64";
      prefix?: string;
    }
  /** For senders that sign nothing. Anybody who learns the address can send one. */
  | { scheme: "none" };

interface Field {
  /** A letter, then letters, digits or `_`. The name in `ctx.settings`. */
  key: string;
  /** At most 80 characters. */
  label: string;
  /** Drawn under the field. At most 400 characters. */
  help?: string;
  /** The plugin does not run without it. */
  required?: boolean;
  /** Shown only while this is true of the other settings, such as `mode == 'custom'`. */
  visibleIf?: string;
}
interface Typed {
  /** An example, drawn in the empty field. */
  placeholder?: string;
  /** A regular expression that the whole text has to match. */
  pattern?: string;
}
interface Ranged {
  min?: number;
  max?: number;
  step?: number;
}

/** One field of the form. */
export type Setting =
  | (Field & Typed & { type: "text"; default?: string })
  /** An https address. */
  | (Field & Typed & { type: "url"; default?: string })
  /** A host name, with a port if there is one. */
  | (Field & Typed & { type: "host"; default?: string })
  /** Up to 50 texts, one on each line. `pattern` goes for each of them. */
  | (Field & Typed & { type: "list"; default?: string[] })
  | (Field & Ranged & { type: "number"; default?: number; placeholder?: string })
  /** A number of seconds. */
  | (Field & Ranged & { type: "duration"; default?: number; placeholder?: string })
  | (Field & Ranged & { type: "slider"; min: number; max: number; default?: number })
  | (Field & { type: "toggle"; default?: boolean })
  | (Field & { type: "select"; options: (string | { value: string; label?: string })[]; default?: string })
  | (Field & { type: "colour"; default?: Tint })
  /** Words for the user, with a link if you like. It holds no value. */
  | { type: "info"; label: string; url?: string; help?: string; visibleIf?: string; key?: string };

// Beside the language itself -----------------------------------------------------------------------------------------------

// This is all there is: no `fetch` but the one of `ctx`, and no `URL`, `Intl`, `TextEncoder`, `crypto` or `require`.
// `import` works for .js files in the plugin's own folder. `eval` and `Function` are gone.
declare global {
  interface Console {
    log(...values: any[]): void;
    info(...values: any[]): void;
    debug(...values: any[]): void;
    warn(...values: any[]): void;
    error(...values: any[]): void;
  }
  /** Writes to the plugin's log, as `ctx.log` does. */
  var console: Console;
  /** Works only while the callback that set it is still waited for. */
  function setTimeout(callback: (...values: any[]) => void, ms?: number, ...values: any[]): number;
  function clearTimeout(id: number | undefined): void;
}
