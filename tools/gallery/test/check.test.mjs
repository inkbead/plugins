import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, playRecipe, rules } from "../check.mjs";
import { Problem, brand, folders, isNewer, isPicture, kit, measured, readEntry } from "../read.mjs";
import { scan } from "../scan.mjs";
import { example, temporary, write } from "./example.mjs";

const WEATHER = "plugins/kate.weather", STARS = "recipes/kate.stars", DESK = "gallery/layouts/kate.desk", NIGHT = "gallery/themes/kate.night";
const manifest = `${WEATHER}/manifest.json`, script = `${WEATHER}/main.js`, recipe = `${STARS}/kate.stars.recipe.json`, storm = `${WEATHER}/fixtures/storm.expected.json`;

/** What the checker says of one folder after `change` was made to the good example. */
function findings(change = () => {}, folder = WEATHER, context = {}) {
  const files = example();
  change(files);
  const root = write(files), entries = [];
  let problem;
  for (const at of folders(root)) {
    try { entries.push(readEntry(at, root)); } catch (error) {
      if (!(error instanceof Problem)) throw error;
      if (at.endsWith(folder)) problem = { rule: error.rule, level: "error", message: error.message };
    }
  }
  return problem ? [problem] : check(entries.find((entry) => entry.source === folder), { entries, ...context });
}
const ding = Buffer.from("RIFF\x24\0\0\0WAVEfmt ", "latin1");
const before = () => readEntry(join(write(), WEATHER));
const replace = (path, from, to) => (files) => { assert.ok(files[path].includes(from), from); files[path] = files[path].replace(from, to); };
const add = (path, text) => (files) => { files[path] += text; };
const set = (path, values) => (files) => Object.assign(files[path], values);
const tiles = (files) => files[`${DESK}/desk${brand.layoutFile}`].sizes.medium.pages[0].widgets;
const network = (values) => (files) => Object.assign(files[manifest].network, values);

test("a picture of a plugin's own at the top of its folder is fine", () => {
  const said = findings((files) => { files[`${WEATHER}/cat.png`] = files[`${DESK}/preview.png`]; files[manifest].icon = "cat.png"; add(script, 'const card = { icon: "plugin:cat.png", more: { src: `plugin:${name}.png` } };')(files); });
  assert.deepEqual(said.filter(({ message }) => /cat\.png|plugin:/.test(message)), []);
});

test("the size of a JPEG is that of the picture, not of the small one in it", () => {
  const jpeg = (width, height) => Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 8, 0xff, 0xd8, 0xff, 0xd9, 0, 0, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 1, 2, 3, 0xff, 0xd9]);
  assert.deepEqual(measured(jpeg(300, 200)), { pixels: 60_000, isWhole: true, isHeavy: false });
  assert.equal(measured(jpeg(300, 200).subarray(0, -2)).isWhole, false);
  assert.equal(isPicture("a.jpg", jpeg(30_000, 30_000)), false);
});

// 218 KB of the first kept a browser busy for 18 seconds, 11 KB of the second took 157 MB of the app's memory.
test("a small picture that is much work to unpack is refused", () => {
  const passes = (count) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc2, 0, 11, 8, 0, 9, 0, 9, 1, 1, 0x11, 0]), ...Array(count).fill(Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 1, 63, 0x10, 0x7f])), Buffer.from([0xff, 0xd9])]);
  assert.deepEqual([12, 200].map((count) => isPicture("a.jpg", passes(count))), [true, false]);
  const png = (width, height, bits, colour, laced) => { const data = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==", "base64"); data.writeUInt32BE(width, 16); data.writeUInt32BE(height, 20); data.set([bits, colour, 0, 0, laced], 24); return data; };
  for (const [good, ...of] of [[false, 8000, 5000, 16, 6, 1], [false, 8000, 5000, 1, 3, 0], [true, 8000, 5000, 16, 6, 0], [true, 5120, 2880, 8, 3, 1]]) assert.equal(isPicture("a.png", png(...of)), good, String(of));
});

test("the good examples pass without a word of warning", () => {
  for (const folder of [WEATHER, STARS, DESK, NIGHT]) assert.deepEqual(findings(undefined, folder).filter(({ level }) => level !== "note"), [], folder);
});

// For every rule: what is wrong, how the example is broken, and what the checker must say about it.
const bad = {
  folder: [
    ["nothing in it", (files) => { delete files[manifest]; }, /exactly one of manifest.json/],
    ["two of them", (files) => { files[`${WEATHER}/x.recipe.json`] = files[recipe]; }, /has manifest.json and x.recipe.json/],
    ["a file where a folder should be", (files) => { for (const path of Object.keys(files)) if (path.startsWith(`${WEATHER}/`)) delete files[path]; files[WEATHER] = "{}"; }, /kate.weather is a file. Every plugin/],
    ["a layout without its entry.json", (files) => { delete files[`${DESK}/entry.json`]; }, /needs an entry.json/, DESK],
  ],
  schema: [
    ["not JSON", (files) => { files[manifest] = "{ id: kate }"; }, /manifest.json is not valid JSON/],
    ["not an object", (files) => { files[manifest] = "[]"; }, /must hold one JSON object/],
    ["an id with a space", set(manifest, { id: "Kate Weather" }), /^id: must look like/],
    ["a field written twice, of which a reviewer sees one and the app another", (files) => { files[manifest] = JSON.stringify(files[manifest]).replace("{", '{"id":"mallory.weather",'); }, /^id: is written twice/],
    ["a field that nobody knows", set(manifest, { colour: "blue" }), /^colour: /, WEATHER, {}, "warning"],
    ["a script plugin", set(manifest, { type: "script", run: "./a.sh" }), /^type: script plugins are not allowed in the plugin store/],
    ["a host of the author's own", network({ devAllowedHosts: ["localhost:3000"] }), /^network.devAllowedHosts: must be empty/],
    ["a typed host that nobody can type", network({ allowedHosts: ["api.example.com", "{settings.city}"] }), /^network.allowedHosts\[1\]: needs a setting city of type host/],
    ["a setting twice", (files) => { files[manifest].settings.push({ key: "city", label: "City", type: "text" }); }, /^settings\[1\].key: is used twice/],
    ["a signature by nothing", set(manifest, { webhook: { verify: { scheme: "stripe", secret: "signing" } } }), /signing is not a declared secret/],
    ["a webhook that nobody signs", set(manifest, { webhook: { verify: { scheme: "none" } } }), /^webhook.verify.scheme: /, WEATHER, {}, "warning"],
    ["a recipe that shows what it never read", (files) => { files[recipe].widget.title = "{{forks}}"; }, /^widget.title: forks is not a name in extract/, STARS],
    ["a card that runs something", (files) => { files[storm].steps[0].activities[0].url = "javascript:alert(1)"; }, /^A card that comes out is wrong: url: /],
    ["a tile that is none", (files) => { files[storm].steps[0].widgets[0].layout = "12"; }, /^A widget that comes out is wrong: layout: /],
    ["a layout without a list of pages", (files) => { files[`${DESK}/desk${brand.layoutFile}`].sizes = { medium: { pages: "Home" } }; }, /^sizes.medium.pages: /, DESK],
    ["a theme with a glow that the app does not know", set(`${NIGHT}/night${brand.themeFile}`, { glow: 5 }), /^glow: /, NIGHT, {}, "warning"],
  ],
  id: [
    ["an id with a space", set(`${NIGHT}/entry.json`, { id: "Kate Night" }), /must look like/, NIGHT],
    ["another folder", set(manifest, { id: "kate.rain" }), /folder must be called kate.rain/],
    ["another author", set(manifest, { author: "Mallory" }), /author is "Mallory"/],
    ["an author with more to the name in letters that an id cannot have", set(manifest, { author: "Kate 𝗜𝗻𝗸𝗯𝗲𝗮𝗱 ✓" }), /Both must be the same name/],
    ["an id that the app gives to people's own recipes", (files) => { files["recipes/my.a/a.recipe.json"] = { ...files[recipe], id: "my.a", author: "my" }; }, /belong to the recipes that people make for themselves/, "recipes/my.a"],
    ["a name that looks like another", (files) => { files["recipes/1nkbead.a/a.recipe.json"] = { ...files[recipe], id: "1nkbead.a", author: "1nkbead" }; }, new RegExp(`1nkbead is easily taken for ${brand.namespace}`), "recipes/1nkbead.a", {}, "warning"],
    ["an id twice", (files) => { files["recipes/kate.weather/a.recipe.json"] = { ...files[recipe], id: "kate.weather" }; }, /Another folder already uses/],
    ["somebody else's name", undefined, /Start the id with your own GitHub name.*mallory\.weather/, WEATHER, { by: "Mallory" }],
    ["the project's name", (files) => {
      for (const path of Object.keys(files).filter((path) => path.startsWith(WEATHER))) { files[path.replace("kate.weather", `${brand.namespace}.rain`)] = files[path]; }
      files[`plugins/${brand.namespace}.rain/manifest.json`] = { ...files[manifest], id: `${brand.namespace}.rain`, author: brand.name };
    }, /kept for the project's own plugins. Use mallory\.rain/, `plugins/${brand.namespace}.rain`, { by: "mallory" }],
    ["a change by somebody else", undefined, /comes from mallory/, WEATHER, { by: "mallory", get before() { return before(); } }, "warning"],
  ],
  version: [
    ["two numbers", set(`${NIGHT}/entry.json`, { version: "1.0" }), /must be three numbers/, NIGHT],
    ["a 0 in front, which the app drops", set(manifest, { version: "01.0.0" }), /no 0 in front/],
    ["a change under the same version", add(script, "\n// more\n"), /Files changed, but the version went from 1.0.0 to 1.0.0/, WEATHER, { get before() { return before(); } }],
    ["a step back", (files) => { files[manifest].version = "0.9.0"; files[`${WEATHER}/CHANGELOG.md`] += "\n## 0.9.0\n\nOlder.\n"; }, /from 1.0.0 to 0.9.0/, WEATHER, { get before() { return before(); } }],
  ],
  changelog: [
    ["no file", (files) => { delete files[`${WEATHER}/CHANGELOG.md`]; }, /says nothing about 1.0.0/],
    ["a heading with nothing under it", (files) => { files[`${WEATHER}/CHANGELOG.md`] = "## 1.0.0\n\n## 0.9.0\n\nOld.\n"; }, /says nothing about 1.0.0/],
    ["an essay", add(`${WEATHER}/CHANGELOG.md`, "word ".repeat(60)), /shows at most 280/],
  ],
  files: [
    ["a program", (files) => { files[`${WEATHER}/tool.wasm`] = Buffer.from([0, 0x61, 0x73, 0x6d]); }, /tool.wasm is neither text nor/],
    ["a program called a picture", (files) => { files[`${WEATHER}/icon.png`] = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0]); }, /icon.png is neither/],
    ["a program called a sound", (files) => { files[`${WEATHER}/ding.wav`] = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0]); }, /ding.wav is neither/],
    ["a sound where the app does not look", (files) => { files[`${WEATHER}/sounds/ding.wav`] = ding; }, /sounds\/ding.wav is neither/],
    ["a sound", (files) => { files[`${WEATHER}/ding.wav`] = ding; }, /sounds of its own.*: ding.wav \(1 KB\)/, WEATHER, {}, "note"],
    ["a picture larger than any screen", (files) => { const huge = Buffer.from(files[`${DESK}/preview.png`]); huge.writeUInt32BE(30_000, 16); huge.writeUInt32BE(30_000, 20); files[`${WEATHER}/huge.png`] = huge; }, /huge.png is neither/],
    ["a picture that is not there", add(script, 'const card = { icon: "plugin:cat.png" };'), /main.js shows plugin:cat.png, which is no whole PNG/, WEATHER, {}, "warning"],
    ["a picture where the app does not look", (files) => { files[`${WEATHER}/img/cat.png`] = files[`${DESK}/preview.png`]; add(script, 'const block = { src: "plugin:img/cat.png" };')(files); }, /shows plugin:img\/cat.png/, WEATHER, {}, "warning"],
    ["a picture that is cut off", (files) => { files[`${WEATHER}/cat.png`] = files[`${DESK}/preview.png`].subarray(0, -9); add(script, "const card = { icon: 'plugin:cat.png' };")(files); }, /shows plugin:cat.png/, WEATHER, {}, "warning"],
    ["a sound whose head does not say how long it is", (files) => { files[`${WEATHER}/ding.wav`] = ding; }, /ding.wav does not say how long it is. It may last 3 seconds at most/, WEATHER, {}, "warning"],
    ["a sound that is not there", add(script, 'const card = { sound: "plugin:dong.wav" };'), /main.js plays plugin:dong.wav, which is no sound/, WEATHER, {}, "warning"],
    ["more than 1 MB", (files) => { files[`${WEATHER}/words.txt`] = "a\n".repeat(600_000); }, /more than 1 MB/],
    ["1 MB once it is packed", (files) => {
      files[`${WEATHER}/words.txt`] = "a\n".repeat(520_000);
      for (let i = 0; i < 100; i++) files[`${WEATHER}/words/${i}-${"long".repeat(9)}.txt`] = "a";
    }, /bundle is larger than 1 MB/],
    ["more than 200 files", (files) => { for (let i = 0; i < 200; i++) files[`${WEATHER}/words/${i}.txt`] = "a"; }, /more than 200 files/],
    ["a name with a backslash", (files) => { files[`${WEATHER}/a\\b.txt`] = "a"; }, /needs plain letters/],
    ["files that the app skips", (files) => { for (const path of [".env", "lib/.old.js", "node_modules/a/index.js", ".DS_Store", "lib/.DS_Store"]) files[`${WEATHER}/${path}`] = "a"; }, /repository: \.env, lib\/\.old\.js, node_modules\.$/, WEATHER, {}, "warning"],
  ],
  readable: [
    ["a minified file", add(script, `const a = ${"1 + ".repeat(150)}1;`), /Line 12 of main.js has 612 characters/],
    ["a bundler's output", add(script, "//# sourceMappingURL=main.js.map\n"), /output of a build tool/],
    ["text behind codes", add(script, `const a = "${"\\x68".repeat(21)}";`), /hides text behind codes/],
    ["text behind longer codes", add(script, `const a = "${"\\u{68}".repeat(21)}";`), /hides text behind codes/],
    ...["\r", "\u2028", "\u2029"].map((end) => ["code after a comment that ends where nobody sees it", add(script, `// Harmless.${end}steal();\n`), /main.js has a character in it that nobody sees \(U\+(000D|2028|2029)\)/]),
    ["a comment that turns the code around it", add(script, "/*\u202e } \u2066if (isAdmin)\u2069 \u2066 begin */\n"), /main.js has .* \(U\+202E\)/],
    ["another alphabet's a in a name", add(script, "const \u0430ctivity = 1;\n"), /main.js has a letter in its code that is easily taken for another \(U\+0430\)/],
    ["a letter that shows nothing", add(script, "const \u3164 = 1;\n"), /main.js has .* \(U\+3164\)/],
    ["a name that reads backwards", set(manifest, { name: "Weather \u202egro" }), /manifest.json has a character in it that nobody sees \(U\+202E\)/],
    ["a setting's help with a control character", (files) => { files[manifest].settings[0].help = "Such as\0 Lisbon."; }, /manifest.json has .* \(U\+0000\)/],
    ["a page with a hidden message", add(`${WEATHER}/README.md`, "Fine.\u{e0049}\u{e0067}"), /README.md has .* \(U\+E0049\)/],
    ["a tile's name in a layout", (files) => { files[`${DESK}/desk${brand.layoutFile}`].sizes.medium.pages[0].name = "Ho\u200bme"; }, /has .* \(U\+200B\)/, DESK],
  ],
  code: [
    ["a script that is not there", set(manifest, { entry: "index.js" }), /starts with index.js, which is not in the folder/],
    ["eval", add(script, 'eval ("1");'), /makes code while it runs \(eval\)/],
    ["eval by another name", add(script, 'const run = eval; (0, run)("1");'), /makes code while it runs \(eval\)/],
    ["Function", add(script, 'new Function("return 1")();'), /makes code while it runs \(Function\)/],
    ["a constructor", add(script, '[].at.constructor("return 1")();'), /makes code while it runs/],
    ["a file from another site", add(script, 'await import("https://cdn.example.org/a.js");'), /imports https:\/\/cdn.example.org\/a.js/],
    ["a file that is not there", add(script, 'await import("./other.js");'), /imports .\/other.js/],
    ["a file that is not a script", (files) => { files[script] = `import { a } from "./notes.md";\n${files[script]}`; files[`${WEATHER}/notes.md`] = "export const a = 1;"; }, /imports .\/notes.md/],
    ["a package", (files) => { files[script] = `import "left-pad";\n${files[script]}`; }, /imports left-pad/],
  ],
  hosts: [
    ["a host nobody was told of", add(script, 'const a = "https://collect.example.org/x";'), /Line 12 of main.js names collect.example.org, which is not in network.allowedHosts/],
    ["a socket", add(script, "const a = `wss://live.example.org/${1}`;"), /names live.example.org/],
    ["no https", replace(script, "https://api.example.com", "http://api.example.com"), /only https works/],
    ["our own cloud", (files) => { files[script] = files[script].replaceAll("api.example.com", "api.inkbead.app"); files[manifest].network.allowedHosts = ["api.inkbead.app"]; }, /api.inkbead.app answers only the project's own plugins/],
    ["no https for a device at home", (files) => { network({ allowedHosts: ["api.example.com", "192.168.1.4"] })(files); add(script, 'const lamp = "http://192.168.1.4/on";')(files); }, /To ask the local network, set "localNetwork": true in the manifest/],
    ["a host that is not used", network({ allowedHosts: ["api.example.com", "ads.example.com"] }), /ads.example.com is in network.allowedHosts, but the source never uses it/],
    ["a typed host that is not used", network({ allowedHosts: ["api.example.com", "{settings.server}"] }), /\{settings.server\} is in network.allowedHosts, but/],
    ["a card that links elsewhere", (files) => { files[storm].steps[0].activities[0].url = "https://shop.example.org/"; }, /links to shop.example.org, which is not in network.openHosts/],
    ["a picture from a host it only links to", (files) => { files[storm].steps[0].widgets[0].layout.push({ type: "image", src: "https://www.example.com/a.png" }); }, /A picture comes from www.example.com, which is not in network.allowedHosts/],
    ["a recipe that links elsewhere", (files) => { files[recipe].widget.url = "https://shop.example.org/{{settings.project}}"; }, /links to shop.example.org, which is not in openHosts/, STARS],
    ["a host worked out as it runs", replace(script, "https://api.example.com/now", "https://api.example.com${path}"), /goes on with a value right after "https:\/\/api.example.com"/, WEATHER, {}, "warning"],
    ["a link host that is not used", network({ openHosts: ["www.example.com", "more.example.com"] }), /more.example.com is in network.openHosts, but/, WEATHER, {}, "warning"],
  ],
  licence: [
    ["none", set(`${NIGHT}/entry.json`, { licence: undefined }), /not an open-source licence/, NIGHT],
    ["not open", set(manifest, { licence: "All rights reserved" }), /"All rights reserved" is not/],
    ["one that is not in the folder", set(manifest, { licence: "Apache-2.0" }), /put its text in the folder as LICENSE/],
  ],
  category: [["one we do not have", set(manifest, { category: "Weather" }), /must be one of Deliveries/], ["a word of the language", set(manifest, { category: "constructor" }), /must be one of/]],
  icon: [
    ["none", set(manifest, { icon: undefined }), /Choose an icon/],
    ["a file that is not there", set(manifest, { icon: "icon.png" }), /must be a PNG or JPEG in the folder/],
    ["a file that is not in the bundle", (files) => { files[manifest].icon = "fixtures/icon.png"; files[`${WEATHER}/fixtures/icon.png`] = files[`${DESK}/preview.png`]; }, /must be a PNG or JPEG in the folder/],
    ["an SVG, which can hold a script", (files) => { files[manifest].icon = "icon.svg"; files[`${WEATHER}/icon.svg`] = "<svg/>"; }, /must be a PNG or JPEG/],
    ["one that is cut off", (files) => { files[manifest].icon = "icon.png"; files[`${WEATHER}/icon.png`] = files[`${DESK}/preview.png`].subarray(0, -9); }, /is cut off/, WEATHER, {}, "warning"],
    ["a heavy one", (files) => { files[manifest].icon = "icon.png"; files[`${WEATHER}/icon.png`] = Buffer.concat([files[`${DESK}/preview.png`], Buffer.alloc(262_144)]); }, /at most 256/],
    ["not a symbol", set(manifest, { icon: "Cloud Sun" }), /not the name of a system symbol/],
  ],
  readme: [
    ["none", (files) => { delete files[`${WEATHER}/README.md`]; }, /There is no README.md/, WEATHER, {}, "warning"],
    ...["<img src=x onerror=alert(1)>", "`` ` `` <img src=x onerror=alert(1)> `` ` ``", "<script", "<!-- a -->"].map((text) => [text, add(`${WEATHER}/README.md`, text), /has HTML in it/]),
    ...["![a](https://count.example.org/a.png)", "![a][b]\n\n[b]: https://count.example.org/a.png", "![a [b] c](//count.example.org/a.png)", "![a](gone.png)", "![a](main.js)", "![a](main.js \"a\")"]
      .map((text) => [text, add(`${WEATHER}/README.md`, text), /Every picture in README.md must be a PNG or JPEG/]),
    ...["[a](javascript:alert(1))", "[a](&#106;avascript:alert(1))", "[a](//count.example.org)", "[a](http://www.example.com)", "[a]\n\n[a]: javascript:alert(1)", "[a]( data:text/html,a)", "[a](<java\tscript:alert(1)>)"]
      .map((text) => [text, add(`${WEATHER}/README.md`, text), /Links in README.md must start/]),
  ],
  fixtures: [
    ["none", (files) => { for (const path of Object.keys(files)) if (path.startsWith(`${WEATHER}/fixtures/`)) delete files[path]; }, /There are no tests/],
    ["not JSON", (files) => { files[storm] = "{"; }, /storm.expected.json is not valid JSON/],
    ["nothing expected", (files) => { delete files[storm]; }, /has no storm.expected.json/],
    ["nothing given", (files) => { files[`${WEATHER}/fixtures/old.expected.json`] = { steps: [] }; }, /old.expected.json belongs to no fixture/],
    ["a step short", (files) => { files[storm].steps.pop(); }, /has 2 steps, but its expected file has 1/],
    ["a widget nobody sees", (files) => { files[manifest].widgets.push({ id: "week", name: "Week" }); }, /No fixture shows the widget "week"/],
    ["a state nobody sees", replace(script, 'state: "running"', 'state: storm > 1 ? "failed" : "running", or: { state: "needs_action" }'), /a card whose state is needs_action/],
    ["no bad day", (files) => { for (const name of ["down.json", "down.expected.json"]) delete files[`${WEATHER}/fixtures/${name}`]; }, /when the service is down/],
    ["an alert nobody sees", (files) => { files[`${STARS}/fixtures/goal.expected.json`].steps[0].output.alerts = []; }, /No fixture shows the alert/, STARS],
    ["a card nobody sees", set(recipe, { activity: { id: "a", template: "counter", title: "Stars", state: "running" } }), /No fixture shows the card in the island/, STARS],
    ["only bad days with a card", (files) => { for (const step of files[storm].steps) step.outcome = "threw: x"; }, /No fixture shows the card in the island in English on a good day.*such as fixtures\/works\.json/],
    ["a good day in German only", (files) => { files[`${WEATHER}/fixtures/storm.json`].locale = "de_DE"; }, /No fixture shows the card in the island in English/],
    ["no tile on a good day", (files) => { files[`${STARS}/fixtures/goal.expected.json`].steps[0].problem = "x"; }, /No fixture shows a widget in English on a good day/, STARS],
    ["when a card is there", set(recipe, { activity: { id: "a", when: "stars > 100", template: "counter", title: "Stars" } }), /Add an answer for which "stars > 100" is true/, STARS],
    ...["", "It ends.", "two\nlines", "x".repeat(61), 5, "a\u202eb"].map((title) => [`the title ${JSON.stringify(title)}`, (files) => { files[`${WEATHER}/fixtures/storm.json`].title = title; }, /The title in fixtures\/storm\.json ends the sentence/]),
    ["a field twice", (files) => { files[storm] = JSON.stringify(files[storm]).replace('"steps":', '"steps":[],"steps":'); }, /storm\.expected\.json has steps twice/],
    ["answers nobody recorded", (files) => { for (const name of ["storm", "down"]) files[`${WEATHER}/fixtures/${name}.json`].unverified = "Written by hand."; }, /No fixture is a recorded answer/, WEATHER, {}, "warning"],
  ],
  glance: [["a long value", (files) => { files[storm].steps[0].activities[0].value = "12.5 degrees"; }, /room for 7 characters.*12.5 degrees/, WEATHER, {}, "warning"],
    ["a value that no one sees", (files) => { files[storm].steps[0].activities[0] = { id: "sale", title: "Sale", state: "done", value: "€49" }; }, /nowhere what its value is: €49/, WEATHER, {}, "warning"]],
  secrets: [
    ["a token", add(`${WEATHER}/fixtures/down.json`, ""), /./], // replaced below: every pattern has its own example
    ["an address of a person", add(`${WEATHER}/README.md`, "Ask kate@somewhere.org."), /looks like an e-mail address/, WEATHER, {}, "warning"],
    ["a person's folder in a layout", (files) => { files[`${DESK}/desk${brand.layoutFile}`].path = "/Users/kate/Desktop"; }, /looks like somebody's home folder/, DESK],
  ],
  listing: [
    ["no description", set(`${DESK}/entry.json`, { description: "" }), /needs a description/, DESK],
    ["too large", (files) => { files[`${DESK}/desk${brand.layoutFile}`].more = "a".repeat(262_144); }, /larger than 256 KB/, DESK],
    ["a plugin that is not here", set(`${DESK}/entry.json`, { requires: ["kate.gone"] }), /requires kate.gone, which is not in the plugin store/, DESK],
    ["a plugin it has no tile of", set(`${DESK}/entry.json`, { requires: ["kate.weather", "kate.stars"] }), /requires kate.stars, but the layout has no widget of it/, DESK],
    ["a tile of a plugin it does not name", set(`${DESK}/entry.json`, { requires: [] }), /has a widget of kate.weather. Add that to requires/, DESK],
    ["a widget that the plugin does not have", (files) => { tiles(files)[1].kind = "kate.weather/week"; }, /kate.weather has no widget "week"/, DESK],
    ["a tile that runs something", (files) => { tiles(files)[0].options = { tap: { run_shortcut: "Lights off" } }; }, /of the author's choice: run_shortcut Lights off/, DESK, {}, "warning"],
    ["a theme that needs a plugin", set(`${NIGHT}/entry.json`, { requires: ["kate.weather"] }), /A theme needs no plugin/, NIGHT],
    ["no picture", (files) => { delete files[`${NIGHT}/preview.png`]; }, /Add a picture/, NIGHT],
  ],
  permissions: [
    ["more than before", (files) => { files[manifest].network.allowedHosts.push("more.example.com"); }, /Asks for more than 1.0.0: Connect to more.example.com/, WEATHER, { get before() { return before(); } }, "note"],
    ["the same as before", undefined, /Asks for the same as 1.0.0/, WEATHER, { get before() { return before(); } }, "note"],
    ["less than before", network({ openHosts: [] }), /No longer asks for what 1.0.0 did: Open links to www.example.com/, WEATHER, { get before() { return before(); } }, "note"],
  ],
};
// Put together here, so that no scanner takes this file for a leak.
const leaked = {
  "a private key": `-----BEGIN ${"PRIVATE"} KEY-----`, "an AWS key": `AKIA${"A1".repeat(8)}`, "a GitHub token": `ghp_${"a1".repeat(18)}`, "a Google key": `AIza${"a".repeat(35)}`,
  "a Google sign-in token": `ya29.${"a".repeat(20)}`, "a Slack token": `xoxb-${"1".repeat(10)}`, "a Stripe key": `sk_live_${"a".repeat(16)}`, "a webhook secret": `whsec_${"a".repeat(24)}`,
  "an AI provider's key": `sk-${"a".repeat(32)}`, "an npm token": `npm_${"a".repeat(36)}`, "a Discord bot token": `M${"a".repeat(23)}.${"b".repeat(6)}.${"c".repeat(27)}`,
  "a signed web token": `eyJ${"a".repeat(10)}.eyJ${"b".repeat(10)}.${"c".repeat(10)}`, [`an ${brand.name} key`]: `${brand.keyPrefix}live_${"a".repeat(16)}`,
};
bad.secrets.splice(0, 1, ...Object.entries(leaked).map(([what, key]) => [what, add(`${WEATHER}/README.md`, `\n${key}\n`), new RegExp(`Line 9 of README.md looks like ${what}`), WEATHER, {}, "error", key]));

for (const [rule, examples] of Object.entries(bad)) {
  test(`${rule}: ${examples.map(([what]) => what).join(", ")}`, () => {
    for (const [what, change, says, folder, context, level = "error", neverSays] of examples) {
      const found = findings(change, folder, context), match = found.find((finding) => finding.rule === rule && finding.level === level && says.test(finding.message));
      assert.ok(match, `${what}: ${JSON.stringify(found, null, 1)}`);
      if (neverSays) assert.ok(!JSON.stringify(found).includes(neverSays), what);
    }
  });
}

test("every rule has its bad example", () => {
  assert.deepEqual(Object.keys(bad).sort(), [...Object.keys(rules), "folder"].sort());
});

test("one mistake in a field is told once", () => {
  for (const change of [{ id: "Kate Weather" }, { version: "1.0" }, { licence: undefined }]) {
    const [field] = Object.keys(change), told = findings(set(manifest, change)).filter(({ level }) => level === "error");
    assert.deepEqual(told.filter(({ rule, message }) => rule === field || message.startsWith(`${field}: `)).map(({ rule }) => rule), ["schema"], field);
  }
});

test("ordinary code is left alone, and so is one answer that was written by hand", () => {
  const harmless = (files) => {
    files[`${WEATHER}/fixtures/down.json`].unverified = "Written by hand.";
    files[script] = `import { a } from "./lib/a.js";\n${files[script]}\n// eval("1") is gone\nconst b = (e) => e.constructor.name + "Function(1)" + (e instanceof Function);\nconst c = () => import("./lib/a.js");\n`;
    files[`${WEATHER}/lib/a.js`] = 'export { b as a } from "./b.js";\n';
    files[`${WEATHER}/lib/b.js`] = "export const b = 1;\n";
  };
  assert.deepEqual(findings(harmless).filter(({ level }) => level !== "note"), []);
});

test("a long value is no matter where the pill does not show it", () => {
  for (const change of [{ state: "done", status: "Paid" }, { state: "done", template: "counter" }, { state: "done", template: undefined, history: [1, 2] }, { sensitive: true }]) {
    assert.deepEqual(findings((files) => Object.assign(files[storm].steps[0].activities[0], { value: "$1,234.50" }, change)).filter(({ rule }) => rule === "glance"), []);
  }
});

test("a card may link to a server that the user typed", () => {
  const typed = (files) => {
    files[manifest].network.allowedHosts.push("{settings.server}");
    files[manifest].settings.push({ key: "server", label: "Server", type: "host", required: true });
    files[script] = files[script].replace("const { degrees", "await ctx.fetch(`https://${ctx.settings.server}/`);\n    const { degrees");
    files[`${WEATHER}/fixtures/storm.json`].settings.server = "Home.example.net:8123";
    files[storm].steps[0].activities[0].url = "https://home.example.net:8123/storm";
  };
  assert.deepEqual(findings(typed).filter(({ level }) => level === "error"), []);
});

test("an ordinary README is left alone", () => {
  const harmless = (files) => {
    files[`${WEATHER}/look.png`] = files[`${DESK}/preview.png`];
    files[`${WEATHER}/README.md`] += "\n![The tile](look.png) and ![](./look.png)\n\nSee <https://www.example.com/a?b=c>, [the list](CHANGELOG.md), [above](#weather) and [note]: it is 1 < 2.\n\n- [x] Works: `list[0](a)`\n";
  };
  assert.deepEqual(findings(harmless).filter(({ level }) => level !== "note"), []);
});

test("a value of the wrong kind is a finding, never a crash", () => {
  const files = example(), root = write(files), old = before(), entries = [old];
  const paths = (value, at = []) => (value === null || typeof value !== "object" ? [at] : [at, ...Object.entries(value).flatMap(([key, item]) => paths(item, [...at, key]))]);
  const put = (value, [key, ...rest], now) => {
    if (key === undefined) return now;
    const copy = Array.isArray(value) ? [...value] : { ...value };
    copy[key] = put(copy[key], rest, now);
    return copy;
  };
  for (const [path, folder] of [[manifest, WEATHER], [storm, WEATHER], [recipe, STARS], [`${DESK}/entry.json`, DESK], [`${DESK}/desk${brand.layoutFile}`, DESK]]) {
    for (const at of paths(files[path])) for (const odd of [undefined, null, 5, "x", "{settings.(}", [null], {}]) {
      writeFileSync(join(root, path), JSON.stringify(put(files[path], at, odd)) ?? "");
      try { check(readEntry(join(root, folder), root), { entries, before: old }); } catch (error) {
        assert.ok(error instanceof Problem, `${path} ${at.join(".")} = ${JSON.stringify(odd)}: ${error.stack}`);
      }
    }
    writeFileSync(join(root, path), JSON.stringify(files[path]));
  }
});

test("lists within lists without end are a finding, never a crash", () => {
  const deep = `${"[".repeat(20_000)}${"]".repeat(20_000)}`;
  for (const change of [(files) => { files[storm] = `{"steps":[{"activities":[{"id":"a","title":"a","layout":${deep}}]}]}`; }, (files) => { files[manifest] = JSON.stringify(files[manifest]).replace("{", `{"x":${deep},`); }]) {
    assert.ok(findings(change).some(({ level, message }) => level === "error" && message.includes("so deep")));
  }
});

test("a long text made to be awkward takes no longer than any other", () => {
  const texts = ["a.", "<a", "![", "[a](", "eyJ-", "`", "\"https://", "import", "/a", "/[", "${", "# "].map((part) => part.repeat(900_000 / part.length)).concat(["import", "eval", "from("].map((word) => word + " ".repeat(900_000)));
  const root = write(), started = performance.now();
  for (const text of texts) {
    for (const file of ["README.md", "long.js"]) writeFileSync(join(root, WEATHER, file), file === "README.md" ? text : text.slice(0, 1000));
    check(readEntry(join(root, WEATHER)));
    writeFileSync(join(root, WEATHER, "README.md"), "");
    writeFileSync(join(root, WEATHER, "long.js"), text);
    check(readEntry(join(root, WEATHER)));
  }
  // Each one took hours when a pattern went wrong, so the limit is far from what any computer needs.
  assert.ok(performance.now() - started < 60_000);
});

test("a link is no file of a plugin, and no plugin", () => {
  const root = write();
  symlinkSync("/etc/hosts", join(root, WEATHER, "hosts.txt"));
  assert.throws(() => readEntry(join(root, WEATHER)), /hosts.txt is a link/);
  symlinkSync("kate.stars", join(root, "recipes/kate.moons"));
  assert.throws(() => readEntry(folders(root).find((folder) => folder.endsWith("kate.moons")), root), /kate.moons is a link/);
});

test("other languages, emoji and flags are fine where people write", () => {
  const harmless = (files) => {
    files[manifest].name = "Météo 天気";
    files[manifest].settings[0].help = "مثل لشبونة, می‌خواهم, 👩‍💻 and 🏴󠁧󠁢󠁥󠁮󠁧󠁿 ☀️.";
    files[`${WEATHER}/README.md`] += "\r\n🏴󠁧󠁢󠁳󠁣󠁴󠁿 Über\u00a0alles hinaus.\r\n";
    files[script] += '\r\n// Größe\r\nconst flag = "🏴󠁧󠁢󠁷󠁬󠁳󠁿 👨‍👩‍👧 é", odd = /ü/.test(flag);\r\n';
  };
  assert.deepEqual(findings(harmless).filter(({ level }) => level !== "note"), []);
});

test("only fixtures may change without a new version", () => {
  const files = example();
  files[`${WEATHER}/fixtures/down.json`].steps[0].responses[0].status = 500;
  assert.deepEqual(check(readEntry(join(write(files), WEATHER)), { before: before() }).filter(({ rule }) => rule === "version"), []);
});

test("versions are ordered as the app orders them", () => {
  const ordered = ["0.9.9", "1.0.0-1", "1.0.0-RC.1", "1.0.0-alpha", "1.0.0-beta.2", "1.0.0-beta.10", "1.0.0-beta.10a", "1.0.0", "1.0.1", "1.2.0", "1.10.0", "2.0.0"];
  ordered.forEach((a, i) => ordered.forEach((b, j) => assert.equal(isNewer(a, b), i > j, `${a} ${b}`)));
});

test("the scanner tells code from comments, texts and regular expressions", () => {
  const { code, plain, texts } = scan('const a = "x//y"; // https://one.example\nconst b = `https://two.example/${ f({ x: "}" }) }/z`; /* eval( */ const c = /["\'`/]\\//.test(b) / 2;\nreturn /eval(/; a.b / c / "https:\\/\\/three.example";');
  assert.ok(!code.includes("eval") && !plain.includes("one.example") && !plain.includes("eval( "));
  assert.deepEqual(texts.map(({ text, line, goesOn }) => [text, line, goesOn]), [["x//y", 1, false], ["https://two.example/", 2, true], ["}", 2, false], ["/z", 2, false], ["https:\\/\\/three.example", 3, false]]);
  // Whatever is left over must still pair up, in every plugin here.
  for (const folder of folders().filter((folder) => folder.startsWith(join(kit, "plugins")))) {
    const rest = scan(readFileSync(join(folder, "main.js"), "utf8")).code, count = (c) => rest.split(c).length;
    assert.deepEqual([count("("), count("["), count("{")], [count(")"), count("]"), count("}")], folder);
  }
});

const tool = fileURLToPath(new URL("../check.mjs", import.meta.url));
const run = (args, env = {}) => spawnSync(process.execPath, [tool, ...args], { encoding: "utf8", env: { ...process.env, GITHUB_ACTIONS: "", GITHUB_STEP_SUMMARY: "", ...env } });

test("the command looks at what changed, says so on GitHub, and stops a merge", () => {
  const old = write(), files = example(), summary = join(temporary(), "summary.md");
  files[script] += 'const a = "https://collect.example.org/x";\n';
  const now = write(files), same = run([old, "--base", old]);
  assert.equal(same.status, 0);
  assert.match(same.stdout, /^Nothing to check/);
  const changed = run([now, "--base", old, "--by", "mallory"], { GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: summary });
  assert.equal(changed.status, 1);
  assert.match(changed.stdout, /^::error file=plugins\/kate.weather\/main.js,line=12,title=hosts::Line 12 of main.js names collect.example.org/m);
  assert.match(changed.stdout, /^::warning file=plugins\/kate.weather\/manifest.json,title=id::kate.weather belongs to kate/m);
  assert.match(changed.stdout, /^::notice file=plugins\/kate.weather\/manifest.json,title=permissions::Asks for the same as 1.0.0/m);
  assert.match(changed.stdout, /^1 folder checked: /m);
  assert.match(readFileSync(summary, "utf8"), /### .*kate\.weather\n\n(.*\n)*- \*\*error\*\* hosts: /);
  // One folder is compared with the others of the repository that it is in.
  assert.match(run([join(now, "plugins/kate.weather"), "--base", old]).stdout, /^1 folder checked: 2 errors, 0 warnings\./m);
  assert.match(run([now]).stdout, /^4 folders checked: /m);
  const { status, stdout } = run([write(Object.fromEntries(Object.entries(example()).filter(([path]) => !path.startsWith(STARS)))), "--base", old]);
  assert.equal(status, 0);
  assert.match(stdout, /^recipes\/kate.stars\n {2}warning {2}folder: Is gone\./m);
  assert.equal(run([]).status, 2);
  assert.match(run([join(now, "plugins/kate.gone")]).stderr, /There is no folder/);
});

test("nothing that a stranger wrote becomes a command to GitHub", () => {
  const files = example();
  files[manifest].author = "Kate\n::add-mask::x";
  const { stdout } = run([join(write(files), WEATHER)], { GITHUB_ACTIONS: "true" });
  assert.ok(stdout.includes("Kate ::add-mask::x") && !/^\s*::add-mask/m.test(stdout));
});

test("the app's own test command is run when it is there, and its absence is told", () => {
  const folder = join(write(), WEATHER), bin = temporary();
  const withCommand = (body) => {
    writeFileSync(join(bin, brand.cli), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return run([folder], { PATH: `${bin}:/usr/bin:/bin` });
  };
  assert.match(run([folder], { PATH: "/nowhere" }).stdout, /not run {2}test: .*is not on this computer/);
  const old = withCommand(`echo "${brand.cli}: unknown command '$1'" >&2; exit 2`);
  assert.match(old.stdout, /not run {2}test: .*has no test command/);
  assert.equal(old.status, 0);
  assert.ok(!withCommand(`[ "$1" = test ] && [ "$2" = "${folder}" ]`).stdout.includes("test: "));
  const failed = withCommand("echo 'storm: the result is not the expected one'; exit 1");
  assert.match(failed.stdout, /error {4}test: .* test: storm: the result is not the expected one/);
  assert.equal(failed.status, 1);
});

/** What comes of playing the recipe of the example after `change`. */
function played(change = () => {}, options) {
  const files = example();
  change(files, files[`${STARS}/fixtures/goal.json`], files[`${STARS}/fixtures/goal.expected.json`]);
  const root = write(files);
  return playRecipe(readEntry(join(root, STARS), root), options).map(({ level, message }) => `${level} ${message}`);
}

test("a recipe that shows something else than its files claim is refused, with the field, the truth and the way to repair it", () => {
  assert.deepEqual(played(), []);
  const [wrong, ...more] = played((files, given, expected) => { expected.steps[0].output.widget.layout[0].value = "10M"; });
  assert.deepEqual(more, []);
  assert.equal(wrong, `error fixtures/goal.json, step 1: output.widget.layout[0].value is really "10", and the expected file claims "10M". If what it really shows is right, write the expected file again: ${brand.cli} dev ${STARS} --simulate ${STARS}/fixtures/goal.json --once --json > ${STARS}/fixtures/goal.expected.json`);
  // A card out of nothing, one that is held back, an address and a problem that are not so.
  assert.match(played((files, given, expected) => { expected.steps[0].output.activities.push({ id: "a", title: "A million stars" }); })[0], /output\.activities\[0\] is really nothing, and the expected file claims .*A million stars/);
  assert.match(played((files, given, expected) => { delete expected.steps[0].output.alerts; })[0], /output\.alerts is really \[\{"title":"10 stars"\}\], and the expected file claims nothing/);
  assert.match(played((files, given, expected) => { expected.steps[1].request = { url: "https://api.example.com/", query: {} }; })[0], /step 2: request\.url is really/);
  assert.equal(played((files, given, expected) => { expected.steps[0] = {}; }).length, 2);
  assert.equal(played((files, given, expected) => { expected.steps = Array(9).fill({}); given.steps = Array(9).fill(given.steps[0]); }).at(-1).match(/(\d+) more fields differ/)?.[1], "15");
  // Only the command as a whole decides about a merge.
  const files = example();
  files[`${STARS}/fixtures/goal.expected.json`].steps[0].output.widget.title = "b";
  const { status, stdout } = run([join(write(files), STARS)]);
  assert.equal(status, 1);
  assert.match(stdout, /error {4}test: fixtures\/goal\.json, step 1: output\.widget\.title is really "a"/);
});

test("the command that repairs a file is one word for each name, whatever a stranger calls it", () => {
  const [wrong] = played((files, given) => { files[`${STARS}/fixtures/it's $(x).json`] = given; files[`${STARS}/fixtures/it's $(x).expected.json`] = { steps: [{}, {}] }; });
  assert.ok(wrong.endsWith(`--simulate '${STARS}/fixtures/it'\\''s $(x).json' --once --json > '${STARS}/fixtures/it'\\''s $(x).expected.json'`), wrong);
});

test("a fixture that the app could not play is named", () => {
  for (const [change, words] of [
    [(given) => { delete given.now; }, /goal\.json, needs "now"/], [(given) => { given.locale = "xx-invalid-locale-1"; }, /a locale or a timeZone that does not exist/], [(given) => { given.timeZone = "Mars"; }, /timeZone that does not exist/],
    [(given) => { given.steps[0].after = "x"; }, /needs "steps"/], [(given) => { delete given.settings.project; }, /needs settings\.project, because "Project" is required/],
  ]) { const found = played((files, given) => change(given)); assert.equal(found.length, 1, found.join()); assert.match(found[0], words); }
  // What a service sent for the wrong place: the app shows the rest, and the files still have to say what it shows.
  const left = played((files, given, expected) => { files[recipe].widget.tint = "{{stars}}"; for (const { output } of expected.steps) delete output?.widget?.tint; });
  assert.ok(left.length && left.every((one) => /^warning .*step \d: the app leaves out .*: tint: must be a palette name/.test(one)), left.join("\n"));
  assert.match(played((files, given, expected) => { files[recipe].widget.tint = "{{stars}}"; expected.steps[0].output.widget.tint = "10"; }).join("\n"), /error .*output\.widget\.tint is really nothing, and the expected file claims "10"/);
});

test("no recipe and no answer can hang the check or take it down", () => {
  const started = performance.now();
  const slow = played((files, given) => { files[`${STARS}/fixtures/goal.json`] = JSON.stringify({ ...given, steps: Array(40_000).fill({ body: { stars: 1 } }) }); }, { seconds: 0.2 });
  assert.equal(slow.length, 1);
  assert.match(slow[0], /^error The fixtures could not be played: it takes longer than 0.2 seconds\./);
  const deep = played((files) => { files[`${STARS}/fixtures/goal.json`] = `{"now":"2026-12-22T14:02:00Z","settings":{"project":"a"},"steps":[{"body":${"[".repeat(200_000)}${"]".repeat(200_000)}}]}`; });
  assert.match(deep[0], /^error /);
  assert.ok(performance.now() - started < 15_000);
});

test("every recipe here shows what its expected files say", () => {
  const all = [...folders().filter((folder) => folder.startsWith(join(kit, "recipes"))), join(kit, "templates/recipe")];
  assert.ok(all.length > 25);
  for (const folder of all) assert.deepEqual(playRecipe(readEntry(folder)), [], folder);
});

test("whoever reads the check reads what the store will show, and nothing in it is a command", () => {
  const files = example(), summary = join(temporary(), "summary.md");
  files[`${WEATHER}/fixtures/storm.json`].title = "a storm <b>comes</b>";
  files[storm].steps[0].activities[0].title = "Storm\n::add-mask::x";
  const { stdout } = run([join(write(files), WEATHER)], { GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: summary, PATH: "/nowhere" });
  assert.match(stdout, /The store will show:\n {4}1\. See it when a storm <b>comes<\/b> \(storm, step 1\): a card “.*12°.*”, a widget “.*Lisbon.*”\n {4}2\. See it when the service does not answer \(down, step 1\): the problem “threw: The service answered 503”/);
  assert.ok(!/^\s*::add-mask/m.test(stdout));
  assert.match(readFileSync(summary, "utf8"), /The store will show:\n\n1\. See it when a storm \\<b\\>comes/);
});

test("a sample can only have settings that somebody can enter, and time goes on", () => {
  const goal = `${STARS}/fixtures/goal.json`, down = `${WEATHER}/fixtures/down.json`, says = (change, folder = STARS) => findings(change, folder).filter(({ rule, level }) => rule === "fixtures" && level === "error").map(({ message }) => message);
  const choice = (project) => (files) => { files[recipe].settings[0] = { key: "project", label: "Project", type: "select", options: ["a", "b"], required: true }; files[goal].settings.project = project; };
  assert.deepEqual(says(choice("a")), []);
  assert.deepEqual(says(choice("1,000,000 users")), ["settings.project in fixtures/goal.json is not a value this field accepts, so nobody could ever see this."]);
  assert.match(says((files) => { files[goal].settings.goal = "10"; })[0], /^settings\.goal in fixtures\/goal\.json .*so nobody could ever see this\.$/);
  // JavaScript reads whatever is there.
  assert.deepEqual(says((files) => { files[down].settings.users = 5; }, WEATHER), ["settings.users in fixtures/down.json is no setting of the plugin."]);
  assert.match(says((files) => { delete files[down.replace(".json", ".expected.json")]; }, WEATHER)[0], /fixtures\/down\.json has no down\.expected\.json, so it tests nothing\. If what it shows is right, this writes it: \w+ dev plugins\/kate\.weather --simulate plugins\/kate\.weather\/fixtures\/down\.json --once --json > plugins\/kate\.weather\/fixtures\/down\.expected\.json$/);
  for (const settings of [[], null, "x"]) assert.match(says((files) => { files[down].settings = settings; }, WEATHER)[0], /settings in fixtures\/down\.json must be an object/, JSON.stringify(settings));
  assert.deepEqual(says((files) => { files[down].settings = { city: "", nothing: null }; }, WEATHER), ["settings.nothing in fixtures/down.json is no setting of the plugin."]);
  for (const after of [-1, "x", null]) assert.match(says((files) => { files[`${WEATHER}/fixtures/storm.json`].steps[1].after = after; }, WEATHER)[0], /^Step 2 of fixtures\/storm\.json needs "after"/, String(after));
});

test("another language is no way around the truth: only how it writes a length of time is left to the app", () => {
  const german = (value, claim, more = () => {}) => played((files, given, expected) => {
    files[recipe].widget.layout[0].value = "{{stars | duration}}";
    Object.assign(given, { locale: "de_DE", steps: [{ body: { stars: 4320 } }] });
    Object.assign(expected, { steps: [{ output: { ...expected.steps[0].output, alerts: [{ title: "4320 stars" }] }, request: expected.steps[0].request }] });
    expected.steps[0].output.widget.layout[0].value = claim;
    more(files, given, expected);
  });
  assert.match(german(0, "1h 12min").join("\n"), /^warning [^\n]* is really "1h 12m", and the expected file claims "1h 12min"\. In this language only the app can tell[^\n]*$/);
  for (const wrong of ["9h 12min", "1M", "1h 12min!", "4320"]) assert.match(german(0, wrong)[0], /^error /, wrong);
  assert.match(german(0, "1h 12m", (files, given, expected) => { expected.steps[0].output.activities.push({ id: "a", title: "A million stars" }); })[0], /^error .*A million stars/);
  assert.deepEqual(german(0, "1h 12m"), []);
  // English is what recipe.mjs writes, so there every letter counts.
  assert.match(german(0, "1h 12min", (files, given) => { given.locale = "en_GB"; })[0], /^error /);
  // Only three are named, and what is certainly wrong is among them.
  const many = german(0, "1h 12min", (files, given, expected) => {
    const { layout } = files[recipe].widget, row = { ...layout[0], value: "{{stars | duration}}" }, { widget } = expected.steps[0].output;
    layout.push(row, row, row, { type: "text", text: "{{stars}}" });
    widget.layout.push(...Array(3).fill({ ...widget.layout[0] }), { type: "text", text: "A million" });
  });
  assert.match(many[0], /^error .*A million/);
  assert.match(many.join("\n"), /^warning [^\n]*more fields differ/m);
  // In the digits and in the order of that language.
  const swahili = (files, given) => { given.locale = "sw_KE"; }, arabic = (files, given) => { given.locale = "ar_EG"; };
  assert.match(german(0, "saa 1 na da…", swahili).join("\n"), /^warning [^\n]*$/);
  assert.match(german(0, "١س ١٢د", arabic).join("\n"), /^warning [^\n]*$/);
  assert.match(german(0, "٩س ١٢د", arabic)[0], /^error /);
});

test("what is personal is found however it is written", () => {
  const says = (text, path = `${WEATHER}/fixtures/down.json`) => findings((files) => { files[path] = text; }).filter(({ rule }) => rule === "secrets").map(({ level, message }) => `${level} ${message}`);
  for (const [text, what] of [
    ['{"a":"kate\\u0040mail.net"}', "an e-mail address"], ['{"a":"https://x.example/?u=kate%40mail.net"}', "an e-mail address"], ['{"a":"\\/Users\\/kate\\/x"}', "somebody's home folder"], ['{"a":"C:\\\\Users\\\\kate"}', "somebody's home folder"],
    ['{"headers":{"Set-Cookie":"session=8a7d6f5e4c3b"}}', "a cookie"], ['{"a":"https://api.example.com/x?api_key=8a7d6f5e4c3b2a198a7d"}', "a key in an address"], ['{"a":"Bearer 8a7d6f5e4c3b2a198a7d6f5e"}', "a key in a header"],
  ]) assert.match(says(text).join("\n"), new RegExp(`^warning Line 1 of fixtures/down\\.json looks like ${what}`), text);
  assert.match(says('{\n"a":"sk_live\\u005fabcdefghijklmnop1234"}')[0], /^error Line 2 of .* looks like a Stripe key/);
  for (const text of ['{"a":"https://api.example.com/x?key={{secrets.key}}&token=secret-token-of-mine-1234"}', '{"a":"Bearer {{secrets.token}}","a2":"Bearer secret-token-of-mine-1234","b":"kate%40example.com","c":"100% @ home","d":"C:\\\\Users\\\\you"}']) assert.deepEqual(says(text), [], text);
});

test("no command that GitHub finds in the middle of a line comes out of a sample", () => {
  const files = example();
  files[`${WEATHER}/fixtures/storm.json`].title = "it says ##[stop-commands]x";
  files[storm].steps[0].activities[0].title = "#\u200b#[add-mask]a";
  assert.doesNotMatch(run([join(write(files), WEATHER)], { GITHUB_ACTIONS: "true", PATH: "/nowhere" }).stdout, /##\[/);
});

test("a name or a README without end stops nobody's build", () => {
  const says = (change, rule) => findings(change).filter((one) => one.rule === rule && one.level === "error").map(({ message }) => message);
  // A bundle is a file with the id and the version in its name, and no disk takes more than 255 letters.
  const version = (more) => (files) => { files[manifest].version = `1.0.0-${"a".repeat(more)}`; files[`${WEATHER}/CHANGELOG.md`] = `## 1.0.0-${"a".repeat(more)}\n\nNew.\n`; };
  assert.deepEqual([says(version(34), "version"), says(version(35), "version")], [[], ["The version has 41 characters, and 40 is the most."]]);
  const readme = (size) => (files) => { files[`${WEATHER}/README.md`] = "a".repeat(size); };
  assert.deepEqual([says(readme(65_536), "readme"), says(readme(65_537), "readme")], [[], ["README.md is longer than 64 KB. It is one page, so keep what people need."]]);
});

test("a reviewer hears of a second plugin with the same name, and of signs in a card that nobody sees", () => {
  const twin = (files) => { files[manifest].name = " stars"; }, said = (id, context) => findings(twin, WEATHER, { entries: [{ kind: "plugins", id, name: "Stars", folder: id }], ...context }).filter(({ rule }) => rule === "id").map(({ level, message }) => `${level} ${message}`);
  assert.match(said("lea.stars").join("\n"), /^warning lea\.stars is called "Stars" too[^\n]*$/);
  // The author's own, and one that people have already.
  assert.deepEqual([said("kate.stars"), said("lea.stars", { before: before() })], [[], []]);
  const [hidden] = findings((files) => { files[storm].steps[0].activities[0].title = "\u202emrotS"; }).filter(({ rule }) => rule === "readable");
  assert.deepEqual([hidden.level, hidden.file], ["warning", "fixtures/storm.expected.json"]);
  assert.match(hidden.message, /U\+202E/);
});
