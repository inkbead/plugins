# Templates

Three folders to start from. Each works as it is and needs no key, so the first card is on your screen before you change a line.

| Folder | Good for | You write |
|---|---|---|
| [`recipe`](recipe) | One address that answers with JSON | JSON, no code |
| [`js`](js) | Several requests, decisions, buttons, a sign-in | JavaScript |
| [`script`](script) | What only your Mac knows, such as its disk | A program in any language |

Take the first one that can do the job. A script runs as you with nothing to hold it back, so the plugin store takes none.

## From nothing to a card

```sh
inkbead new kate.weather --kind js
inkbead dev kate.weather
```

The card is in the island. Now open the folder in an editor and save a change: the plugin starts again by itself. Put your own name where it says `kate`, since the plugin store wants your GitHub name there.

What to change first:

- **recipe:** `source.url`, then the paths in `extract`. `$.stargazers_count` is the field of that name in the answer.
- **js:** the address in `get`, and the same host in `allowedHosts` of `manifest.json`. The app reaches no other. `inkbead.d.ts` tells your editor every field that a card or widget can have.
- **script:** anything that prints one JSON object on a line.

The folder `fixtures` holds the tests: `works.json` is what the service answers, `works.expected.json` what must come of it. `inkbead test kate.weather` runs your plugin against them, without the network.

The store draws your live activity from the same files, so you make no picture. Put invented names and numbers into them, and see [what the store shows](../docs/test-and-publish.md#what-the-store-shows) for which one comes first and what a `title` is for.

## What `new` replaces

In every file and file name of the copy:

| Here | There |
|---|---|
| `your-name` | the part before the dot, such as `kate` |
| `my-plugin` | the part after it, such as `weather` |
| `My plugin` | the same as a name, such as Weather |

`node --test templates/` checks that such a copy is fit for the plugin store. `js/inkbead.d.ts` is a copy of [`plugin-types/inkbead.d.ts`](../plugin-types/inkbead.d.ts), because a plugin holds no links. `node plugin-types/check.mjs` complains when the two differ.
