#!/usr/bin/env node
// Runs the plugins that a pull request changes in the released app, on one of GitHub's Macs. The app does not have to be open for that, and nobody signed in.
//   node base/tools/gallery/app.mjs pr --base base
// Where the app comes from and who signed it stands in gallery/gallery.json beside this file, never in the one of the pull request.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { report, testInApp } from "./check.mjs";
import { Problem, brand, folders, readEntry } from "./read.mjs";
import { zip } from "./zip.mjs";

/** The plugins that are not in `base` as they are in `root`. What cannot be read at all is the other job's to say. */
export function changed(root, base) {
  const read = (folder, root) => { try { return readEntry(folder, root); } catch (error) { if (error instanceof Problem) return undefined; throw error; } };
  return folders(root).map((folder) => read(folder, root)).filter((entry) => entry?.kind === "plugins").filter((entry) => {
    const before = existsSync(join(base, entry.source)) && read(join(base, entry.source), base);
    return !before || !zip(entry.files).equals(zip(before.files));
  });
}

function must(command, ...args) {
  const run = spawnSync(command, args, { encoding: "utf8", timeout: 300_000 });
  if (run.status !== 0) throw new Error(`${command} ${args[0]}: ${run.stderr?.trim() || (run.error?.code ?? run.signal ?? run.status)}`);
}

/** The app out of a .dmg or a .zip, copied into `into`. */
export function unpack(file, into) {
  const from = join(into, "from"), app = join(into, "app");
  mkdirSync(from);
  if (file.endsWith(".dmg")) must("hdiutil", "attach", "-quiet", "-nobrowse", "-readonly", "-mountpoint", from, file);
  else must("ditto", "-x", "-k", file, from);
  try {
    const names = readdirSync(from).filter((name) => name.endsWith(".app"));
    if (names.length !== 1) throw new Error(`There is not one app in the download, but ${names.length}.`);
    must("ditto", join(from, names[0]), join(app, names[0]));
    return join(app, names[0]);
  } finally { if (file.endsWith(".dmg")) spawnSync("hdiutil", ["detach", "-quiet", "-force", from]); }
}

/** Throws unless all of the app is as this team signed it, with a certificate of Apple's for apps outside the App Store. */
export function verify(app, team) {
  if (!/^[A-Z0-9]{10}$/.test(team)) throw new Error("gallery/gallery.json: app.team has to be the ten letters and digits of the team that signs the app.");
  must("codesign", "--verify", "--deep", "--strict", `-R=anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = "${team}"`, app);
}

/** The findings of the app's command for one plugin. Here "it was not run" stops a merge: this job is there to run it. */
export function runIn(app, entry, home) {
  const found = testInApp(entry.folder, join(app, "Contents/Helpers", brand.cli), { PATH: "/usr/bin:/bin", HOME: home }).map(({ rule, message }) => ({ rule, level: "error", message: message.replaceAll(entry.folder, entry.source) }));
  return found.length ? found : [{ rule: "test", level: "note", message: "Ran in the released app, and shows what its fixtures say." }];
}

function main() {
  const { values: { base }, positionals: [root] } = parseArgs({ allowPositionals: true, options: { base: { type: "string" } } });
  if (!root || !base) {
    console.error("Usage: node tools/gallery/app.mjs <the repository after the change> --base <the one before it>");
    process.exitCode = 2;
    return;
  }
  const entries = changed(resolve(root), resolve(base)), { url, team } = brand.app;
  if (!entries.length) return console.log("Nothing to run: no plugin changed.");
  if (!url) {
    const text = "Nobody has run these plugins: there is no released app yet (gallery/gallery.json, app). The reviewer must try them.";
    console.log(`${process.env.GITHUB_ACTIONS ? "::warning title=test::" : ""}${text}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n**${text}**\n`);
    return;
  }
  if (!/^https:\/\/\S+\.(dmg|zip)$/.test(url)) throw new Error("gallery/gallery.json: app.url has to be an https address that ends in .dmg or .zip.");
  const place = mkdtempSync(join(realpathSync(tmpdir()), "app-")), file = join(place, url.endsWith(".dmg") ? "app.dmg" : "app.zip");
  try {
    must("curl", "--fail", "--silent", "--show-error", "--location", "--proto", "=https", "--proto-redir", "=https", "--max-time", "240", "--max-filesize", "500000000", "--output", file, url);
    const app = unpack(file, place);
    verify(app, team);
    for (const entry of entries) {
      const found = runIn(app, entry, place);
      report(entry.source, entry.source, found);
      if (found.some(({ level }) => level === "error")) process.exitCode = 1;
    }
  } finally { rmSync(place, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { main(); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
