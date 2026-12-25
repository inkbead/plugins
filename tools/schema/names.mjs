// The one place for names. After a change here, run build.mjs.
export const product = "Inkbead";
/** The command, the link scheme, the marker of a recipe file and the stem of the file extensions. */
export const name = "inkbead";
export const keyPrefix = "ink_";
export const hosts = { site: "inkbead.app", api: "api.inkbead.app", ingress: "in.inkbead.app" };
export const port = 47317;
export const extensions = { layout: `.${name}layout`, theme: `.${name}theme`, recipe: ".recipe.json" };
/** Where the site publishes `<file>.schema.json`. */
export const schemaUrl = (file) => `https://${hosts.site}/schema/${file}.v1.json`;
