// One of everything, and the slips that the types must catch. check.mjs checks this file. It is not part of a plugin.
import type { ActivityInput, Block, Context, Manifest, Plugin, ScriptManifest, WebhookCheck, WidgetInput } from "./inkbead.d.ts";

export const blocks: Block[] = [
  { type: "header", icon: "cloud.sun", text: "Berlin", detail: "Until 18:00", key: "head", tint: "yellow", fallback: "Berlin" },
  { type: "row", items: [
    { type: "stat", label: "Now", value: "21 °C", trend: "up" },
    { type: "divider" },
    { type: "gauge", value: 0.4, text: "40%", label: "Rain", style: "arc" },
  ] },
  { type: "row", items: [
    { type: "image", src: "plugin:sun.png", size: "small", shape: "circle", alt: "Sunny" },
    { type: "badge", text: "Warm", icon: "sun.max", style: "filled" },
  ] },
  { type: "text", text: "A dry day.", style: "caption", lines: 1 },
  { type: "progress", value: 0.5, label: "Daylight" },
  { type: "chart", data: [17, 19, 21], kind: "bar", min: 0, max: 30 },
  { type: "steps", current: 1, total: 2, labels: ["Morning", "Evening"] },
  { type: "spacer", size: "s" },
  { type: "list", items: [{ icon: "drop", title: "Monday", value: "19 °C", tint: "#3366FF" }], max_rows: 3 },
  { type: "buttons", items: [{ id: "tomorrow", label: "Tomorrow", style: "primary" }] },
];

export const cards: ActivityInput[] = [
  { title: "Hello" },
  { id: "export", title: "Export", progress: 0.64, value: "64%", detail: "scene-12.mov", icon: "film", tint: "accent" },
  { id: "deploy", title: "Deploy", status: "Building", subtitle: "Fix the header", state: "running", url: "https://example.com/deploys/7", group: "ci" },
  { id: "viewers", title: "Viewers", value: "1.2K", history: [900, 1100, 1200], ttl: 240, sensitive: true, sound: "none" },
  { id: "order", title: "Order", steps: { current: 1, total: 3, labels: ["Paid", "Sent", "Here"] } },
  { id: "ask", title: "Release 1.4?", state: "needs_action", priority: "high", actions: [{ id: "no", label: "Wait" }, { id: "yes", label: "Release", style: "danger" }] },
  { id: "tea", title: "Tea", timer: { ends_at: "2026-01-31T09:04:00Z" } },
  { id: "run", title: "Run", timer: { started_at: "2026-01-31T09:00:00Z", paused: true } },
  { id: "final", title: "Final", score: { home: { name: "Lions", score: 2, icon: "🦁", tint: "orange" }, away: 1, clock: "72:10" } },
  { id: "weather", title: "Weather", template: "custom", layout: blocks, sound: "plugin:rain.wav", v: 1 },
  { id: "over", title: "Export", state: "failed", value: "No space", ttl: 60 },
];

export const tiles: WidgetInput[] = [
  { id: "now", title: "Weather", size: "2x2", sizes: ["1x1", "2x2"], refresh: 600, icon: "sun.max", tint: "yellow", url: "https://example.com/berlin", sensitive: false, layout: blocks },
  { id: "week", title: "This week", layout: { "2x1": [{ type: "stat", value: "19 °C" }], "4x2": [{ type: "chart", data: [19, 21] }] } },
];

const about = { version: "1.0.0", description: "One of everything.", author: "kate", licence: "MIT", homepage: "https://example.com/", category: "Home", icon: "cloud.sun", minHostVersion: "1.0.0" } as const;

export const manifest: Manifest = {
  ...about,
  id: "kate.weather",
  name: "Weather",
  type: "js",
  entry: "main.js",
  refresh: 600,
  minInterval: 60,
  pollClass: "cloud_push",
  network: { allowedHosts: ["api.example.com", "{settings.station}"], openHosts: ["example.com"], reasoning: "It asks your own weather station.", devAllowedHosts: ["localhost:8080"] },
  localNetwork: true,
  notifications: true,
  secrets: [{ key: "apiKey", label: "Key", help: "Under Account.", required: true }],
  oauth: { provider: "custom", authorizeUrl: "https://example.com/authorize", tokenUrl: "https://example.com/token", clientId: "abc", scopes: ["read"] },
  webhook: { verify: { scheme: "hmac", secret: "apiKey", header: "x-signature", algorithm: "sha1", encoding: "base64", prefix: "sha1=" } },
  widgets: [{ id: "now", name: "Now", description: "The weather now.", sizes: ["1x1", "2x2"] }, { id: "week", name: "This week", sizes: ["2x1", "4x2"] }],
  settings: [
    { key: "station", label: "Station", type: "host", placeholder: "station.local", required: true },
    { key: "city", label: "City", type: "text", default: "Berlin", pattern: "[A-Za-z ]+", help: "In English." },
    { key: "days", label: "Days", type: "number", min: 1, max: 7, step: 1, default: 3 },
    { key: "wait", label: "Wait", type: "duration", default: 60 },
    { key: "wind", label: "Wind from", type: "slider", min: 0, max: 12, default: 6 },
    { key: "rain", label: "Tell me about rain", type: "toggle", default: true },
    { key: "unit", label: "Unit", type: "select", options: ["C", { value: "F", label: "Fahrenheit" }], default: "C" },
    { key: "colour", label: "Colour", type: "colour", default: "yellow", visibleIf: "unit == 'C'" },
    { key: "map", label: "Map", type: "url" },
    { key: "others", label: "Other cities", type: "list", default: ["Paris"] },
    { type: "info", label: "Where the numbers come from", url: "https://example.com/about" },
  ],
};

export const script: ScriptManifest = { ...about, id: "kate.disk", name: "Disk", type: "script", run: "./disk.sh", interval: 60, streaming: false };

export const checks: WebhookCheck[] = [{ scheme: "stripe", secret: "signing", tolerance: 60 }, { scheme: "vercel", secret: "signing" }, { scheme: "none" }];

export const plugin: Plugin = {
  async refresh(ctx) {
    const { city, rain } = ctx.settings;
    const answer = await ctx.fetch(`https://api.example.com/${city}?key={{secrets.apiKey}}`, { method: "POST", headers: { accept: "application/json" }, body: "{}", timeout: 5 });
    if (!answer.ok || answer.notModified) return ctx.log.warn(answer.status, await answer.text(), answer.headers.get("date"));
    const seen: { rain: boolean } | undefined = await ctx.storage.get("seen");
    if (rain && !seen?.rain) ctx.notify({ title: "Rain soon", body: "Take a coat.", activity: "weather", sound: "chime", priority: "high" });
    await ctx.storage.set("seen", await answer.json());
    for (const key of await ctx.storage.keys()) if (key !== "seen") await ctx.storage.delete(key);
    for (const { id, state, created_at } of await ctx.activity.list()) if (state !== "running" && created_at) ctx.activity.end(id, { state: "done", value: 21 });
    this.show(ctx);
  },
  onAction(ctx, { action, activity, widget }) { console.log(action, activity ?? widget); },
  async onWebhook(ctx, { id, received_at, headers, query, body, json, verified }) {
    const signature = await ctx.secrets.hmac("apiKey", "sha256", body, "hex");
    ctx.log(id, received_at, headers["x-kind"], query.city, json?.city, verified, signature === (await ctx.secrets.get("apiKey")));
  },
  async onSettingsChanged(ctx, keys) {
    if (keys.includes("city") && (await ctx.oauth.status()).signedIn) await ctx.oauth.token();
  },
  show(ctx: Context) {
    const late = setTimeout(() => ctx.log.error("too slow"), 1000);
    for (const card of cards) ctx.activity.set(card);
    for (const tile of tiles) ctx.widget.set(tile);
    clearTimeout(late);
  },
};

export function slips(ctx: Context) {
  // @ts-expect-error A card needs a title.
  ctx.activity.set({ id: "a" });
  // @ts-expect-error A misspelt field.
  ctx.activity.set({ title: "A", progres: 0.5 });
  // @ts-expect-error `value` is text.
  ctx.activity.set({ title: "A", value: 12 });
  // @ts-expect-error There is no such state.
  ctx.activity.set({ title: "A", state: "finished" });
  // @ts-expect-error A timer counts up or down, not both.
  ctx.activity.set({ title: "A", timer: { ends_at: "2026-01-31T09:04:00Z", started_at: "2026-01-31T09:00:00Z" } });
  // @ts-expect-error A date is text.
  ctx.activity.set({ title: "A", timer: { ends_at: new Date(0) } });
  // @ts-expect-error A chart does not fit in a row.
  ctx.activity.set({ title: "A", layout: [{ type: "row", items: [{ type: "chart", data: [1] }, { type: "divider" }] }] });
  // @ts-expect-error There is no such block.
  ctx.activity.set({ title: "A", layout: [{ type: "table" }] });
  // @ts-expect-error A card ends as done or failed.
  ctx.activity.end("a", { state: "running" });
  // @ts-expect-error A tile needs a layout.
  ctx.widget.set({ id: "now", title: "Now" });
  // @ts-expect-error A size is width x height.
  ctx.widget.set({ id: "now", title: "Now", size: "small", layout: [] });
  // @ts-expect-error The body is text.
  ctx.fetch("https://api.example.com/", { method: "POST", body: { a: 1 } });
  // @ts-expect-error There is no URL.
  new URL("https://example.com/");
  // @ts-expect-error `fetch` belongs to `ctx`.
  fetch("https://example.com/");
}
// @ts-expect-error A slider needs both ends.
export const slider: Manifest = { ...about, id: "a.b", name: "A", settings: [{ key: "a", label: "A", type: "slider", min: 0 }] };
// @ts-expect-error A select needs its options.
export const select: Manifest = { ...about, id: "a.b", name: "A", settings: [{ key: "a", label: "A", type: "select" }] };
// @ts-expect-error A signature needs its secret.
export const unsigned: Manifest = { ...about, id: "a.b", name: "A", webhook: { verify: { scheme: "github" } } };
// @ts-expect-error `run` is for scripts.
export const mixed: Manifest = { ...about, id: "a.b", name: "A", run: "./a.sh" };
