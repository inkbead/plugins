#!/usr/bin/env node
// Checks inkbead.d.ts against everything in the kit that uses it. Needs deno, which has the TypeScript compiler in it.
//   node plugin-types/check.mjs [folder of a plugin]...
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), kit = dirname(here), types = "inkbead.d.ts";
const given = process.argv.slice(2).map((folder) => resolve(folder));
const folders = given.length ? given : ["plugins", "templates"].flatMap((at) => readdirSync(join(kit, at)).map((name) => join(kit, at, name)));

// Nobody should find other types in a template than the ones checked here.
for (const folder of folders) {
  if (!existsSync(join(folder, types)) || readFileSync(join(folder, types)).equals(readFileSync(join(here, types)))) continue;
  console.error(`${folder}/${types} is not the one in ${here}. Copy that one over it.`);
  process.exitCode = 1;
}

const work = mkdtempSync(join(tmpdir(), "plugin-types-"));
try {
  // Laid out as in the kit, so that a plugin may name the types by their path here.
  mkdirSync(join(work, "plugin-types"));
  for (const file of [types, "examples.ts"]) copyFileSync(join(here, file), join(work, "plugin-types", file));
  // Only what a plugin has: the language itself, and what the types declare. Plugins are plain JavaScript, so a function may
  // leave out what its parameters are.
  writeFileSync(join(work, "deno.json"), JSON.stringify({ compilerOptions: { checkJs: true, strict: true, noImplicitAny: false, lib: ["esnext"] } }));

  const vectors = JSON.parse(readFileSync(join(kit, "conformance/vectors/activities.json"), "utf8")).valid.filter((vector) => !vector.warnings);
  writeFileSync(join(work, "plugin-types/vectors.ts"), `import type { ActivityInput } from "./${types}";\nexport const valid: ActivityInput[] = ${JSON.stringify(vectors.map((vector) => vector.activity), null, 2)};\n`);

  let count = 0;
  for (const [index, folder] of folders.entries()) {
    if (!existsSync(join(folder, "manifest.json"))) continue;
    count++;
    const text = readFileSync(join(folder, "manifest.json"), "utf8"), manifest = JSON.parse(text), at = join(work, "plugins", `${index}-${manifest.id}`);
    mkdirSync(at, { recursive: true });
    const type = manifest.type === "script" ? "ScriptManifest" : "Manifest";
    writeFileSync(join(at, "manifest.ts"), `import type { ${type} } from "../../plugin-types/${types}";\nexport const manifest: ${type} = ${text};\n`);
    if (manifest.type === "script") continue;
    for (const file of readdirSync(folder, { recursive: true })) {
      if (!file.endsWith(".js") && file !== types) continue;
      let code = readFileSync(join(folder, file), "utf8");
      // A plugin need not name its type in its own file, so it is named here.
      if (file === (manifest.entry ?? "main.js") && !/\.Plugin\} \*\/\s*export default/.test(code)) {
        code = code.replace(/^export default /m, `/** @type {import("../../plugin-types/${types}").Plugin} */\n$&`);
      }
      mkdirSync(dirname(join(at, file)), { recursive: true });
      writeFileSync(join(at, file), code);
    }
  }
  const run = spawnSync("deno", ["check", "--quiet", "."], { cwd: work, stdio: "inherit" });
  if (run.error) throw new Error("deno is not on this computer. It has the TypeScript compiler in it.");
  if (run.status) process.exitCode = 1;
  else console.log(`${count} plugins and ${vectors.length} shared examples fit the types.`);
} finally { rmSync(work, { recursive: true }); }
