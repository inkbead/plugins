---
title: Quick start
summary: From a fresh install to a card beside the notch, in one minute.
section: Start
order: 1
---

Inkbead shows what is going on right now beside the notch of your Mac: a build, a backup, a parcel, a question that waits for your answer. Each of these is a **card**. Point at the notch and the island opens and shows all of them.

Cards come from plugins, from apps, and from you. This page makes one yourself.

## Install the command

Open **Settings › API**, find **Command line** and press **Install**. On a new Mac there is then a button **Copy Line** beside it: paste that line into Terminal once, so that it knows where the command is. Then open a new Terminal window:

```sh exit="any"
inkbead doctor
```

Every line should begin with `ok`. If one does not, [Troubleshooting](troubleshooting.md) says what to do.

## Show a card

```sh
inkbead push "Export" --progress 0.64
```

```text
export
```

The card is there, with 64% beside the notch. The answer is its id. Use it to change the card, or to end it:

```sh
inkbead update export --progress 0.9
inkbead end export
```

A card that ends shows a tick for four seconds and leaves.

## Show real work

Put `inkbead run --` in front of any command:

```sh
inkbead run -- npm test
```

The card says Running, then Done or Exit 1, and how long it took. Your terminal shows what it always shows, and the exit code is the command's own, so this fits into any script.

## Ask a question

```sh tap="allow"
inkbead ask "Deploy to production?" && ./deploy.sh
```

The island opens with two buttons, Deny and Allow once. The script goes on only when you press the second.

## Without the command

Anything that can send JSON can show a card. On the Mac itself no key is needed:

```sh
curl --unix-socket ~/Library/Application\ Support/Inkbead/inkbead.sock \
  http://localhost/api/activities --json '{"title": "Export", "progress": 0.64}'
```

## Where to go next

| You want to | Read |
|---|---|
| Know everything a card can show | [The activity object](activity.md), [The eight templates](templates.md) |
| Use it in scripts | [Command line](command-line.md) |
| Send from a server, a shop or a game | [Webhooks](webhooks.md) |
| Answer Claude Code or Codex in the notch | [Coding agents](coding-agents.md) |
| Follow a number on the web, without code | [Make a recipe](make-a-recipe.md) |
| Write a plugin | [Make a JavaScript plugin](make-a-javascript-plugin.md) |
| Arrange Home | [Layouts, themes and profiles](layouts-themes-profiles.md) |
