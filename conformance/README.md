# Conformance

What the app, the cloud and the libraries must all agree on.

| File | Holds |
|---|---|
| `cases/*.json` | Requests, one after the other, and what must come back. `targets` says who plays a case: the app over its `socket`, over `http` or by `url`, or the `cloud` |
| `vectors/activities.json` | Cards that are right or wrong, written by hand |
| `vectors/edges.json` | Small cards, widgets, manifests, recipes and files of Home that a program made by changing one thing, with the verdict on each |
| `vectors/folders.json` | Whole folders of a plugin and of a recipe, right or wrong, that `tools/gallery/check.mjs` and the app's `inkbead publish` must judge alike |
| `vectors/recipes.json` | Recipes and answers that a program made up, with what the app makes of them, and every filter, address and id with odd values. `tools/schema/recipe.mjs` must come to the same |
| `differences.yaml` | The limits of the app and the cloud, and the only ways in which the two may differ. `schema/openapi.yaml` prints it |

## Play them

```sh
INKBEAD_APP=<program> INKBEAD_CLOUD=<folder> node conformance/run.mjs [socket] [http] [cloud]
```

`INKBEAD_APP` is a debug build that runs the app's test mode, and `INKBEAD_CLOUD` the folder of the backend. It starts both, away from the app you use, and stops them at the end. Each answer is also held against `schema/openapi.yaml`.

The app's own tests play the `socket`, `http` and `url` cases. The tests of each library play what a library can express.

## Write a case

A step sends a `request` and says what to `expect`:

- `body` is what must be there at least. `null` means that the field must be absent, and a list must have the same length.
- `stream` opens `GET /events` under a name and waits for its `hello`. `read` takes the next events of that stream.
- `{{source}}`, `{{token}}`, `{{port}}`, `{{device}}`, `{{name.stream}}` and `{{name.last_event_id}}` are filled in.
- `scopes`, for the cloud, are the permissions of the key.

What only the cloud does goes into `cases/cloud.json`.

## Disputed

`disputed` in `vectors/edges.json` lists where the app, the cloud and `tools/schema/check.mjs` do not say the same today, who should change, and why. When one is settled, change its verdict there or move it up to `cases`.
