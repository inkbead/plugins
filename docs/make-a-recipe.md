---
title: Make a recipe
summary: One JSON file that asks a web address for data and shows it as a widget, a card or an alert. No code.
section: Plugins
order: 30
---

A recipe is the smallest plugin. It asks one address, picks values out of the JSON that comes back, and says what to show. The app does the rest: the schedule, the settings form, the keys and the drawing. If you need several requests or decisions, [make a JavaScript plugin](make-a-javascript-plugin.md).

You do not have to write that file. In the app, go to **Settings › Plugins** and press **New Recipe…**. Paste a web address, or the line with `curl` from the service's instructions, press **Test**, and click the values you want to see. **Add…** puts the recipe on your Mac, **Save as File…** gives you the file, and **Publish…** shows it as the plugin store will and asks for what is still missing. This page is for writing the file yourself.

## A whole one

This counts the open issues of a repository on GitHub, puts them on Home, and tells you when there are too many:

```json file="kate.issues/kate.issues.recipe.json" kind="recipe"
{
  "inkbead": "recipe",
  "v": 1,
  "id": "kate.issues",
  "name": "Open issues",
  "version": "1.0.0",
  "icon": "ladybug",
  "settings": [
    {"key": "owner", "label": "Owner", "type": "text", "default": "swiftlang", "required": true},
    {"key": "repository", "label": "Repository", "type": "text", "default": "swift", "required": true},
    {"key": "limit", "label": "Tell me above", "type": "number", "default": 8000}
  ],
  "source": {
    "url": "https://api.github.com/repos/{{settings.owner}}/{{settings.repository}}",
    "interval": 300
  },
  "extract": {
    "issues": {"path": "$.open_issues_count", "as": "number"}
  },
  "widget": {
    "size": "2x1",
    "layout": [{"type": "stat", "label": "Open issues", "value": "{{issues | number}}"}]
  },
  "rules": [
    {
      "when": "issues > settings.limit",
      "alert": {"title": "{{issues | number}} open issues", "body": "{{settings.repository}}"}
    }
  ]
}
```

Save it as `kate.issues.recipe.json` and drop it on **Settings › Plugins**. The sheet shows the hosts it contacts. Press **Install**, then **Add to Home** on its page.

For one of your own, `inkbead new kate.weather` makes a folder with a recipe that works, its tests and a page for the plugin store. [Test and publish](test-and-publish.md) goes on from there.

## The file

| Field | What it is |
|---|---|
| `inkbead`, `v` | Always `"recipe"` and `1` |
| `id` | Your name, a dot and the name of the recipe, in small letters, digits and hyphens. At most 64 characters |
| `name` | Up to 40 characters |
| `version` | Three numbers, such as `1.0.0` |
| `description`, `author`, `licence`, `homepage`, `category` | For the plugin store, which needs all but the `homepage`. [What goes into them](test-and-publish.md#send-it-to-the-plugin-store) |
| `icon` | An SF Symbol or one emoji. The plugin store takes no emoji |
| `minHostVersion` | The oldest version of the app that it works with |
| `settings`, `secrets` | [What the user enters](#settings-and-secrets) |
| `source` | [Where the data comes from](#the-source) |
| `openHosts` | Other hosts that its links may open |
| `extract` | [The values it takes from the answer](#the-values) |
| `widget` | [A widget on Home](#the-widget-and-the-card) |
| `activity` | [A card](#the-widget-and-the-card) |
| `rules` | [What happens when](#rules-and-alerts) |
| `$schema` | The path of [recipe.schema.json](../schema/recipe.schema.json), so that your editor completes the names |

It needs at least one of `widget`, `activity`, or a rule with an `alert` or a `push`.

## The source

| Name | What it is |
|---|---|
| `url` | Begins with `https://`. The host is written out, or is one setting of the type `host`, as in `https://{{settings.server}}/status` |
| `interval` | Seconds between two requests. 60 unless you say otherwise, 10 at least. The user can change it |
| `minInterval` | The shortest interval that the user may choose. It also holds when the app is started again. Until then **Refresh Now** shows the last answer, if the time in its `Expires` is still to come |
| `method` | `GET` unless you say otherwise, or `POST`, `PUT`, `PATCH`, `HEAD` |
| `headers`, `query` | An object of names and texts |
| `body` | JSON to send |
| `items` | The path of a list in the answer. There is then [a card for every entry](#a-card-for-every-entry) |
| `type` | `poll` unless you say otherwise, or [`webhook`](#from-a-webhook) |

A recipe reaches the internet only. For a device at home, write a [JavaScript plugin with `localNetwork`](make-a-javascript-plugin.md#the-manifest).

A secret goes into `headers`, `query` or `body`, never into the address: `"headers": {"Authorization": "Bearer {{secrets.token}}"}`.

## The values

Each name in `extract` is a path, or an object with the `path`, with `as` for `number`, `text` or `bool`, and with a `default` for when the value is missing. Without a default, a missing value counts as a failure, and the page of the recipe says which settings to check.

| Path | What it finds |
|---|---|
| `$.user.name` | A field in a field |
| `$['full name']` | A name with spaces or signs |
| `$.items[0]`, `$.items[-1]` | The first and the last entry |
| `$.items[?@.id == 'x'].price` | The first entry that fits, with `==`, `!=`, `>`, `>=`, `<` or `<=` |
| `$.items[*].price` | All of them, as a list for a chart |
| `$.items.length()` | How many there are |

## Texts with values

`{{issues}}` stands for a value in any text of the widget, the card and the rules. These names are known:

| Name | What it is |
|---|---|
| `issues` | A name from `extract` |
| `prev.issues`, `delta.issues` | What it was the last time, and how much it changed |
| `settings.limit` | A setting |
| `status` | The HTTP status, or 0 if nothing answered. A recipe that uses it also gets to handle errors. For all others an error is a failure |
| `headers.x-total` | A header of the answer |
| `item.id` | A field of the entry, with `items` |

A filter after a `|` makes a value fit to read. Several can follow each other. Numbers and times are written as the user's Mac writes them.

| Filter | Example | Gives |
|---|---|---|
| `number` | 12345.678 | 12,345.68 |
| `compact` | 12345.678 | 12.3K |
| `round:1` | 3.14159 | 3.1 |
| `percent` | 0.42 | 42% |
| `currency:USD` | 12345.678 | $12,345.68. In place of the code you can name a value that holds it |
| `sign` | 38 | +38 |
| `duration` | 4320 seconds | 1h 12m |
| `relative` | A time two hours ago | 2h ago |
| `time` | A time | 10:00 AM |
| `upper`, `lower` | Eur | EUR, eur |
| `truncate:8` | Kate Example | Kate Ex… |
| `default:none` | Nothing | none |

A time is text such as `2026-12-23T10:00:00Z`, or the seconds or milliseconds since 1970.

## The widget and the card

`widget` is [a widget](home-widgets.md#the-widget) and `activity` is [a card](activity.md), with `{{…}}` wherever you like. You may leave out `id` and `title`. Links must go to the host of the source or to one of the `openHosts`, and a button can only open a link.

`when` in the `activity` is a condition. The card is there while it is true, and goes away when it is not:

```json kind="recipe" part
{
  "activity": {
    "when": "issues > settings.limit",
    "title": "Open issues",
    "value": "{{issues | compact}}",
    "subtitle": "{{delta.issues | sign}} since the last look"
  }
}
```

For a chart, let the app remember a value. `window` is the time to show in seconds, from a minute to 30 days:

```json kind="recipe" part
{
  "widget": {
    "layout": [{"type": "chart", "data": {"from": "issues", "window": 86400}}]
  }
}
```

## A card for every entry

With `items` in the source, the recipe makes one card for each of the first 20 entries of that list. The `id` has to name something of the entry. When an entry is gone from the list, its card goes away:

```json kind="recipe" part
{
  "source": {"url": "https://api.example.com/matches", "items": "$.matches"},
  "activity": {
    "id": "match-{{item.id}}",
    "title": "{{item.home}} – {{item.away}}",
    "value": "{{item.score}}"
  }
}
```

## Rules and alerts

A rule has a condition in `when`, with `==`, `!=`, `>`, `>=`, `<`, `<=`, `and`, `or`, `not`, `+`, `-`, `*`, `/` and brackets. A missing value makes a comparison false.

| Name | What it does |
|---|---|
| `alert` | Opens the island with a `title` and a `body`, if the user allows alerts for this plugin. Also `sound`, and `priority`, which is `normal` or `high` |
| `push` | Shows another card, once |
| `set` | Changes fields of the widget and the card while the condition holds, such as `{"tint": "red"}`. A rule can change the layout only of a card that has one |
| `end` | With `true`, ends the card with a tick |
| `edge` | `rising` unless you say otherwise: `alert` and `push` happen once, when the condition becomes true. `level`: at every look while it is true |
| `cooldown` | The least number of seconds between two of them. 300 unless you say otherwise, up to 86400 |

There can be 20 rules, and a condition can have 500 characters.

## Settings and secrets

A setting has a `key`, a `label` and a `type`:

| Type | What the user gets |
|---|---|
| `text`, `number`, `url`, `duration` | A field to type in |
| `toggle` | A switch |
| `select` | A menu of the `options`: texts, or objects with `value` and `label` |
| `slider` | A slider from `min` to `max`, with `step` |
| `colour` | A colour |
| `host` | A server of the user's own on the internet, such as `cloud.example.com`, for the address of the source |
| `list` | Up to 50 texts |
| `info` | No field, only the `label`, the `help` and a link in `url` |

All of them take `help`, and most take `required`, `default`, `placeholder` and `pattern`, a regular expression for the whole text. `visibleIf` shows a field only while a condition holds, as in `"settings.card"`.

A secret has a `key`, a `label`, a `help` and `required`. It stays in the Keychain, is sent only where the recipe names it, and never shows up in the log. There can be 40 settings and 10 secrets.

## From a webhook

A service that posts its news needs no polling. The recipe then waits for a [webhook](webhooks.md#services-with-a-format-of-their-own), and `verify` says how the service signs it:

```json file="kate.orders/kate.orders.recipe.json" kind="recipe"
{
  "inkbead": "recipe",
  "v": 1,
  "id": "kate.orders",
  "name": "Orders",
  "version": "1.0.0",
  "secrets": [{"key": "signing", "label": "Signing secret", "required": true}],
  "source": {"type": "webhook", "verify": {"scheme": "shopify", "secret": "signing"}},
  "extract": {
    "order": "$.order_number",
    "total": {"path": "$.total_price", "as": "number"},
    "currency": "$.currency"
  },
  "activity": {
    "id": "order-{{order}}",
    "title": "New order",
    "value": "{{total | currency:currency}}",
    "subtitle": "Order {{order}}",
    "state": "done",
    "ttl": 30
  }
}
```

[Webhooks for plugins](make-a-javascript-plugin.md#webhooks) lists the schemes.

## Test it

A fixture is an answer of the service in a file, so that a recipe can be tested without the network. Make a folder `kate.issues`, put the recipe into it, and beside it this file as `fixtures/works.json`:

```json file="kate.issues/fixtures/works.json" kind="none"
{
  "now": "2026-12-23T12:00:00Z",
  "steps": [
    {"body": {"open_issues_count": 7990}},
    {"after": 300, "body": {"open_issues_count": 8012}}
  ]
}
```

This shows what comes of it, without the app and without the network:

```sh
inkbead dev kate.issues --simulate kate.issues/fixtures/works.json --once
```

```text
step 1: ok
  widget   main · Open issues
  asked    https://api.github.com/repos/swiftlang/swift
step 2: ok
  widget   main · Open issues
  alert    8,012 open issues · swift
  asked    https://api.github.com/repos/swiftlang/swift
```

The store draws the live activity from such files, so nobody makes a picture. A `title` beside `now`, such as `"title": "there are too many issues"`, says [when it looks like that](test-and-publish.md#what-the-store-shows).

[Test and publish](test-and-publish.md) shows how to make it a test, how to run the recipe in the app while you write it, and how others get it.
