// Every file of open/schema.
import { activity, blocks, widget } from "./activity.mjs";
import { error, event, openapi } from "./api.mjs";
import { layout, profiles, theme } from "./home.mjs";
import { galleryIndex, killList, manifest, recipe } from "./plugins.mjs";

export const schemas = {
  activity, blocks, widget, event, error, manifest, recipe, layout, theme, profiles, "gallery-index": galleryIndex, "kill-list": killList,
};

const PLAIN = /^(?!(?:on|off|yes|no|true|false|null|y|n)$)[A-Za-z$][\w$-]*$/;
/** YAML of plain data: text in JSON's quotes, and longer text as it is. */
function yaml(value, spaces = "") {
  // The line break that follows any value is the last one of a text that ends in some.
  if (typeof value === "string" && value.includes("\n")) return `${value.endsWith("\n") ? "|+" : "|-"}\n${value.replace(/\n$/, "").split("\n").map((line) => line && spaces + line).join("\n")}`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const isList = Array.isArray(value), entries = Object.entries(value);
  if (!entries.length) return isList ? "[]" : "{}";
  return entries.map(([key, item]) => {
    const lead = isList ? "-" : `${PLAIN.test(key) ? key : JSON.stringify(key)}:`, inside = yaml(item, `${spaces}  `);
    const isBelow = !isList && item !== null && typeof item === "object" && Object.keys(item).length > 0;
    return isBelow ? `${lead}\n${spaces}  ${inside}` : `${lead} ${inside}`;
  }).join(`\n${spaces}`);
}

/** Every file by its name, as text. */
export const files = () => ({
  ...Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [`${name}.schema.json`, `${JSON.stringify(schema, null, 2)}\n`])),
  "openapi.yaml": `# Made by tools/schema/build.mjs. Change tools/schema/source/api.mjs.\n${yaml(openapi)}\n`,
});
