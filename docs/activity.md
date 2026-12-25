---
title: The activity object
summary: Every field of a card, how long it stays, and when it opens the island.
section: Cards
order: 10
---

A card is described by a JSON object, which the API calls an **activity**. The command, the local API, the libraries, webhooks and plugins all take the same one. Only `title` is required.

```json kind="activity"
{
  "id": "export",
  "title": "Export",
  "subtitle": "Holiday film",
  "detail": "holiday.mov",
  "value": "64%",
  "progress": 0.64,
  "icon": "film",
  "tint": "blue",
  "url": "https://example.com/exports/42"
}
```

Closed, the island shows the icon on one side of the notch and the value on the other. Open, it shows the whole card.

## What it says

| Field | What it is | Limit |
|---|---|---|
| `title` | What is going on, such as Export or Deploy | One line, 40 characters |
| `subtitle` | The headline of the open card. A line break becomes a space | 200 characters |
| `detail` | A line in a fixed-width font, such as a file name. In a question: exactly what the answer is about | 500 characters, 6 lines |
| `value` | What stands beside the notch, such as 64% or $48 | One line, 16 characters, of which about 7 fit |
| `status` | A short word at the top right, such as Uploading. Left out, it follows `state` | One line, 16 characters |
| `progress` | How far along it is, from 0 to 1. Draws a bar | A number outside is refused |
| `history` | Recent numbers, oldest first. Draws a small chart | 120 numbers |
| `steps` | Progress in whole steps. See [Steps](templates.md#steps) | 2 to 8 steps |
| `timer` | A clock that runs by itself. See [Timer](templates.md#timer) | |
| `score` | Two sides and their scores. See [Score](templates.md#score) | |
| `layout` | A card that you draw yourself. See [Layout blocks](layout-blocks.md) | 12 blocks |

## How it looks

| Field | What it is | Limit |
|---|---|---|
| `template` | One of [eight](templates.md). Left out, the other fields decide | |
| `icon` | The name of an [SF Symbol](https://developer.apple.com/sf-symbols/) such as `film`, one emoji, or [a picture](#pictures) | 2,048 characters |
| `tint` | `red`, `orange`, `yellow`, `green`, `mint`, `teal`, `cyan`, `blue`, `indigo`, `purple`, `pink`, `brown`, `gray`, `grey`, `white`, `accent`, or a colour such as `#FF7A00` | |
| `group` | Your cards with the same group stay together. Three or more become one row, which opens on a click | 32 letters, digits and `.` `_` `:` `-` |

## Pictures

An `icon`, and the `src` of an [image block](layout-blocks.md#image), can be a picture. It is a PNG or a JPEG.

| Written as | Who may send it | At most |
|---|---|---|
| `https://example.com/cat.png` | Every sender but a [link](url-scheme.md). A plugin and a recipe only from the hosts that the user agreed to. A cloud key or a webhook only after the user has turned on **Load remote images** for it in **Settings › Sources**, and then 4 different addresses from the start of a card to its end | 1 MB |
| `plugin:cat.png` | A [JavaScript plugin](make-a-javascript-plugin.md#pictures-of-its-own), out of its own folder | 256 KB |
| `file:///Users/you/cat.png` | Senders on this Mac | |

A picture from the web is asked for once, when it can be seen, and again after ten minutes if it did not come. Until it is there, and where it may not or cannot come, the usual icon of the [template](templates.md) stands in its place, or the `alt` of an image block. If a rule keeps it out, the answer has the warning `image_skipped`. More than 40 megapixels are never drawn, nor a file that is much work to unpack: a PNG of more than 16 megapixels that is interlaced or has a palette, and a JPEG in more than 100 passes.

The server that has the picture learns that this Mac asked, its internet address, and the name and version of the app. [How to turn that off](privacy-and-permissions.md#pictures-from-the-web).

## What it does

| Field | What it is | Limit |
|---|---|---|
| `id` | Names the card. Left out, it is made from the title: Export video becomes `export-video` | 64 letters, digits and `.` `_` `:` `-`, the first a letter or digit |
| `state` | `running`, `needs_action`, `done` or `failed`. `running` unless you say otherwise | |
| `priority` | `low`, `normal` or `high`: how much it may interrupt. `normal` unless you say otherwise. `inkbead push` says `high` when it prints to a terminal | |
| `actions` | Buttons. See [Buttons and questions](buttons-and-questions.md) | 2 |
| `url` | Opens when the card is clicked | 2,048 characters |
| `ttl` | Seconds until the card ends by itself, counted from your last update | 1 to 604,800, which is 7 days |
| `sound` | `default`, `none`, `chime`, `ping`, `pop`, `knock`, `success` or `failure`. A [JavaScript plugin](make-a-javascript-plugin.md) can also name a sound in its folder, 3 seconds long at most: `plugin:ding.wav`. It plays only when the user allows a sound at all | |
| `sensitive` | `true` keeps the text off the screen while the user is presenting, and shows a dot in place of the value beside the notch. `true` for a question unless you say otherwise | |
| `device` | From a [cloud key](cloud-keys.md) only: which Mac shows the card | |
| `v` | The version of this format, `1` | |

The app adds `source`, `created_at` and `updated_at` to what it returns, and skips them in what you send.

`url` always takes an https address. Senders on this Mac may also use `http`, `file` and `mailto`, and other kinds of link once the user adds them under **Settings › Sources**.

## Send, change, end

Sending the same `id` again replaces the whole card. An update changes only the fields it names, and `null` takes a field away.

```sh
inkbead push "Backup" --progress 0.2 --subtitle "0.3 of 1.5 GB"
inkbead update backup --progress 0.8 --subtitle "1.2 of 1.5 GB"
inkbead end backup
```

The answer to a push is the card as the app stored it, with `warnings` for whatever it had to skip, such as a field it does not know. A field that breaks a limit refuses the whole card, so nothing is cut off behind your back. [Limits and errors](limits-and-errors.md) lists both.

## How long a card stays

| What happens | Then |
|---|---|
| You end it, or send `done` or `failed` | It shows a tick or a cross for 4 seconds. The user can choose 0 to 30. A `ttl` in the same request, up to 300, wins |
| Its `ttl` runs out | It leaves. A question without a `ttl` waits 600 seconds |
| You send nothing for 30 minutes | It stays, dimmed, and says when you last sent something |
| The user dismisses it | It is gone. What you send with this `id` is kept but not shown, and the answer says `"suppressed": true`, until 15 minutes pass without an update or you end it |
| The user pins it | It stays for a day after it ends |

When a card ends, its `status` goes and `done` fills its progress and its steps, unless you send your own with the end; `failed` leaves them where they were.

Finished cards are listed in the menu bar window, for as long as the user keeps a history.

## When it opens the island

| `priority` | `needs_action` | `failed` | New, or `done` |
|---|---|---|---|
| `low` | Tints the closed island | Nothing | Nothing |
| `normal` | Opens it for a moment | Tints it | Nothing |
| `high` | Opens it, with a sound | Opens it, with a sound | Opens it |

That is the most a card can do. The user decides what may open the island, whether anything makes a sound, and when quiet hours begin, and can mute each sender. While the island stands open by itself, the next card that may open it takes the front. A question on show stays there, and other cards line up below it. One card opens the island at most every 30 seconds for the same news, and one sender 6 times a minute and 20 times an hour.
