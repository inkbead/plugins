// Writes open/schema from source/. With --check it only says whether the files there are current.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { files } from "./source/index.mjs";

const folder = new URL("../../schema/", import.meta.url), isCheck = process.argv.includes("--check");
const stale = Object.entries(files()).filter(([name, text]) => !existsSync(new URL(name, folder)) || readFileSync(new URL(name, folder), "utf8") !== text);
if (!isCheck) for (const [name, text] of stale) writeFileSync(new URL(name, folder), text);
if (stale.length) console.log(`${isCheck ? "Not current, run node tools/schema/build.mjs" : "Written"}: ${stale.map(([name]) => name).join(", ")}`);
if (isCheck && stale.length) process.exitCode = 1;
