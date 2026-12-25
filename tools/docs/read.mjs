// Reads the pages of docs/ and the files of snippets/ as lists of samples. The words after a fence's language say how the
// sample is checked; whoever draws the page takes the first word and leaves the rest.
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

export const kit = fileURLToPath(new URL("../..", import.meta.url));

/** `sh exit="10" stop` is the language `sh` with the options `{ exit: "10", stop: "" }`. */
function info(text) {
  const [, language, rest] = /^(\S*)(.*)$/.exec(text.trim());
  return { language, options: Object.fromEntries([...rest.matchAll(/([a-z]+)(?:="([^"]*)")?/g)].map(([, key, value = ""]) => [key, value])) };
}

/** The id that GitHub gives a heading. */
export const anchor = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");

export function readPage(text, name) {
  const page = { name, front: {}, samples: [], headings: [], links: [], spans: [], tables: [], prose: [] };
  const lines = text.split("\n");
  let start = 0;
  if (lines[0] === "---") {
    start = lines.indexOf("---", 1) + 1;
    for (const line of lines.slice(1, start - 1)) {
      const at = line.indexOf(":");
      page.front[line.slice(0, at)] = line.slice(at + 1).trim();
    }
  }
  let sample, table;
  lines.forEach((line, index) => {
    if (index < start) return;
    const at = `${name}:${index + 1}`;
    if (sample) {
      if (line !== "```") return void sample.code.push(line);
      page.samples.push({ ...sample, code: sample.code.join("\n") });
      sample = undefined;
      return;
    }
    if (line.startsWith("```")) return void (sample = { at, ...info(line.slice(3)), code: [] });
    if (line.startsWith("|")) {
      // A `\|` belongs to its cell.
      const cells = line.slice(1, line.lastIndexOf("|")).split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll("\\|", "|"));
      if (!table) page.tables.push((table = { at, head: cells, rows: [] }));
      else if (!cells.every((cell) => /^:?-+:?$/.test(cell))) table.rows.push(cells);
    } else table = undefined;
    const heading = /^(#+) (.*)$/.exec(line);
    if (heading) page.headings.push({ at, level: heading[1].length, text: heading[2], id: anchor(heading[2]) });
    const words = line.replace(/`([^`]+)`/g, (_, code) => (page.spans.push({ at, code: code.replaceAll("\\|", "|") }), ""));
    for (const [, href] of words.matchAll(/\]\(([^)\s]+)\)/g)) page.links.push({ at, href });
    page.prose.push({ at, text: words });
  });
  if (sample) throw new Error(`${sample.at}: the code block has no end`);
  return page;
}

const files = (folder, end) => readdirSync(join(kit, folder)).filter((name) => name.endsWith(end)).sort().map((name) => join(folder, name));
export const readPages = (paths = files("docs", ".md")) => paths.map((path) => readPage(readFileSync(join(kit, path), "utf8"), path));

/** A snippet's languages are samples as well; its `check` takes the place of the words after a fence. */
export const readSnippets = (paths = files("snippets", ".json")) => paths.map((path) => {
  const snippet = JSON.parse(readFileSync(join(kit, path), "utf8"));
  return {
    name: path, snippet, id: basename(path, ".json"),
    samples: [
      { at: `${path} card`, language: "json", options: { kind: "activity" }, code: JSON.stringify(snippet.card ?? {}) },
      ...(snippet.languages ?? []).map(({ language, code, check }, i) => ({ at: `${path} languages[${i}]`, language, options: info(`x ${check ?? ""}`).options, code })),
    ],
  };
});
