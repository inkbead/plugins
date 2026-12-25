// What the schema sources share. The keywords that are not JSON Schema 2020-12 are explained in open/schema/README.md.
import { schemaUrl } from "../names.mjs";

export const PALETTE = [
  "red", "orange", "yellow", "green", "mint", "teal", "cyan", "blue", "indigo", "purple", "pink", "brown", "gray", "grey",
  "white", "accent",
];

const BREAKS = "\\n\\v\\f\\r\\u0085\\u2028\\u2029";
export const ONE_LINE = `^[^${BREAKS}]*$`;
export const SIX_LINES = `^(?:[^${BREAKS}]*(?:\\r\\n|[${BREAKS}])){0,5}[^${BREAKS}]*$`;

/** A word in any case, because a schema's `pattern` has no flags. */
export const anyCase = (word) => word.replace(/[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`);

const LABEL = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
const PORT = "0*(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])";
/** `host` or `host:port`, with no scheme, path or wildcard. */
export const HOST = `(?:${LABEL}(?:\\.${LABEL})*|\\[[0-9A-Fa-f:.]*:[0-9A-Fa-f:.]*\\])(?::${PORT})?`;
export const HOST_HELP = "must be an exact host such as api.example.com, with no https://, path or wildcard";
// With a backslash or a name before the host one program reads another site there than the next.
export const HTTPS = "^(?:$|https://[^\\s/?#@\\\\]+(?:[/?#]|$))";
export const KEY = "^[A-Za-z][A-Za-z0-9_]{0,39}$";
export const SEMVER = "[0-9]{1,9}\\.[0-9]{1,9}\\.[0-9]{1,9}(?:-[A-Za-z0-9.-]+)?";
export const PLUGIN_ID = "[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+";
export const SIZE = "^(?:[1-9]|10)[x×][1-3]$";
export const DATE = "^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]|24:00:00)(?:\\.[0-9]+)?(?:[Zz]|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])$";

/** Left out and null mean the same, so an optional field also takes null. */
const kind = (type, required) => (required ? type : [type, "null"]);

export const text = (description, { required, max, spaces, pattern, message, ...more } = {}) => ({
  description,
  type: kind("string", required),
  ...(spaces && { "x-text": spaces }),
  ...(required && spaces && { minLength: 1 }),
  ...(max && { maxLength: max }),
  ...(pattern && { pattern, patternErrorMessage: message }),
  ...more,
});
/** Text of a plugin's own files: spaces around it are dropped, and blank counts as left out. */
export const word = (description, options = {}) => text(description, { spaces: "optional", max: 200, ...options });
export const line = (description, max, options) => text(description, { spaces: "clean", max, pattern: ONE_LINE, message: "must be one line", ...options });
export const number = (description, { required, min, max, ...more } = {}) => ({
  description, type: kind("number", required), ...(min !== undefined && { minimum: min }), ...(max !== undefined && { maximum: max }), ...more,
});
export const whole = (description, options = {}) => ({ ...number(description, options), type: kind("integer", options.required) });
export const flag = (description, more) => ({ description, type: ["boolean", "null"], ...more });
export const list = (description, items, { required, min, max, ...more } = {}) => ({
  description, type: kind("array", required), ...(min && { minItems: min }), ...(max && { maxItems: max }), items, ...more,
});
export const object = (description, properties, { required = [], optional, unknown, ...more } = {}) => ({
  description, type: kind("object", !optional), ...(required.length && { required }), properties, ...(unknown && { additionalProperties: unknown }), ...more,
});
export const ref = (name, more) => ({ ...more, $ref: `#/$defs/${name}` });

/** One of a fixed set; `values` maps each to what it means. */
export const choice = (description, values, { required, ...more } = {}) => ({
  description,
  enum: [...Object.keys(values), ...(required ? [] : [null])],
  enumDescriptions: [...Object.values(values), ...(required ? [] : ["Left out."])],
  ...more,
});
/** One of a set that may grow: an app that does not know a value says so with `code` and goes on. */
export const openChoice = (description, values, code, message, more) => {
  const { enum: known, enumDescriptions } = choice("", values);
  return {
    description,
    anyOf: [{ enum: known, enumDescriptions, errorMessage: message }, { type: "string", deprecationMessage: message, "x-code": code }],
    ...more,
  };
};

/** For a condition: the field is there and is not null. */
export const has = (name, schema = {}) => ({ required: [name], properties: { [name]: { not: { type: "null" }, ...schema } } });
/** For a consequence: the field must be left out. */
export const never = (names, errorMessage) => ({ properties: Object.fromEntries(names.map((name) => [name, { type: "null", errorMessage }])) });

export const UNKNOWN_FIELD = { deprecationMessage: "Not a known field: the app skips it.", "x-code": "unknown_field" };
export const EDITOR = { $schema: { description: "Address of this schema, for editors. The app does not use it.", type: "string" } };

export const root = (file, title, schema) => ({ $schema: "https://json-schema.org/draft/2020-12/schema", $id: schemaUrl(file), title, ...schema });
