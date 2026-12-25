---
title: URL scheme
summary: Show a card by opening an inkbead:// link, from any app that can open one.
section: Send
order: 22
---

Some apps cannot run a command or call an API, but they can open a link. This link shows a card:

```text
inkbead://push?title=Export&progress=0.64&icon=film
```

Your own scripts are better off with the [command](command-line.md): it needs no permission and answers with an error when something is wrong. A link cannot answer. Why one was refused is in the log of your Mac: open the Console app and search for `inkbead://`.

## Links

| Link | What it does |
|---|---|
| `inkbead://push?title=…` | Shows a card, or replaces the one with the same `id` |
| `inkbead://end?id=…` | Ends it. `&state=failed` shows a cross, `&state=none` neither tick nor cross |
| `inkbead://open` | Opens the island. `?tab=home` and `?tab=tray` open the other tabs |
| `inkbead://open?activity=…` | Brings a card to the front |
| `inkbead://open?history` | Opens the history |
| `inkbead://open?settings` | Opens Settings. `?settings=api` opens one pane |

## What a card can have

`push` takes these fields of [the activity object](activity.md) as they are: `id`, `title`, `subtitle`, `detail`, `value`, `template`, `status`, `icon`, `tint`, `state`, `priority`, `url`, `group`, `progress` and `ttl`. These are written differently:

| Parameter | Example |
|---|---|
| `steps` | `2/5` |
| `timer` | `90`, the seconds to count down |
| `score` | `2-1` |
| `sensitive` | `1` or `0` |
| `json` | A whole card as JSON, encoded as base64url. The other parameters win over it |

Encode every value: a space is `%20`, `&` is `%26`. A plus sign stays a plus sign. Parameters that the app does not know are skipped.

This makes such a link in JavaScript:

```js
const card = { title: "Export", subtitle: "Holiday film, 2 of 3", progress: 0.64 };
console.log(`inkbead://push?json=${Buffer.from(JSON.stringify(card)).toString("base64url")}`);
```

```text
inkbead://push?json=eyJ0aXRsZSI6IkV4cG9ydCIsInN1YnRpdGxlIjoiSG9saWRheSBmaWxtLCAyIG9mIDMiLCJwcm9ncmVzcyI6MC42NH0
```

## What the user is asked

Any app and any web page can open a link, so links may do less than everything else:

- The first link from an app makes Inkbead ask whether that app may show cards. The answer can be changed under **Settings › API › URL-scheme approvals**.
- For a browser, and for anything Inkbead cannot recognise, such as the command `open` in a script, it asks every time. These cannot end a card either.
- The question shows the card and waits for a minute at most, without getting in the way of what the user does. Links that come meanwhile are dropped.
- A card from a link has no buttons and asks no questions. Its `priority` is `normal` at most, and its `url` is an https address.
- It tints the closed island, but never opens it or makes a sound, until you turn on **Allow alerts** for that app under **Settings › Sources**.
- Pictures from the web are not loaded.
- An app has at most 5 cards, and one new card every 5 seconds.
