---
title: The eight templates
summary: What each kind of card looks like, with an example you can send.
section: Cards
order: 11
---

A template decides how a card is drawn. You rarely name one, because the fields decide. The first that fits wins:

| You send | It is drawn as |
|---|---|
| `layout` | [`custom`](#custom) |
| `timer` | [`timer`](#timer) |
| `score` | [`score`](#score) |
| `steps` | [`steps`](#steps) |
| `actions` with the state `needs_action` | [`approval`](#approval) |
| `history` | [`counter`](#counter) |
| `progress` | [`progress`](#progress) |
| Anything else | [`status`](#status) |

To send one of the examples below, put it into a file and run `inkbead push --body @card.json`.

## Progress

A headline and a bar. For anything with an end: an export, a download, a backup.

```json kind="activity"
{
  "title": "Export",
  "subtitle": "Holiday film",
  "detail": "3.4 of 5.3 GB",
  "progress": 0.64,
  "icon": "film",
  "tint": "blue"
}
```

Without a `value`, the percentage stands beside the notch.

## Status

An icon and one large word. For anything that is in one state after another: a deployment, a machine, a door.

```json kind="activity"
{
  "title": "Website",
  "status": "Building",
  "subtitle": "Fix the typo on the price page",
  "icon": "hammer",
  "tint": "yellow"
}
```

The large word is `status`. Without one, it follows the state, such as Done or Failed. So if a finished card is about a number, such as the price of a sale, send it as `status` too: a `value` alone is not seen there.

## Counter

A number with a chart of its past. For viewers, players, orders, temperatures.

```json kind="activity"
{
  "title": "Players online",
  "template": "counter",
  "value": "1,284",
  "subtitle": "Peak today 1,512",
  "history": [980, 1010, 1105, 1190, 1512, 1284],
  "icon": "gamecontroller.fill",
  "tint": "green"
}
```

Leave `history` out and the app keeps it for you, from one value to the next, for an hour. It can only do that when `value` is a number: `1,284` is one, `1.3K` is not.

## Steps

Dots joined by a line. For a parcel, an order, a pipeline.

```json kind="activity"
{
  "title": "Parcel",
  "subtitle": "Out for delivery",
  "steps": {
    "current": 3,
    "total": 4,
    "labels": ["Packed", "Sent", "On its way", "Here"]
  },
  "icon": "shippingbox"
}
```

There can be 2 to 8 steps. `labels` can be left out. If you give them, give one for each step, with at most 16 characters each.

## Approval

A question with one or two buttons. The app moves it to the front, opens the island, and shows `detail` in a box of its own, so that the user sees exactly what the answer is about.

```json kind="activity"
{
  "title": "Deploy",
  "subtitle": "Ship build 214 to production?",
  "detail": "git push origin main",
  "state": "needs_action",
  "actions": [
    { "id": "deny", "label": "Deny" },
    { "id": "allow", "label": "Allow once" }
  ]
}
```

Somebody has to listen for the answer. `inkbead ask` sends such a card and waits, and [Buttons and questions](buttons-and-questions.md) shows the other ways.

## Timer

A clock that runs by itself: you send it once.

```json kind="activity"
{
  "title": "Tea",
  "timer": { "ends_at": "2030-01-01T12:04:00Z" },
  "icon": "cup.and.saucer.fill",
  "tint": "brown"
}
```

`ends_at` counts down, and the card is done when it reaches zero. `started_at` in its place counts up. Send one of the two, with a time zone: `Z`, or an offset such as `+02:00`. `"paused": true` stops the clock.

The card gets the buttons Pause and Reset, and the app looks after them. `"actions": []` leaves them out.

## Score

Two sides and what they have. For a match, a poll, a race.

```json kind="activity"
{
  "title": "League",
  "subtitle": "Second half",
  "score": {
    "home": { "name": "Harbour", "score": 2, "tint": "red" },
    "away": { "name": "Hill", "score": 1, "tint": "cyan" },
    "clock": "67'"
  }
}
```

`name` has at most 12 characters and `clock` at most 10. `score` is a number or a text such as `"6-4"`. Each side can have an `icon`. If only the numbers matter, write `"home": 2, "away": 1`.

## Custom

A card you put together from blocks. For anything the other seven do not cover.

```json kind="activity"
{
  "title": "Studio",
  "layout": [
    { "type": "header", "icon": "dot.radiowaves.left.and.right", "text": "On air", "detail": "since 20:00" },
    { "type": "row", "items": [
      { "type": "stat", "label": "Viewers", "value": "312", "trend": "up" },
      { "type": "stat", "label": "Chat", "value": "48/min" }
    ] },
    { "type": "chart", "data": [120, 180, 240, 290, 312] }
  ],
  "tint": "purple"
}
```

[Layout blocks](layout-blocks.md) describes all of them.
