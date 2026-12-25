---
title: Script plugins
summary: A program of your own that fills cards and widgets. It runs as you, and nothing limits it.
section: Plugins
order: 32
---

A script plugin is a folder with a program in it: a shell script, a Python script, or anything else that starts from a terminal. It can do what you can do there, such as start a service, read a file or ask a program that has no web address.

That is also why it is different from the other two kinds. Read [why they are different](#why-they-are-different) before you install one that somebody else wrote.

## A whole one

It looks every minute whether the database on this Mac is running. If not, it shows a card with a button that starts it.

```json file="kate.database/manifest.json" kind="manifest"
{
  "id": "kate.database",
  "name": "Database",
  "version": "1.0.0",
  "type": "script",
  "run": "./database.sh",
  "interval": 60,
  "settings": [
    {"key": "port", "label": "Port", "type": "number", "default": 5432},
    {"key": "service", "label": "Service", "type": "text", "default": "postgresql@17", "help": "The name that brew services list shows."}
  ]
}
```

```sh file="kate.database/database.sh"
#!/bin/sh
setting() { printf '%s' "$INKBEAD_SETTINGS_JSON" | plutil -extract "$1" raw -o - -; }

if [ "$INKBEAD_ACTION" = start ]; then
  if brew services start "$(setting service)"; then
    echo '{"end": "database", "state": "done", "value": "Started"}'
  else
    echo '{"end": "database", "state": "failed", "value": "Did not start"}'
  fi
elif nc -z 127.0.0.1 "$(setting port)" 2>/dev/null; then
  echo '{"end": "database"}'
else
  echo '{"id": "database", "template": "approval", "title": "Database", "subtitle": "It is not running", "state": "needs_action", "actions": [{"id": "start", "label": "Start"}]}'
fi
```

You can try all of it in a terminal, because the app does nothing else than start it with these variables. With a port where nobody answers, it prints the card:

```sh
INKBEAD_SETTINGS_JSON='{"port": 9}' sh kate.database/database.sh
```

```text
{"id": "database", "template": "approval", …
```

And this is what a press on **Start** does:

```sh
INKBEAD_ACTION=start INKBEAD_SETTINGS_JSON='{"service": "postgresql@17"}' sh kate.database/database.sh
```

```text
…
{"end": "database", "state": "done", "value": "Started"}
```

Then drop the folder on **Settings › Plugins**, read the sheet and press **Run as Me**. While you are still writing it, `inkbead dev kate.database` runs it out of your folder instead, and once more each time you save. `inkbead new kate.disk --kind script` makes another one to start from, with a widget.

## What it prints

Each line is one JSON object. The app takes it when the line ends.

| Line | What it does |
|---|---|
| `{"id": "…", "title": "…", …}` | Shows [a card](activity.md), or changes the one with the same `id` |
| `{"end": "…"}` | Takes a card away. With `"state": "done"` or `"failed"` and a `value` it says so first |
| `{"widget": {…}}` | Fills [a widget](home-widgets.md) that the manifest names |
| Anything else | Goes to the plugin's log. What it prints as an error goes there as a warning |

A card that has no `ttl` goes away when the script has not sent it again for three intervals. So a card does not stay for ever when the script is gone.

## What it gets

| Variable | What it holds |
|---|---|
| `INKBEAD_SETTINGS_JSON` | What the user entered, as one JSON object. `plutil` can read it, as above |
| `INKBEAD_SECRET_token` | The secret with the key `token`. Each one has its own variable |
| `INKBEAD_ACTION` | Only on a press: the `id` of the button |
| `INKBEAD_ACTIVITY`, `INKBEAD_WIDGET` | Only on a press: the card or the widget with the button |
| `INKBEAD_PLUGIN_ID`, `INKBEAD_PLUGIN_DIR` | Its own id, and the folder it runs in |

Besides these it gets `HOME`, `USER`, `SHELL`, `TMPDIR`, `LANG` and a `PATH` with the folders of macOS and Homebrew. What your shell sets up is not there, so write the whole path of a program that lives somewhere else. Nobody can type an answer: the input is empty.

The folder is a copy. The app writes it from the approved files before every start and removes it at the end. Keep files of your own somewhere else, for example in `~/Library/Caches/kate.database`.

[Settings and secrets](make-a-recipe.md#settings-and-secrets) are declared as in a recipe.

## How long it runs

| `streaming` | What happens |
|---|---|
| `false`, or left out | It runs every `interval` seconds: 10 at least, 60 unless you say otherwise. After 30 seconds it is stopped |
| `true` | It runs all the time. When it ends, it is started again at the next `interval`, and after a change of the settings at once |

When it ends or is stopped, everything it started and left running is stopped too. A press starts it once more beside that, with `INKBEAD_ACTION`.

An exit code other than 0 counts as a failure. After three in a row the plugin rests, [as for a JavaScript plugin](make-a-javascript-plugin.md#when-it-fails).

## Why they are different

A recipe and a JavaScript plugin run in a sandbox. They reach the hosts that their manifest names and nothing else, and the app can promise that to you. It can promise nothing about a script. A script reads your files, uses the network and starts other programs, exactly as if you had typed it into a terminal.

- **The plugin store takes no scripts.** You install one from a folder, and nobody has reviewed it.
- **The app asks you before the first run.** The sheet shows the file, its first lines and whether it was downloaded. Its button cannot be pressed in the first three seconds, nor with a key.
- **It asks again when a file has changed.** Until you agree, nothing runs. What runs is always what you approved. Only `inkbead dev`, which you start yourself for one folder, asks once and then takes each version that you save.
- **It gets none of the app's permissions.** If you gave Inkbead your calendar, the script does not have it, and macOS asks you about the script itself.

If all you need is an answer from the web, write a [recipe](make-a-recipe.md) or a [JavaScript plugin](make-a-javascript-plugin.md). Others can then install it without having to trust you with their Mac.
