// A small gallery with one good entry of each kind, for the tests to break in one place at a time.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { brand } from "../read.mjs";

// One grey pixel.
const picture = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==", "base64");
const changes = (text) => `# Changes\n\n## 1.0.0\n\n${text}\n`;

const STARS_OF_A = { url: "https://api.example.com/projects/a", query: {} };

export const example = () => ({
  "gallery/gallery.json": brand,
  "gallery/blocked.json": [{ id: "mallory.free-money", versions: "*", sha256: null, action: "disable", reason: "Sent settings to an undeclared service" }],
  "plugins/kate.weather/manifest.json": {
    id: "kate.weather", name: "Weather", version: "1.0.0", author: "Kate", licence: "MIT", category: "Home", description: "The temperature outside, and a card in a storm.",
    icon: "cloud.sun", refresh: 600, network: { allowedHosts: ["api.example.com"], openHosts: ["www.example.com"], reasoning: "Reads the weather of your city." },
    secrets: [{ key: "token", label: "Weather key", required: true, help: "Free on the service's site." }],
    settings: [{ key: "city", label: "City", type: "text", required: true, help: "Such as Lisbon." }], widgets: [{ id: "now", name: "Now", sizes: ["2x1", "1x1"] }],
  },
  "plugins/kate.weather/main.js": `// The service answers with { degrees, storm }. See https://docs.example.net/now
export default {
  async refresh(ctx) {
    const res = await ctx.fetch(\`https://api.example.com/now?city=\${encodeURIComponent(ctx.settings.city)}\`, { headers: { Authorization: "Bearer {{secrets.token}}" } });
    if (!res.ok) throw new Error(\`The service answered \${res.status}\`);
    const { degrees, storm } = await res.json();
    ctx.widget.set({ id: "now", title: ctx.settings.city, tint: "blue", layout: [{ type: "stat", label: "Outside", value: \`\${degrees}°\` }] });
    if (storm) ctx.activity.set({ id: "storm", template: "status", title: "Storm", value: \`\${degrees}°\`, state: "running", icon: "cloud.bolt", url: "https://www.example.com/storms" });
    else ctx.activity.end("storm", { state: "done", value: "Over" });
  },
};
`,
  "plugins/kate.weather/CHANGELOG.md": changes("- The temperature\n- A card in a storm"),
  "plugins/kate.weather/README.md": "# Weather\n\nShows the temperature outside.\n\n## What you need\n\nA free key from [the service](https://www.example.com/keys).\n",
  "plugins/kate.weather/fixtures/storm.json": {
    settings: { city: "Lisbon" }, secrets: { token: "t" },
    steps: [{ responses: [{ url: "https://api.example.com/now?city=Lisbon", body: { degrees: 12, storm: true } }] }, { after: 600, responses: [{ url: "https://api.example.com/now?city=Lisbon", body: { degrees: 14 } }] }],
  },
  "plugins/kate.weather/fixtures/storm.expected.json": { steps: [
    { outcome: "ok", activities: [{ id: "storm", template: "status", title: "Storm", value: "12°", state: "running", icon: "cloud.bolt", url: "https://www.example.com/storms" }], alerts: [], ended: [],
      widgets: [{ id: "now", title: "Lisbon", tint: "blue", layout: [{ type: "stat", label: "Outside", value: "12°" }] }] },
    { outcome: "ok", activities: [], alerts: [], ended: [{ id: "storm", state: "done", value: "Over" }],
      widgets: [{ id: "now", title: "Lisbon", tint: "blue", layout: [{ type: "stat", label: "Outside", value: "14°" }] }] },
  ] },
  "plugins/kate.weather/fixtures/down.json": { settings: { city: "Lisbon" }, secrets: { token: "t" }, steps: [{ responses: [{ url: "https://api.example.com/now?city=Lisbon", status: 503 }] }] },
  "plugins/kate.weather/fixtures/down.expected.json": { steps: [{ outcome: "threw: The service answered 503", activities: [], alerts: [], ended: [], widgets: [] }] },

  "recipes/kate.stars/kate.stars.recipe.json": {
    inkbead: "recipe", v: 1, id: "kate.stars", name: "Stars", version: "1.2.0", author: "Kate", licence: "MIT", category: "Developer", description: "The stars of one project.", icon: "star.fill",
    settings: [{ key: "project", label: "Project", type: "text", required: true }, { key: "goal", label: "Alert at", type: "number" }],
    source: { type: "poll", url: "https://API.example.com/projects/{{settings.project}}", interval: 300 }, extract: { stars: { path: "$.stars", as: "number" } },
    widget: { id: "stars", title: "{{settings.project}}", tint: "yellow", sizes: ["1x1", "2x1"], layout: [{ type: "stat", label: "Stars", value: "{{stars | compact}}" }] },
    rules: [{ when: "settings.goal and stars >= settings.goal", alert: { title: "{{stars}} stars" } }],
  },
  "recipes/kate.stars/CHANGELOG.md": "# Changes\n\n## [1.2.0] - 2026-12-20\n\nAlerts at a number\nyou choose.\n\n## 1.1.0\n\nFirst release.\n",
  "recipes/kate.stars/README.md": "Counts stars.\n",
  "recipes/kate.stars/fixtures/goal.json": { settings: { project: "a", goal: 10 }, steps: [{ body: { stars: 10 } }, { after: 300, status: 500 }], now: "2026-12-22T14:02:00Z" },
  "recipes/kate.stars/fixtures/goal.expected.json": { steps: [
    { output: { activities: [], alerts: [{ title: "10 stars" }], ended: [], pushes: [], widget: { id: "stars", title: "a", tint: "yellow", sizes: ["1x1", "2x1"], layout: [{ type: "stat", label: "Stars", value: "10" }] } }, request: STARS_OF_A },
    { problem: "The service answered 500.", request: STARS_OF_A },
  ] },

  "gallery/layouts/kate.desk/entry.json": { id: "kate.desk", name: "Desk", author: "Kate", version: "1.0.0", licence: "MIT", description: "Weather beside the music.", requires: ["kate.weather"] },
  [`gallery/layouts/kate.desk/desk${brand.layoutFile}`]: {
    v: 1, name: "Desk", designed_for: "medium",
    sizes: { medium: { pages: [{ name: "Home", symbol: "house", widgets: [
      { kind: "inkbead.now-playing.classic", x: 0, y: 0, w: 4, h: 2, config: {} }, { kind: "kate.weather/now", x: 4, y: 0, w: 2, h: 1, config: {} },
    ] }] } },
  },
  "gallery/layouts/kate.desk/CHANGELOG.md": changes("First release."),
  "gallery/layouts/kate.desk/preview.png": picture,

  "gallery/themes/kate.night/entry.json": { id: "kate.night", name: "Night", author: "Kate", version: "1.0.0", licence: "MIT", description: "No glow and no lines." },
  [`gallery/themes/kate.night/night${brand.themeFile}`]: { v: 1, name: "Night", glow: "off", dividers: "none" },
  "gallery/themes/kate.night/CHANGELOG.md": changes("First release."),
  "gallery/themes/kate.night/preview.png": picture,
});

/** A new folder that goes away with the test file. */
export function temporary() {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "gallery-test-")));
  after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** Writes a gallery out: text and bytes as they are, anything else as JSON. */
export function write(files = example(), root = temporary()) {
  for (const [path, data] of Object.entries(files)) {
    if (data === undefined) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2));
  }
  return root;
}
