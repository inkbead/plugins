# Schemas

Every file that Inkbead reads, and everything its API takes and answers, as JSON Schema 2020-12.

| File | Describes |
|---|---|
| `manifest.schema.json` | `manifest.json` of a plugin |
| `recipe.schema.json` | `*.recipe.json`, a plugin without code |
| `activity.schema.json` | A card: what you push, and what a plugin returns |
| `widget.schema.json` | A widget on Home |
| `blocks.schema.json` | The layout inside a card or a widget |
| `event.schema.json` | What happened to a card, from `GET /events` or in a callback |
| `error.schema.json` | The body of every refusal |
| `layout.schema.json`, `theme.schema.json`, `profiles.schema.json` | `*.inkbeadlayout`, `*.inkbeadtheme` and `profiles.json` |
| `gallery-index.schema.json`, `kill-list.schema.json` | What the plugin store publishes: `index.json` and `flags/v1.json` |
| `openapi.yaml` | The API of the app and of the cloud, with their limits and differences. It points to the files beside it, so publish them together |

## In your editor

With these settings, VS Code explains each field, offers what fits, and marks mistakes while you type:

```json
"json.schemas": [
  { "fileMatch": ["manifest.json"], "url": "./schema/manifest.schema.json" },
  { "fileMatch": ["*.recipe.json"], "url": "./schema/recipe.schema.json" }
]
```

For a plugin in a folder of its own, let `url` point at your copy of this one.

## Check a file

```sh
node tools/schema/check.mjs recipes/inkbead.chess-com
node tools/schema/check.mjs --kind activity card.json
```

It needs Node 24 or newer and nothing else, and gives the verdict of the app. An error is refused. A warning is taken, but something is skipped or replaced. A hint is a likely slip that the app says nothing about. It exits with 1 when a file has an error.

- `--gallery` adds what the plugin store asks for.
- `--strict` turns warnings into errors.
- `--source cloud_key` checks a card as the cloud would.
- `--json` prints the findings for a program. In JavaScript, import `check` or `checkText` from the same file.

## With another validator

Any validator for 2020-12 can read the schemas. Two things it does not do as the app does:

- The app trims a text and then counts characters as people see them, so a flag is one. A validator that counts code points can refuse a text that just fits.
- Some rules have no words in JSON Schema, such as "this secret is declared" or "this link goes to a host you named". Those are marked for our own checker:

| Keyword | Means |
|---|---|
| `x-text` | How the text is cleaned before it is checked. `trim`: spaces at both ends go. `optional`: and a blank text counts as left out. `clean`: U+0000 goes too. `joined`: and line breaks become spaces |
| `x-rule` | The name of a rule in `tools/schema/rules.mjs` |
| `x-code` | Beside `deprecationMessage`: the code of the app's warning, or `hint` |

`errorMessage`, `patternErrorMessage`, `enumDescriptions` and `deprecationMessage` are the words that editors show.

## Change them

The files here are made. Change `tools/schema/source`, then:

```sh
node tools/schema/build.mjs
node --test tools/schema/test/*.test.mjs
```

The tests hold the schemas against [`conformance/vectors`](../conformance), where the verdicts of the app and the cloud are recorded.
