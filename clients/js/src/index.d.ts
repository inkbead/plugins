export type Transport = "socket" | "http" | "cloud";
export type State = "running" | "needs_action" | "done" | "failed";
export type Template = "progress" | "status" | "counter" | "steps" | "approval" | "timer" | "score" | "custom";

export interface Action {
  /** `a-z 0-9 _ -`, at most 32 characters. */
  id: string;
  label: string;
  style?: "default" | "primary" | "danger";
  /** Opened by the press, which is still reported. */
  url?: string;
}

export interface ScoreSide {
  name?: string;
  score: number | string;
  icon?: string;
  tint?: string;
}

export interface Block {
  type:
    | "header" | "text" | "stat" | "row" | "progress" | "chart" | "steps" | "image" | "buttons" | "spacer" | "divider" | "badge" | "gauge" | "list"
    | (string & {});
  /** Keeps a block's identity between updates, for animation. */
  key?: string;
  tint?: string;
  /** Shown as text by an app that does not know the block. */
  fallback?: string;
  [property: string]: unknown;
}

/** Everything but the title is optional. The app picks the template from the fields sent. */
export interface ActivityInput {
  /** Default: the title, as in `"Nightly build"` → `nightly-build`. */
  id?: string;
  title: string;
  subtitle?: string;
  detail?: string;
  value?: string;
  /** 0 to 1. */
  progress?: number;
  template?: Template;
  icon?: string;
  /** A colour name such as `"mint"`, or `#RRGGBB`. */
  tint?: string;
  state?: State;
  /** At most two. A sender needs a way to hear the press: `ask`, or `events` opened before the push. */
  actions?: Action[];
  priority?: "low" | "normal" | "high";
  /** Seconds until it ends by itself, from its last write. */
  ttl?: number;
  url?: string;
  status?: string;
  history?: number[];
  steps?: { current: number; total: number; labels?: string[] };
  timer?: { ends_at: string; paused?: boolean } | { started_at: string; paused?: boolean };
  score?: { home: ScoreSide | number; away: ScoreSide | number; clock?: string };
  layout?: Block[];
  sound?: string;
  /** Hidden on the lock screen and while presenting. */
  sensitive?: boolean;
  group?: string;
  /** Cloud only: `"all"`, or one Mac's name or id. */
  device?: string;
  v?: number;
}

/** A merge patch: `null` puts a field back to its default. */
export type ActivityPatch = { [K in keyof ActivityInput]?: ActivityInput[K] | null };

export interface Activity extends ActivityInput {
  id: string;
  state: State;
  template: Template;
  source: { id: string; kind: string; name: string };
  created_at: string;
  updated_at: string;
}

export interface Warning {
  code: string;
  field?: string;
  message?: string;
}

/** A push or an update as the app stored it. While every Mac is away, the cloud knows only what was sent. */
export interface Written extends Activity {
  warnings: Warning[];
  /** The user dismissed this id: writes are kept but not shown until it is ended. */
  suppressed?: boolean;
  /** Cloud only: what happened on each Mac. */
  results?: { device: string; status: "delivered" | "queued" | "dropped" | "failed"; error?: { code: string; message?: string } }[];
}

export interface ActionEvent {
  type: "action";
  activity: string;
  /** The pressed button's id. */
  action: string;
  event_id: string;
  at: string;
  /** Cloud only. */
  device?: string;
}

/** A button of a widget was pressed, not of a card. */
export interface WidgetActionEvent extends Omit<ActionEvent, "activity"> {
  widget: string;
  activity?: undefined;
}

/** The card ended without a press: by the user, by its `ttl`, or by its sender. */
export interface EndEvent {
  type: "dismiss" | "expired" | "ended";
  activity: string;
  event_id: string;
  at: string;
  device?: string;
}

/** The connection was lost for too long and events may be missing: `list()` again. */
export interface ResetEvent {
  type: "reset";
}

export type InkbeadEvent = ActionEvent | WidgetActionEvent | EndEvent | ResetEvent;

export interface WidgetInput {
  title: string;
  /** Grid cells, `"2x2"` by default. */
  size?: string;
  sizes?: string[];
  /** One layout, or one for each size. */
  layout: Block[] | Record<string, Block[]>;
  refresh?: number;
  icon?: string;
  tint?: string;
  url?: string;
  sensitive?: boolean;
  v?: number;
}

export interface InkbeadOptions {
  /** Default: from the key. With no key, the app's socket if there is one, else its local HTTP. */
  transport?: Transport;
  baseUrl?: string;
  /** Do nothing, instead of throwing, while the app is not running. For build scripts. */
  optional?: boolean;
}

export class Inkbead {
  /** `ink_live_…` or `ink_test_…`: the cloud. `ink_local_…`: local HTTP. Nothing: this Mac, never the cloud. */
  constructor(key?: string | null, options?: InkbeadOptions);
  /** Creates an activity, or replaces the one with its id. */
  push(activity: ActivityInput): Promise<Written>;
  /** Changes some fields of a live activity. */
  update(id: string, patch: ActivityPatch): Promise<Written>;
  /** `"none"` takes it away with no tick or cross. One that is already gone is fine. */
  end(id: string, state?: "done" | "failed" | "none" | { state?: "done" | "failed" | "none" }): Promise<void>;
  /** Null only with `optional`. */
  get(id: string): Promise<Activity | null>;
  /** This sender's live activities. */
  list(): Promise<Activity[]>;
  /** Asks in the notch. The pressed action's id; null when nobody pressed one in time (two minutes by default) or the question was dismissed. */
  ask(question: { title: string; question: string; detail?: string; actions?: Action[]; timeoutMs?: number }): Promise<string | null>;
  /** Waits for a press on a live activity; null when it ends without one. */
  waitFor(id: string, options?: { timeoutMs?: number }): Promise<ActionEvent | null>;
  /** Open from this call on, and opened again when it is lost. `break` closes it. */
  events(filter?: { activity?: string; types?: InkbeadEvent["type"][] }): AsyncIterableIterator<InkbeadEvent>;
  /** Shows `work` as an activity: running, then done or failed. */
  run<T>(title: string, work: (card: { id: string; update(patch: ActivityPatch): Promise<void> }) => T | Promise<T>): Promise<T>;
  /** Widgets on Home, on this Mac only. */
  widget: {
    set(id: string, widget: WidgetInput): Promise<WidgetInput & { id: string }>;
    remove(id: string): Promise<void>;
  };
}

export class InkbeadError extends Error {
  /** The HTTP status; undefined when there was no answer. */
  status?: number;
  /** `invalid_field`, `not_found`, `rate_limited`, `too_many_live`, `licence_required` and so on. */
  code: string;
  /** The field that is wrong, such as `actions[0].label`. */
  field?: string;
  /** Seconds. */
  retryAfter?: number;
  /** The whole error object of the answer, with `errors[]` when several fields are wrong. */
  details?: { code: string; message: string; field?: string; limit?: number; reason?: string; errors?: { code: string; field?: string; message: string }[] };
}

/** The app is not running, or the cloud cannot be reached. */
export class InkbeadUnavailableError extends InkbeadError {}

/**
 * Checks a callback of the cloud and returns its event; throws an `InkbeadError` with the code `bad_signature` otherwise.
 * `body` is the request's raw text or bytes, before `JSON.parse`.
 */
export function verifyCallback(
  headers: Headers | Record<string, string | string[] | undefined>,
  body: string | ArrayBuffer | ArrayBufferView,
  secret: string,
): Promise<ActionEvent | EndEvent>;
