import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../build.mjs";
import { delegate, makeKey, publicKey, verify } from "../keys.mjs";
import { brand, folders, kit, permissionRows, permissions, readEntry, widened } from "../read.mjs";
import { zip } from "../zip.mjs";
import { example, temporary, write } from "./example.mjs";

const now = Date.parse("2026-12-23T09:00:00Z");
const tool = fileURLToPath(new URL("../build.mjs", import.meta.url));

test("a zip has the same bytes whatever the order and time, and unzip can read it", () => {
  const files = [["b/two.txt", Buffer.from("two")], ["a.txt", Buffer.from("one")], ["empty", Buffer.alloc(0)]];
  const one = zip(new Map(files)), path = join(temporary(), "a.zip");
  assert.deepEqual(one, zip(new Map(files.toReversed())));
  assert.equal(createHash("sha256").update(one).digest("hex"), "b9624ade73c3dae25d019f7c6694a566729c38665e31041261469693889dcb25");
  writeFileSync(path, one);
  assert.match(execFileSync("unzip", ["-t", path], { encoding: "utf8" }), /No errors detected/);
  assert.equal(execFileSync("unzip", ["-p", path, "b/two.txt"], { encoding: "utf8" }), "two");
});

test("a program can still be run after unzipping", () => {
  const folder = temporary(), path = join(folder, "a.zip");
  writeFileSync(path, zip(new Map([["a.sh", Buffer.from("#!/bin/sh\necho it runs\n")], ["manifest.json", Buffer.from("{}")]])));
  execFileSync("unzip", ["-q", path, "-d", folder]);
  assert.deepEqual(["a.sh", "manifest.json"].map((name) => statSync(join(folder, name)).mode & 0o777), [0o755, 0o644]);
  assert.equal(execFileSync(join(folder, "a.sh"), { encoding: "utf8" }), "it runs\n");
});

test("the index lists every kind as the app reads it", () => {
  const { index, files } = build({ root: write(), now });
  assert.deepEqual({ ...index, plugins: 0, layouts: 0, themes: 0 }, {
    v: 1, sequence: now / 1000, generated_at: "2026-12-23T09:00:00Z", expires_at: "2027-01-06T09:00:00Z", plugins: 0, layouts: 0, themes: 0, blocked: example()["gallery/blocked.json"],
  });
  const [weather, stars] = index.plugins, data = files.get("bundles/kate.weather-1.0.0.zip");
  assert.deepEqual(weather, {
    id: "kate.weather", tier: "js", version: "1.0.0", url: `${brand.site}/bundles/kate.weather-1.0.0.zip`, sha256: createHash("sha256").update(data).digest("hex"), size: data.length,
    minHostVersion: undefined, changes: "The temperature. A card in a storm.",
    permissions: { hosts: ["api.example.com"], openHosts: ["www.example.com"], localNetwork: false, secrets: ["token"], oauth: null, notifications: false, webhook: false },
    name: "Weather", description: "The temperature outside, and a card in a storm.", author: "Kate", icon: "cloud.sun", category: "Home",
  });
  assert.equal(stars.changes, "Alerts at a number you choose.");
  assert.deepEqual([stars.tier, stars.permissions.hosts, stars.permissions.notifications], ["recipe", ["api.example.com"], true]);
  const { sha256, ...desk } = index.layouts[0];
  assert.deepEqual(desk, {
    id: "kate.desk", name: "Desk", author: "Kate", version: "1.0.0", url: `${brand.site}/layouts/kate.desk-1.0.0${brand.layoutFile}`,
    size: files.get(`layouts/kate.desk-1.0.0${brand.layoutFile}`).length, requires: ["kate.weather"], preview: `${brand.site}/layouts/kate.desk-1.0.0.png`,
  });
  assert.deepEqual(index.themes[0].requires, []);
});

test("the tests of a plugin stay out of its bundle", () => {
  const { catalogue, files } = build({ root: write(), now });
  assert.deepEqual(catalogue.plugins[0].files.map(({ path }) => path), ["CHANGELOG.md", "README.md", "main.js", "manifest.json"]);
  assert.ok(!files.get("bundles/kate.weather-1.0.0.zip").includes("fixtures/"));
});

test("the catalogue has what a plugin's page shows", () => {
  const { catalogue } = build({ root: write(), now }), [weather, stars] = catalogue.plugins;
  assert.deepEqual(weather.categories, ["Smart home"]);
  assert.deepEqual(weather.icon, { symbol: "cloud.sun", tint: "blue" });
  assert.deepEqual(weather.badges, ["JavaScript", "Needs your own key"]);
  assert.deepEqual(stars.badges, ["Recipe"]);
  assert.equal(weather.readme, "Shows the temperature outside.\n\n## What you need\n\nA free key from [the service](https://www.example.com/keys).");
  assert.deepEqual(stars.versions, [{ version: "1.2.0", changes: "Alerts at a number you choose." }, { version: "1.1.0", changes: "First release." }]);
  assert.equal(weather.source, "plugins/kate.weather");
  assert.equal(weather.install, `${brand.scheme}://install?plugin=kate.weather`);
  assert.deepEqual(weather.permissions.filter((row) => row.granted).map(({ title, detail }) => [title, detail]), [["Connect to", "api.example.com"], ["Keep a secret", "Weather key, in your Keychain"], ["Open links to", "www.example.com"]]);
  // As JSON, which leaves out what is not there.
  assert.deepEqual(JSON.parse(JSON.stringify(weather.settings)), [{ label: "City", type: "text", required: true, help: "Such as Lisbon." }]);
  assert.deepEqual([weather.every, stars.every, weather.reasoning], [600, 300, "Reads the weather of your city."]);
  // One card for each state, the last one as it looked when it ended; one tile for each look.
  assert.deepEqual(weather.previews.activities.map(({ fixture, activity }) => [fixture, activity.state, activity.title, activity.value]), [["storm", "running", "Storm", "12°"], ["storm", "done", "Storm", "Over"]]);
  assert.deepEqual(weather.previews.widgets.map(({ widget }) => widget.id), ["now"]);
  assert.deepEqual(stars.previews.alerts, [{ fixture: "goal", now: "2026-12-22T14:02:00.000Z", alert: { title: "10 stars" } }]);
  assert.deepEqual(stars.widgets, [{ id: "stars", name: "Stars", sizes: ["1x1", "2x1"] }]);
});

test("only a homepage that the schema has seen gets onto the website", () => {
  const files = example();
  for (const path of ["plugins/kate.weather/manifest.json", "gallery/layouts/kate.desk/entry.json"]) files[path].homepage = "https://www.example.com/kate";
  const { plugins: [weather], layouts: [desk] } = build({ root: write(files), now }).catalogue;
  assert.deepEqual([weather.homepage, desk.homepage], ["https://www.example.com/kate", undefined]);
});

test("a browser gets the pictures that it cannot take out of a bundle", () => {
  const files = example(), picture = files["gallery/layouts/kate.desk/preview.png"], folder = "plugins/kate.weather";
  files[`${folder}/manifest.json`].icon = "img/my icon.png";
  files[`${folder}/img/my icon.png`] = picture;
  const { files: out, catalogue: { plugins: [weather] } } = build({ root: write(files), now }), url = `${brand.site}/pictures/kate.weather-1.0.0/img/my%20icon.png`;
  assert.deepEqual(weather.icon, { url, tint: "blue" });
  assert.deepEqual(weather.files.filter((file) => file.url), [{ path: "img/my icon.png", size: picture.length, url }]);
  assert.deepEqual(out.get("pictures/kate.weather-1.0.0/img/my icon.png"), picture);
});

test("a page opens with an ordinary day in the plugin's own colour", () => {
  const files = example(), at = "recipes/kate.stars/fixtures/";
  const expected = (title, tint, state = "running") => ({ steps: [{ output: { widget: { id: "stars", title, tint, layout: [{ type: "stat", label: "Stars", value: "1" }] }, activities: [{ id: "a", template: "counter", title, state, tint }] } }] });
  Object.assign(files, Object.fromEntries(Object.entries({ "a-long-and-odd-name": expected("A title that is longer than any other", "yellow"), broken: expected("Down", "red"), works: expected("Works", "yellow") })
    .flatMap(([name, steps]) => [[`${at}${name}.json`, { steps: [{ body: {} }] }], [`${at}${name}.expected.json`, steps]])));
  for (const path of ["goal.json", "goal.expected.json"]) delete files[`${at}${path}`];
  files["recipes/kate.stars/kate.stars.recipe.json"].settings.push({ key: "size", label: "Size", type: "select", default: "3", options: [{ value: "3", label: "Large" }] });
  const stars = build({ root: write(files), now }).catalogue.plugins[1];
  assert.deepEqual(stars.previews.activities.map(({ activity }) => activity.title), ["Works", "Down"]);
  assert.deepEqual(stars.previews.widgets.map(({ widget }) => widget.title), ["Works", "Down"]);
  assert.equal(stars.icon.tint, "yellow");
  assert.equal(stars.settings.at(-1).default, "Large");
});

test("what is blocked stays in the signed index and leaves the website", () => {
  const files = example();
  files["gallery/blocked.json"] = [{ id: "kate.weather", versions: "0.9.0, 1.0.0", reason: "Too many requests" }, { id: "kate.stars", versions: "1.1.0", reason: "Wrong count" }];
  const { index, catalogue } = build({ root: write(files), now });
  assert.equal(index.plugins.length, 2);
  assert.deepEqual(catalogue.plugins.map(({ id }) => id), ["kate.stars"]);
});

test("one bad line in the block list or one bad entry stops the build", () => {
  for (const blocked of [[{ id: "a.b" }], [{ reason: "No id" }], [{ sha256: "ABC", reason: "Not a hash" }], [{ id: 5, reason: "Not text" }], [null]]) {
    assert.throws(() => build({ root: write({ ...example(), "gallery/blocked.json": blocked }), now }), /index.json: blocked\[0\]/, JSON.stringify(blocked));
  }
  // These the app would take, and then block nothing.
  for (const slip of [{ id: "" }, { id: "Mallory.x" }, { id: "mallory" }, { versions: "" }, { versions: "1.0" }, { versions: "<2.0.0" }, { versions: "*, 1.0.0" }, { versions: "01.0.0" }]) {
    assert.throws(() => build({ root: write({ ...example(), "gallery/blocked.json": [{ id: "mallory.x", reason: "Bad", ...slip }] }), now }), /blocked.json: \[0\]\.(id|versions) must/, JSON.stringify(slip));
  }
  build({ root: write({ ...example(), "gallery/blocked.json": [{ id: "mallory.x", versions: "1.0.0, 1.0.0-beta.2", reason: "Bad" }, { sha256: "a".repeat(64), reason: "Bad" }] }), now });
  const files = example();
  files["plugins/kate.weather/main.js"] = files["plugins/kate.weather/main.js"].replace("api.example.com", "api.elsewhere.example");
  delete files["recipes/kate.stars/CHANGELOG.md"];
  assert.throws(() => build({ root: write(files), now }), (error) => /kate.weather.*api\.elsewhere\.example/.test(error.message) && /kate.stars.*CHANGELOG/.test(error.message));
});

test("what is wrong with an entry is one line each, and none that GitHub obeys", () => {
  const says = (change, words) => { const files = example(); change(files); assert.throws(() => build({ root: write(files), now }), ({ message }) => words.test(message) && !/^::|##\[/m.test(message)); };
  says((files) => { files["plugins/kate.weather/##[stop-commands]b.bin"] = Buffer.from([0, 255, 1]); }, /# #\[stop-commands\]b\.bin is neither text/);
  says((files) => { files["plugins/##[group]x/manifest.json"] = "{"; }, /plugins\/# #\[group\]x: /);
});

test("no bundle takes the place of another", () => {
  const files = example();
  for (const [id, version] of [["kate.a", "1.0.0-1.0.0"], ["kate.a-1.0.0", "1.0.0"]]) {
    for (const path of Object.keys(files).filter((path) => path.startsWith("recipes/kate.stars/"))) files[path.replace("kate.stars", id).replace("kate.stars", id)] = files[path];
    files[`recipes/${id}/${id}.recipe.json`] = { ...files["recipes/kate.stars/kate.stars.recipe.json"], id, version };
    files[`recipes/${id}/CHANGELOG.md`] = `## ${version}\n\nNew.\n`;
  }
  assert.throws(() => build({ root: write(files), now }), /Two entries would both be bundles\/kate.a-1.0.0-1.0.0.zip/);
});

test("the same time and key give the same bytes, and the signature holds", () => {
  const root = makeKey("gallery-root"), key = delegate(root, 30, now), from = write(), roots = [publicKey(root)];
  const one = build({ root: from, key, now, roots }), two = build({ root: from, key, now, roots });
  assert.deepEqual([...one.files], [...two.files]);
  const [index, signature, delegation] = ["index.json", "index.json.sig", "delegation.json"].map((path) => one.files.get(path));
  assert.equal(signature.length, 64);
  assert.equal(verify({ index, signature, delegation }, roots, { now }).plugins.length, 2);
  assert.throws(() => build({ root: from, key, now: now + 30 * 86_400_000, roots }), /The delegated key ended/);
  assert.throws(() => build({ root: from, key, now }), /badDelegation/, "the roots of gallery.json never vouched for this one");
});

test("the command writes a folder, and leaves no old signature beside a new index", () => {
  const out = temporary(), keyFile = join(temporary(), "signing.json"), root = makeKey("gallery-root"), key = JSON.stringify(delegate(root));
  // A kit whose gallery.json names a root that the test has.
  const from = write({ ...example(), "gallery/gallery.json": { ...brand, rootKeys: [publicKey(root).toString("base64")] } }), copy = join(from, "tools/gallery/build.mjs");
  for (const folder of ["tools", "schema"]) cpSync(join(kit, folder), join(from, folder), { recursive: true });
  writeFileSync(keyFile, key, { mode: 0o600 });
  const run = (args, env = {}, tool = copy) => spawnSync(process.execPath, [tool, "--out", out, ...args], { encoding: "utf8", env: { ...process.env, GALLERY_KEY: "", ...env } });
  for (const signed of [run(["--key", keyFile]), run([], { GALLERY_KEY: key })]) {
    assert.equal(signed.status, 0, signed.stderr);
    assert.match(signed.stdout, /Signed, sequence \d+/);
    assert.equal(readFileSync(join(out, "index.json.sig")).length, 64);
  }
  const strange = run(["--key", keyFile], {}, tool);
  assert.ok(strange.status === 1 && /badDelegation/.test(strange.stderr), "the kit's own roots do not know this key");
  const unsigned = run([]);
  assert.match(unsigned.stdout, /Not signed/);
  assert.ok(!existsSync(join(out, "index.json.sig")) && !existsSync(join(out, "delegation.json")));
  assert.deepEqual(JSON.parse(readFileSync(join(out, "index.json"))).v, 1);
  const wrong = run([], { GALLERY_KEY: `${key.slice(0, -9)}` });
  assert.equal(wrong.status, 1);
  assert.equal(wrong.stderr.trim(), "This is not a key made by keys.mjs.");
  assert.equal(spawnSync(process.execPath, [tool]).status, 2);
});

test("everything in this repository builds", () => {
  const { index, catalogue } = build({ now });
  const own = folders(kit).map((folder) => readEntry(folder));
  assert.equal(index.plugins.length + index.layouts.length + index.themes.length, own.length);
  for (const item of catalogue.plugins) {
    assert.ok(item.previews.activities.length + item.previews.widgets.length > 0, `${item.id} has no preview`);
    assert.ok(item.categories[0] && item.readme && item.versions.length, item.id);
  }
  // The app draws an icon in its category's colour, so there two of ours differ by their symbols or not at all.
  const looks = catalogue.plugins.filter(({ id }) => id.startsWith(`${brand.namespace}.`)).map(({ icon, categories: [category] }) => `${category}: ${icon.symbol}`);
  assert.deepEqual(looks.filter((look, i) => looks.indexOf(look) !== i), []);
});

test("more permission is told in words, and less is no news", () => {
  const files = example(), read = () => permissions(readEntry(join(write(files), "plugins/kate.weather"))), old = read(), manifest = files["plugins/kate.weather/manifest.json"];
  manifest.network.allowedHosts.push("{settings.host}");
  Object.assign(manifest, { localNetwork: true, notifications: true, webhook: { verify: { scheme: "none" } }, oauth: { provider: "twitch", scopes: ["a"] } });
  manifest.secrets.push({ key: "extra", label: "Extra" });
  assert.deepEqual(widened(read(), old), ["Connect to a host you choose", "Use your local network", "Keep a secret: extra", "Sign in with Twitch", "Alert you", "Receive webhooks"]);
  assert.deepEqual(widened(old, read()), []);
});

test("a sign-in of the author's own is named by its sites, and moving one of them is asked again", () => {
  const files = example(), manifest = files["plugins/kate.weather/manifest.json"];
  const at = (page, token) => {
    manifest.oauth = { provider: "custom", clientId: "x", scopes: ["read"], authorizeUrl: `https://${page}/sign-in`, tokenUrl: `https://${token}/token` };
    const entry = readEntry(join(write(files), "plugins/kate.weather"));
    return { asked: permissions(entry), row: permissionRows(entry).find(({ id }) => id === "oauth").detail };
  };
  const good = at("good.example", "good.example"), page = at("evil.example", "good.example"), code = at("good.example", "evil.example");
  assert.deepEqual(good.asked.oauth, { provider: "custom", scopes: ["read"], authorizeHost: "good.example", tokenHost: "good.example" });
  assert.deepEqual([good, page, code].map(({ row }) => row), ["good.example", "evil.example, completed at good.example", "good.example, completed at evil.example"]);
  assert.deepEqual(widened(at("good.example", "good.example").asked, good.asked), []);
  assert.deepEqual(widened(page.asked, good.asked), ["Sign in at evil.example, completed at good.example"]);
  assert.deepEqual(widened(code.asked, good.asked), ["Sign in at good.example, completed at evil.example"]);
});
