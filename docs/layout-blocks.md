---
title: Layout blocks
summary: The fourteen blocks for cards and Home widgets that you draw yourself.
section: Cards
order: 12
---

A `layout` is a list of blocks, drawn from top to bottom. The card template [custom](templates.md#custom) and [Home widgets](home-widgets.md) use the same blocks. You say what a block means, and the app chooses type, spacing and colours, so that your card fits the theme the user picked.

```json kind="blocks"
[
  { "type": "header", "icon": "video.fill", "text": "Live for 1h 12m" },
  { "type": "row", "items": [
    { "type": "stat", "label": "Viewers", "value": "412" },
    { "type": "stat", "label": "Followers", "value": "+38", "trend": "up" }
  ] }
]
```

- A layout has at most 12 blocks from top to bottom, and 24 with those inside rows.
- A card draws up to 240 points of blocks. The first block that no longer fits, and all after it, are left out. The card says that there is more, but the sender gets no warning.
- A block whose type the app does not know gives a warning, not an error. The app draws its `fallback` in place of it, or nothing.

Every block may have these fields:

| Field | What it is |
|---|---|
| `type` | Which block it is |
| `key` | Any name of your own. A block with the same key in every update moves smoothly to its new place |
| `tint` | Its colour, in place of the card's |
| `fallback` | Text for an app that is too old to know the block |

## header

An icon with a headline and a quieter line.

| Field | What it is | Limit |
|---|---|---|
| `text` | The headline | 60 characters. Required |
| `detail` | The quieter line | 80 characters |
| `icon` | As in [the card](activity.md#how-it-looks) | |

## text

A paragraph.

| Field | What it is | Limit |
|---|---|---|
| `text` | The words | 280 characters. Required |
| `style` | `body`, `caption`, `title` or `mono`. `body` unless you say otherwise | |
| `lines` | Most lines to draw. 2 unless you say otherwise | 1 to 4 |

```json kind="blocks"
[
  { "type": "text", "style": "title", "text": "3 of 212 tests failed" },
  { "type": "text", "style": "mono", "lines": 3, "text": "cart.test.js: adds the tax\nlogin.test.js: keeps the session\nprices.test.js: rounds to cents" }
]
```

## stat

One number with a small label.

| Field | What it is | Limit |
|---|---|---|
| `value` | The number, as text | 12 characters. Required |
| `label` | What the number is | 24 characters |
| `trend` | A small arrow: `up`, `down` or `flat` | |

## row

Two or three blocks side by side, equally wide.

| Field | What it is | Limit |
|---|---|---|
| `items` | The blocks, from left to right. All but `row`, `header`, `chart`, `steps` and `buttons` | 2 or 3. Required |

## progress

A bar.

| Field | What it is | Limit |
|---|---|---|
| `value` | How full it is. Left out, it is a dotted track that does not move | 0 to 1 |
| `label` | Words above the bar | |

## chart

A small chart.

| Field | What it is | Limit |
|---|---|---|
| `data` | The numbers, oldest first | 120. Required |
| `kind` | `line` or `bar`. `line` unless you say otherwise | |
| `min` | The number at the bottom edge. The smallest one unless you say otherwise. For bars take 0, or the smallest has no height | |
| `max` | The number at the top edge. The largest one unless you say otherwise | |

```json kind="blocks"
[
  { "type": "progress", "label": "Goal of 500 orders", "value": 0.62 },
  { "type": "chart", "kind": "bar", "min": 0, "data": [31, 42, 38, 51, 47, 64, 37] }
]
```

## steps

Dots joined by a line, filled up to the current one.

| Field | What it is | Limit |
|---|---|---|
| `current` | How many steps are done | 0 to `total`. Required |
| `total` | How many there are | 2 to 8. Required |
| `labels` | One short name for each step | 16 characters each |

## gauge

A round meter.

| Field | What it is | Limit |
|---|---|---|
| `value` | How full it is | 0 to 1. Required |
| `text` | Text in the middle, such as 72% | 6 characters |
| `label` | What it measures | |
| `style` | `ring` or `arc`. `ring` unless you say otherwise | |

## list

Lines with an icon, a title and a value.

| Field | What it is | Limit |
|---|---|---|
| `items` | The lines | 6. Required |
| `items[].title` | What the line is about | 40 characters. Required |
| `items[].value` | What stands at the right | 12 characters |
| `items[].icon`, `items[].tint` | As in [the card](activity.md#how-it-looks) | |
| `max_rows` | Most lines to draw | |

```json kind="blocks"
[
  { "type": "row", "items": [
    { "type": "gauge", "value": 0.72, "text": "72%", "label": "Disk" },
    { "type": "gauge", "style": "arc", "value": 0.31, "text": "31%", "label": "Memory", "tint": "green" }
  ] },
  { "type": "list", "items": [
    { "icon": "externaldrive", "title": "Archive", "value": "1.8 TB" },
    { "icon": "externaldrive.badge.exclamationmark", "title": "Projects", "value": "12 GB", "tint": "red" }
  ] }
]
```

## badge

A word or an icon in a small coloured shape.

| Field | What it is | Limit |
|---|---|---|
| `text` | The word | 16 characters |
| `icon` | As in [the card](activity.md#how-it-looks) | |
| `style` | `soft` or `filled`. `soft` unless you say otherwise | |

## image

A picture.

| Field | What it is | Limit |
|---|---|---|
| `src` | The https address of a PNG or JPEG, `file://` and a path if you send from this Mac, or `plugin:name.png` in a plugin. [Who may send which](activity.md#pictures) | 2,048 characters. Required |
| `size` | `small`, `medium` or `large`: 32, 56 or 96 points high. `medium` unless you say otherwise | |
| `shape` | `square`, `rounded` or `circle`. `rounded` unless you say otherwise | |
| `alt` | What it shows, for VoiceOver, and in its place until it is there and when it cannot be loaded | |

## spacer and divider

A `spacer` is empty space, and a `divider` a thin line, which stands upright inside a row.

| Field | What it is | Limit |
|---|---|---|
| `size` | Of a spacer: `s`, `m` or `l`, which is 4, 8 or 16 points. `m` unless you say otherwise | |

```json kind="blocks"
[
  { "type": "row", "items": [
    { "type": "image", "src": "https://example.com/cover.png", "size": "small", "alt": "Cover of the album" },
    { "type": "divider" },
    { "type": "badge", "icon": "checkmark", "text": "Mastered", "style": "filled", "tint": "green" }
  ] },
  { "type": "spacer", "size": "s" },
  { "type": "steps", "current": 2, "total": 3, "labels": ["Mix", "Master", "Release"] }
]
```

## buttons

Up to two buttons. They are the last block, and you send either them or `actions`, not both. [Buttons and questions](buttons-and-questions.md) says who hears a press.

| Field | What it is | Limit |
|---|---|---|
| `items` | The buttons | 2. Required |

## While the user is presenting

This is for a card with `"sensitive": true`. While presenting, the title, the `value` and "Hidden while presenting" stay; the blocks are left out.
