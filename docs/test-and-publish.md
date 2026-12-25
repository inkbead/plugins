---
title: Test and publish
summary: Run a plugin while you write it, keep real answers of the service as tests, and send it to the plugin store.
section: Plugins
order: 33
---

A plugin that works today can fail tomorrow, when the service is down or sends a text where there was a number. So look at it on a good day and on a bad one, and then give it to others.

## Start one

```sh
inkbead new kate.weather
```

```text
Made kate.weather, which works as it is.
…
```

The folder holds a recipe with its tests, under the name that you gave. Put your own in place of `kate`. `--kind js` makes a JavaScript plugin, and `--kind script` a program of your own.

## Run it while you write

```sh skip="needs the app"
inkbead dev kate.weather
```

The app runs the plugin out of this folder, marked DEV, until you press Control-C. Each time you save a file, it starts again. If you have the same plugin installed, remove that one first. The terminal says what the plugin asked and what it shows, what it logged, and which line of which file has a mistake. If a setting or a key is missing, it says how to enter it. For a script the app asks you first, because a script runs as you.

`--webhook order.json` hands that file to the plugin as a webhook, after every save. The file is what the service sends, or a `webhook` as [in a fixture](#what-is-in-a-fixture), with its headers. It needs no signature here.

## Keep the answers

A fixture is a file with what the service answered. Next to it is one with what must come of it, so that everybody can test the plugin without the network and without an account:

```sh
inkbead test kate.weather
```

```text
ok    no-answer
ok    only-the-widget
ok    works
3 fixtures passed
```

| File | What is in it |
|---|---|
| `fixtures/works.json` | An ordinary day |
| `fixtures/works.expected.json` | The cards, widgets and alerts that come of it |
| `fixtures/no-answer.json` and its `expected` file | A bad day. The name is up to you |

`inkbead dev kate.weather --record` makes two such files from the next answer of the service. It takes your keys out, but your settings are in them, and so are the names that the service sent. Read both, and put invented ones in place of the real ones. Everybody can read these files.

The store draws your plugin from these files too, so [choose them with that in mind](#what-the-store-shows).

To see what comes of a fixture, without the app and without the network:

```sh
inkbead dev kate.weather --simulate kate.weather/fixtures/works.json --once
```

```text
step 1: ok
  card     swift · 70.8K · 70,765 stars on GitHub
  widget   main · swift
  asked    https://api.github.com/repos/swiftlang/swift
step 2: ok
…
```

Without `--once` it does so again at every save. `--json` prints all of it, which is what belongs into the `expected` file. When a test fails and the plugin is right, `inkbead test` prints the command that puts it there.

## What is in a fixture

This is the bad day of `kate.weather`:

```sh
cat kate.weather/fixtures/no-answer.json
```

```text
{
  "now": "2026-12-23T12:00:00Z",
  "settings": { "repository": "no-such-repository" },
  "steps": [
    { "status": 404, "body": { "message": "Not Found", "documentation_url": "https://docs.github.com/rest/repos/repos#get-a-repository", "status": "404" } },
    { "after": 300, "status": 0 }
  ]
}
```

| Key | What it is |
|---|---|
| `title` | When it looks like this, for [the store](#what-the-store-shows). You can leave it out |
| `now` | The time of the first step |
| `settings` | What the user entered. For the rest, the defaults of the plugin count |
| `steps` | One for each time that the plugin runs |
| `unverified` | If you wrote the answers by hand: why |
| `secrets`, `storage` | Only for JavaScript: invented values of the secrets, and what `ctx.storage` holds at the start |

A step of a recipe has the one answer: `status`, `headers` and `body`. The status 0 stands for no answer at all. `after` is the number of seconds since the step before.

A step of a JavaScript plugin has `responses`, one for each address, with `url`, `method`, `status`, `headers` and `body`. An answer that has an `error` such as `NetworkError` fails. So this is a step in which the service is down:

```json kind="none"
{"responses": [{"url": "https://api.github.com/repos/swiftlang/swift", "status": 503}]}
```

Other steps than a refresh look like this:

| Step | What it tests |
|---|---|
| `{"entry": "onAction", "argument": {"activity": "commit", "action": "hide"}}` | A press on the button `hide` |
| `{"entry": "onSettingsChanged", "argument": ["owner"]}` | A change of a setting |
| `{"webhook": {"headers": {…}, "body": "…"}}` | A webhook. [The signature](make-a-javascript-plugin.md#webhooks) has to be right, with the secret from `secrets` |

## What the store shows

You make no picture and upload none. The store draws the live activity from the fixtures, in the app and on the website, with the card in the island and the widget as they will look.

- **One good day is needed:** a step without a problem that shows the card, or a widget if the plugin has no card.
- **The best good day comes first:** one with a card and a widget, then a card alone, then a widget alone. Bad days come last. There are seven at most.
- **`title` ends the sentence "See it when …"**, as in `"title": "it passes 1,000 stars"`. It has up to 60 characters and no full stop. Without a title, people read the name of the file.
- **Your own pictures are drawn as in the app:** `plugin:cat.png` out of the plugin's folder, within [the same limits](make-a-javascript-plugin.md#pictures-of-its-own). A picture with a web address is never loaded there. The usual icon or the `alt` text stands in its place.
- **Everybody sees the samples,** so the names and numbers in them are invented.

A plugin that shows something else than its `expected` files say is refused. So is a fixture with a setting that the plugin does not have or that nobody could enter, and one in which time runs backwards.

## Look for mistakes

```sh
inkbead validate kate.weather
```

```text
kate.weather is fine.
```

Otherwise each mistake stands there with its file, its line and what to do about it, in the form that editors can follow: `kate.weather.recipe.json:6:14: error: version must be three numbers, such as 1.0.0`.

Then install the plugin as others will. Drop its folder on **Settings › Plugins**, and read the sheet as a stranger would: does every host make sense? **Check Connection** on its page asks the service once and says what came back. Look at the widget in each of its sizes.

## Send it to the plugin store

```sh
inkbead publish kate.weather --dry-run
```

```text
ok    no-answer
ok    only-the-widget
ok    works

It goes into recipes/kate.weather of the plugin store. People are asked to allow:
  Connect to        api.github.com
  Open links to     github.com

The store draws its pictures from these samples by itself; nobody uploads one. Inkbead shows you what people will see.

Nothing was sent. The pull request would say:
…
```

An `error` has to go before anybody can take the plugin. A `warning` is a question that a reviewer will ask.

The command stops when an address in the folder seems to hold a key or token, such as `?token=` with a long value, because what was public once stays public. Declare the key in [`secrets`](make-a-recipe.md#settings-and-secrets) and send `{{secrets.key}}` instead, so that everybody uses their own. If it is no key but, say, the id of a table, add `--not-a-key`.

Besides the plugin and its fixtures, the folder needs:

- **`README.md`**: what people see, what they enter and what it contacts. It becomes the plugin's page in the store.
- **`CHANGELOG.md`**: a heading for each version, such as `## 1.0.0`, and a line or two under it. The app shows them with an update.
- **Your name on GitHub** before the dot in the `id`. The folder is called like the `id`.
- **`author`** in the manifest: the same name.
- **`description`**: one sentence about what people see, of at most 200 characters.
- **`category`**: one of `Deliveries`, `Developer`, `Creators`, `Games`, `Sports`, `Finance`, `Business`, `Home` and `AI`.
- **`icon`**: an SF Symbol, such as `cloud.sun`, or a PNG or JPEG in the folder.
- **`licence`**: an open one. That is `MIT`, or another one with its text in the folder as `LICENSE`.
- **A good day and a bad day** in `fixtures`. Between them they show every widget, every alert and every `state` of a card that the plugin has. On the bad day the service is down or has no answer, as in [`no-answer.json`](#what-is-in-a-fixture). A plugin that only waits for a webhook needs no bad day.

Without `--dry-run` the command sends it: it opens a pull request from your account on GitHub, through GitHub's own command `gh`. If you do not have that, it prints the steps for doing it by hand.

Then a person reads every line and tries the plugin. When it is merged, every Mac knows it within a day. [CONTRIBUTING.md](../CONTRIBUTING.md) has the details, also for layouts and themes.

For a new version, raise `version`, add its heading to `CHANGELOG.md` and publish again. If the new version asks for more than the old one, such as another host, each user has to agree before they get it.

## Without the plugin store

Send somebody the folder, a zip of it, or the one file of a recipe. They drop it on **Settings › Plugins**, and the sheet says that nobody has reviewed it. Such a plugin gets no updates by itself. [Script plugins](script-plugins.md) can only be passed on like this.
