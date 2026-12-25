---
title: Local HTTP API
summary: Send cards from any program on this Mac, over a socket or over HTTP.
section: Send
order: 21
---

The app answers programs on its own Mac in two places. Both take the same requests.

| | Socket | HTTP |
|---|---|---|
| Address | `~/Library/Application Support/Inkbead/inkbead.sock` | `http://127.0.0.1:47317/api` |
| Credential | None. Only your own user can open it | `Authorization: Bearer` and a token from **Settings › API** |
| You are | The command line, together with `inkbead` | A sender of your own, one for each token |

Nothing else on your network can reach either. For another machine, use a [webhook](webhooks.md) or a [cloud key](cloud-keys.md).

## Send a card

```sh
export TOKEN="$(inkbead token show)"
curl http://127.0.0.1:47317/api/activities \
  -H "Authorization: Bearer $TOKEN" \
  --json '{"title": "Export", "progress": 0.64}'
```

```text
{"created_at":"…","id":"export","priority":"normal","progress":0.64,"sensitive":false,"source":{"id":"token:default","kind":"token","name":"Default token"},"state":"running","template":"progress","title":"Export","updated_at":"…","v":1,"warnings":[]}
```

The answer is the card as the app stored it. [The activity object](activity.md) lists the fields. Change and end it by its id:

```sh
curl -X PATCH http://127.0.0.1:47317/api/activities/export \
  -H "Authorization: Bearer $TOKEN" --json '{"progress": 0.9}'
curl -X DELETE http://127.0.0.1:47317/api/activities/export \
  -H "Authorization: Bearer $TOKEN"
```

Over the socket it is the same without the token. The name after `http://` does not matter there:

```sh
curl --unix-socket ~/Library/Application\ Support/Inkbead/inkbead.sock \
  http://localhost/api/activities --json '{"title": "Export", "progress": 0.64}'
```

## Requests

| Request | What it does |
|---|---|
| `POST /activities` | Shows a card, or replaces yours with the same `id` |
| `PATCH /activities/{id}` | Changes the fields you send. `null` takes one away |
| `DELETE /activities/{id}` | Ends it with a tick. `?state=failed` shows a cross, `?state=none` shows neither |
| `GET /activities` | Your live cards, the newest first |
| `GET /activities/{id}` | One of them |
| `GET /events` | Presses and endings, as they happen |
| `PUT /widgets/{id}` | Offers a widget for Home. [See below](#widgets) |
| `POST /hooks/{plugin}` | Hands a webhook to a plugin. [See below](#a-webhook-for-a-plugin) |
| `GET /sources` | You, as the app sees you: name, live cards, and whether the user muted you |
| `GET /health` | The version of the app, its templates, blocks and limits. Without a token, only that it is there |

You never see the cards of another sender. Give each program a token of its own, with `inkbead token create <name>` or in **Settings › API**, and the user can mute one or take it back without touching the others.

A `POST` or `PATCH` needs `Content-Type: application/json`, which `--json` of curl sends. These may be added:

| Addition | What it does |
|---|---|
| `?strict=1` | Refuses the card where it would otherwise only warn |
| `Idempotency-Key: <text>` | The same key within 10 minutes gives the first answer again, and nothing happens twice |
| `Inkbead-Hold: <stream>` | Ends the card when your program goes away. See below |

[The OpenAPI file](../schema/openapi.yaml) describes every request, and [Limits and errors](limits-and-errors.md) every refusal.

## Events

`GET /events` stays open and sends [Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events). Open it before you send a card with buttons.

```js tap="retry"
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";

const api = "http://127.0.0.1:47317/api";
const token = (await readFile(`${homedir()}/Library/Application Support/Inkbead/token`, "utf8")).trim();
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

const events = await fetch(`${api}/events?types=action`, { headers });
await fetch(`${api}/activities`, {
  method: "POST",
  headers,
  body: JSON.stringify({ title: "Build failed", state: "needs_action", actions: [{ id: "retry", label: "Retry" }] }),
});

for await (const text of events.body.pipeThrough(new TextDecoderStream())) {
  process.stdout.write(text);
  if (text.includes('"action":"retry"')) break;
}
```

```text
event: hello
data: {"api":1,"stream":"s_…","type":"hello"}

id: evt_…
event: action
data: {"action":"retry","activity":"build-failed","at":"…","event_id":"evt_…","type":"action"}
```

- `?activity=<id>` keeps to one card, and `?types=action,dismiss` to some types. [The types](buttons-and-questions.md#events) are `action`, `dismiss`, `expired` and `ended`.
- A line `: ping` comes every 30 seconds.
- If the connection breaks, open it again with the header `Last-Event-ID` and the last id you saw. The app keeps 100 events, for 10 minutes. If some are gone, an event `reset` says so.
- A token can have 8 streams open.

The [libraries](client-libraries.md) do all of this for you.

## A card that goes away with your program

A program that is killed cannot end its card. So open `/events`, take `stream` from the first event, `hello`, and send it with the card as `Inkbead-Hold`. When the stream has been closed for 10 seconds, the card leaves. `inkbead run` and `inkbead pipe` work like this.

## Widgets

A program can also offer a [widget](home-widgets.md#the-widget). It comes into the list of widgets, and the user places it on Home:

```sh
curl -X PUT http://127.0.0.1:47317/api/widgets/players \
  -H "Authorization: Bearer $TOKEN" \
  --json '{"title": "Players", "size": "2x1", "layout": [{"type": "stat", "label": "Players", "value": "412"}]}'
```

The same `id` again replaces it. `GET /widgets` lists yours, `GET /widgets/{id}` shows one, and `DELETE /widgets/{id}` takes it back. You can have ten. `inkbead widget set` does the same from the command line.

## A webhook for a plugin

`POST /hooks/{plugin}`, with the id of a plugin, hands it a JSON body and the headers as if they had come [through the cloud](webhooks.md), so you can try a webhook without one. The answer is `404` when no such plugin takes webhooks now, and `403` with the reason `signature` when the plugin checks a signature and this one is not right.

## Web pages

A request that comes from a web page is refused with `403`, whatever token it has, so that no page you visit can put cards on your island. The app tells it by the headers `Origin` and `Sec-Fetch-Site`, and refuses a `Host` that is not its own.

## The token

It is also in the file `~/Library/Application Support/Inkbead/token`, which only your user can read. `inkbead token rotate` makes a new one, and the old one works for another 24 hours. The port can be changed in **Settings › API**, where the server can also be turned off. The socket stays.
