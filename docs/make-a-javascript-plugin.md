---
title: Make a JavaScript plugin
summary: A folder with a manifest and a script that fetches, decides, and answers buttons and webhooks, in a sandbox.
section: Plugins
order: 31
---

A JavaScript plugin can do what a [recipe](make-a-recipe.md) cannot: several requests, decisions, buttons, a sign-in. It runs in a sandbox, so it can reach the hosts that its manifest names and nothing else: no files, no clipboard, no other plugin.

## A whole one

It watches a repository on GitHub, shows the latest commit on Home, and puts up a card when there is a new one. `manifest.json` says what the plugin is and what it may do:

```json file="kate.commits/manifest.json" kind="manifest"
{
  "id": "kate.commits",
  "name": "Commits",
  "version": "1.0.0",
  "icon": "arrow.triangle.branch",
  "refresh": 300,
  "network": {"allowedHosts": ["api.github.com"], "openHosts": ["github.com"]},
  "widgets": [{"id": "latest", "name": "Latest commit", "sizes": ["2x1", "4x1"]}],
  "settings": [
    {"key": "owner", "label": "Owner", "type": "text", "default": "swiftlang", "required": true},
    {"key": "repository", "label": "Repository", "type": "text", "default": "swift", "required": true}
  ]
}
```

`main.js` holds the functions that the app calls:

```js file="kate.commits/main.js"
/** @type {import("./inkbead.d.ts").Plugin} */
export default {
  async refresh(ctx) {
    const { owner, repository } = ctx.settings;
    const response = await ctx.fetch(`https://api.github.com/repos/${owner}/${repository}/commits?per_page=1`);
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const [latest] = await response.json();
    const title = latest.commit.message.split("\n")[0].slice(0, 40);

    ctx.widget.set({
      id: "latest",
      title: "Latest commit",
      url: latest.html_url,
      layout: [{ type: "header", text: title, detail: latest.commit.author.name }],
    });

    const before = await ctx.storage.get("sha");
    await ctx.storage.set("sha", latest.sha);
    if (before && before !== latest.sha) {
      ctx.activity.set({ id: "commit", title, subtitle: `New in ${repository}`, state: "done", ttl: 30, url: latest.html_url });
    }
  },
};
```

Put both into a folder, copy [inkbead.d.ts](../plugin-types/inkbead.d.ts) beside them so that your editor knows every name, and drop the folder on **Settings › Plugins**. The sheet lists the hosts. Press **Install**, then **Add to Home** on its page. `inkbead new kate.commits --kind js` makes a folder to start from, with those names and tests in it, and `inkbead dev kate.commits` runs it while you write.

## The functions

| Function | Runs |
|---|---|
| `refresh(ctx)` | At the start, every `refresh` seconds, and after a change of the settings |
| `onAction(ctx, press)` | When somebody presses a button. `press` has the `action`, which is the id of the button, and the id of the `activity` or `widget` |
| `onWebhook(ctx, request)` | When a [webhook](#webhooks) comes in |
| `onSettingsChanged(ctx, keys)` | When the user saves settings. `refresh` follows by itself |

You write the ones you need. No variable lives on from one call to the next, so keep what you need in `ctx.storage`. One call runs at a time.

## What ctx can do

| Call | What it does |
|---|---|
| `ctx.fetch(url, options)` | Sends a request, as in a browser, with `method`, `headers`, `body` and a `timeout` in seconds. The answer has `status`, `ok`, `headers.get()`, `text()` and `json()` |
| `ctx.activity.set(card)` | Shows [a card](activity.md), or replaces the one with the same `id`. Always send the whole card |
| `ctx.activity.end(id, last)` | Takes a card away. With `{state: "done", value: "Sent"}` it says so first |
| `ctx.activity.list()` | The plugin's own cards |
| `ctx.widget.set(widget)` | Fills [a widget](home-widgets.md#the-widget) that the manifest names |
| `ctx.settings` | What the user entered, by key |
| `ctx.storage` | `get`, `set`, `delete` and `keys`, for JSON that stays on this Mac |
| `ctx.secrets` | `get(name)`, and `hmac(name, "sha256", text, "hex")`, which signs a text with a secret that your code never sees |
| `ctx.oauth` | `token()` and `status()` of the [sign-in](#sign-in) |
| `ctx.notify(alert)` | Opens the island with a `title` and a `body`, if the user allows it. Needs `notifications` in the manifest |
| `ctx.log(…)` | Writes to the plugin's log, like `console.log`. Also `ctx.log.warn` and `ctx.log.error` |

`ctx.fetch` answers a second request for the same address from its cache when the service says that nothing changed. It respects `Retry-After`. It refuses other hosts. It also refuses plain `http` and addresses in the user's network, unless the manifest sets [`localNetwork`](#the-manifest); then `http` works there too.

Apart from the language itself there are only `console`, `setTimeout` and `clearTimeout`. You can `import` other `.js` files of the folder. There is no `require`, no `eval`, no `URL` and no `crypto`.

A call that fails throws an Error with one of these names: `InvalidArgument`, `NotAllowed`, `HostNotAllowed`, `NetworkError`, `Timeout`, `TooLarge`, `AuthRequired`, `QuotaExceeded`, `LimitExceeded` or `Unavailable`. The calls that return nothing, such as `ctx.activity.set`, throw only `TooLarge`. What is wrong with a card is in the log.

## The manifest

| Field | What it is |
|---|---|
| `id` | Your name, a dot and the plugin's name, in small letters, digits and hyphens. At most 64 characters |
| `name` | Up to 40 characters |
| `version` | Three numbers, such as `1.0.0` |
| `description`, `author`, `licence`, `homepage`, `category` | For the plugin store, which needs all but the `homepage`. [What goes into them](test-and-publish.md#send-it-to-the-plugin-store) |
| `icon` | An SF Symbol, or a PNG or JPEG in the folder of at most 256 KB. One at the top of the folder also stands on cards without an icon of their own |
| `minHostVersion` | The oldest version of the app that it works with |
| `type` | `js` unless you say otherwise. `script` is for [script plugins](script-plugins.md), which also have `run`, `interval` and `streaming` |
| `entry` | The file with the functions. `main.js` unless you say otherwise |
| `refresh` | Seconds between two runs, 10 at least. 60 unless you say otherwise, and none for a plugin with a `webhook` |
| `minInterval` | The shortest interval that the user may choose. It also holds when the app is started again. Until then `ctx.fetch` gives the last answer of an address again, if the time in its `Expires` is still to come |
| `network` | `allowedHosts` for `ctx.fetch` and pictures, `openHosts` for links, 20 of each. Exact names without `https://` or a wildcard, with the port if it is not the usual one, such as `homeassistant.local:8123`. `{settings.server}` stands for a setting of the type `host`, and then `reasoning` has to tell the user why |
| `localNetwork` | `true` to reach devices in the user's own network. Needs a `reasoning` as well |
| `notifications` | `true` for `ctx.notify`, and for cards with `"priority": "high"` |
| `settings`, `secrets` | The form for the user, [as in a recipe](make-a-recipe.md#settings-and-secrets) |
| `widgets` | Up to ten widgets, each with an `id`, a `name` and its `sizes` |
| `oauth` | [A sign-in](#sign-in) |
| `webhook` | [How webhooks are signed](#webhooks) |
| `pollClass` | Tells the user how news arrives: `cloud_polling`, `cloud_push`, `local_polling` or `local_push` |
| `$schema` | The path of [manifest.schema.json](../schema/manifest.schema.json), for your editor |

The app shows what a plugin may do before it is installed, and asks again when a new version wants more.

## Secrets

Declare a secret, and the user gets a field for it. Its value goes to the Keychain and never into your code, if you write its name where it belongs:

```js skip="a part of a plugin"
const response = await ctx.fetch("https://api.example.com/v1/orders", {
  headers: { authorization: "Bearer {{secrets.token}}" },
});
```

This works in headers and behind the `?` of an address. The log shows a secret as a black bar, and every request it lists is without keys.

## Sign-in

For a service with accounts, the app does the sign-in, keeps the tokens in the Keychain and renews them. The plugin asks for a token when it needs one:

```json kind="manifest" part
{
  "network": {"allowedHosts": ["gitlab.com"]},
  "oauth": {
    "provider": "custom",
    "clientId": "the id of your app at GitLab",
    "scopes": ["read_api"],
    "authorizeUrl": "https://gitlab.com/oauth/authorize",
    "tokenUrl": "https://gitlab.com/oauth/token"
  }
}
```

```js skip="a part of a plugin"
const token = await ctx.oauth.token();
const response = await ctx.fetch(url, { headers: { authorization: `Bearer ${token}` } });
```

`provider` is `google`, `twitch`, `roblox`, or `custom` with an `authorizeUrl` and a `tokenUrl`. Of `custom` the app names the sites of both before it adds the plugin, and asks again when an update moves one. `clientId` is the one that the service gives you for an app of the kind desktop or public. A plugin has no place for a client secret, so the service must support PKCE, or a code to type in for Twitch. The app's own for Twitch serves the app's own plugin only, so yours needs one that you registered, or each person enters theirs. The store takes no plugin for Twitch yet ([why](../CONTRIBUTING.md#3-make-it-yours)). The address to come back to is `inkbead://oauth`, and for Google the app answers on `127.0.0.1`.

While nobody is signed in, `token()` throws `AuthRequired`, and the plugin's page shows the button to sign in.

## Webhooks

A plugin with a `webhook` hears from a service at once. This one shows the releases of a repository. The card has a button that takes it away:

```json file="kate.releases/manifest.json" kind="manifest"
{
  "id": "kate.releases",
  "name": "Releases",
  "version": "1.0.0",
  "network": {"openHosts": ["github.com"]},
  "secrets": [{"key": "signing", "label": "Webhook secret", "required": true}],
  "webhook": {"verify": {"scheme": "github", "secret": "signing"}}
}
```

```js file="kate.releases/main.js"
export default {
  onWebhook(ctx, request) {
    if (request.headers["x-github-event"] !== "release" || request.json?.action !== "published") return;
    const { release, repository } = request.json;
    ctx.activity.set({
      id: `release-${release.id}`,
      title: `${repository.name} ${release.tag_name}`.slice(0, 40),
      subtitle: "Released",
      icon: "shippingbox",
      url: release.html_url,
      actions: [{ id: "seen", label: "Seen" }],
    });
  },

  onAction(ctx, press) {
    ctx.activity.end(press.activity);
  },
};
```

The user turns on Inkbead Cloud, copies the web address from the plugin's page into the service, and enters the secret that the service signs with. The app checks the signature before your code runs, and drops a message that it has seen before.

| `scheme` | Who signs like this |
|---|---|
| `stripe`, `shopify`, `vercel`, `github` | These services |
| `standard` | Everybody who follows [Standard Webhooks](https://www.standardwebhooks.com) |
| `hmac` | Many others. Say with `header`, `algorithm` (`sha256`, `sha1` or `sha512`), `encoding` (`hex` or `base64`) and `prefix` where the signature is and how it is written |
| `none` | Nobody. Whoever knows the address can then send something, and `request.verified` is false |

Schemes that sign the time refuse a message that is more than five minutes off, or as many seconds as `tolerance` says. The `request` has `headers` in small letters, `query`, the `body` as text, and `json` if it is JSON. If the Mac was away, it arrives up to 24 hours later.

This is the fixture that tests both functions. The signature is the real one for the secret `example-secret`:

```json file="kate.releases/fixtures/works.json" kind="none"
{
  "now": "2026-12-23T12:00:00Z",
  "secrets": {"signing": "example-secret"},
  "steps": [
    {"webhook": {
      "id": "one",
      "headers": {
        "x-github-event": "release",
        "x-hub-signature-256": "sha256=fdfaf77899bb5064616bcfceb2c00d8fc27182042a1a7f06b7dc812383f4b4f0"
      },
      "body": "{\"action\":\"published\",\"release\":{\"id\":7,\"tag_name\":\"v1.4.0\",\"html_url\":\"https://github.com/kate/shop/releases/tag/v1.4.0\"},\"repository\":{\"name\":\"shop\"}}"
    }},
    {"after": 5, "entry": "onAction", "argument": {"activity": "release-7", "action": "seen"}}
  ]
}
```

```sh
inkbead dev kate.releases --simulate kate.releases/fixtures/works.json --once
```

```text
step 1: ok
  card     shop v1.4.0 · Released
step 2: ok
  ended    release-7
```

The store draws the live activity from such files, so nobody makes a picture. A `title` beside `now`, such as `"title": "there is a new release"`, says [when it looks like that](test-and-publish.md#what-the-store-shows).

[Test and publish](test-and-publish.md) has the rest.

## Pictures of its own

Put `cat.png` at the top of the plugin's folder and write `plugin:cat.png` as the `icon` of a card, a widget or a block, or as the `src` of an [image block](layout-blocks.md#image).

- It is a PNG or JPEG of at most 256 KB. What is in the file decides, not its name. SVG, PDF and GIF are not drawn.
- `plugin:cat-template.png`, with `-template` before the ending, is a shape: it takes the colour of the card, as a symbol does.
- Icons are drawn from 16 to 36 points wide, so 72 pixels are enough.
- For anything else the usual icon or the `alt` text stands there. `inkbead validate` and the console say why.
- A picture from the web works too, from the plugin's `allowedHosts`. [What holds for it](activity.md#pictures).

Do not put another company's logo in it without their leave.

## Limits

| What | Limit |
|---|---|
| Computing in one call | 50 ms. Waiting for an answer does not count |
| One call from start to end | 30 seconds |
| Memory | 32 MB |
| The folder | 1 MB in 200 files |
| A sound of its own, `plugin:ding.wav` | A wav, aiff, caf or m4a at the top of the folder, 3 seconds long at most. A longer one is not cut: it never plays. For it and for anything else the alert sound plays, and the console says why |
| A picture of its own, `plugin:cat.png` | A PNG or JPEG of at most 256 KB at the top of the folder |
| A picture from the web | A PNG or JPEG of at most 1 MB on one of the `allowedHosts` |
| Requests | 4 at a time, 10 seconds each, 3 redirects, 256 KB sent, 1 MB received |
| `ctx.storage` | 1 MB |
| Cards | 20 live at a time |
| `ctx.notify` | 6 in an hour |
| The log | The last 500 lines, 4,000 characters each |

## When it fails

- A service that does not answer or answers with an error: throw, and the app doubles the interval each time, up to 30 minutes, until it works again.
- An answer 401 or 403 to a plugin with a secret or a sign-in: the app stops asking, and the plugin's page says **Check key** or **Sign in**.
- A mistake in your code, or a call that takes too long: after three in a row the plugin rests for a minute, then for 5 and for 30. After that it stays paused until the user tries again. If this begins within ten minutes of an update, the version before comes back.

The page of a plugin has a **Log** with its messages and the sites it asked.
