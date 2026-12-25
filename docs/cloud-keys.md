---
title: Cloud keys and callbacks
summary: Send cards to your Macs from a server, change them, and hear which button was pressed.
section: Send
order: 25
---

A [webhook](webhooks.md) only sends cards. A key also changes, lists and ends them, reaches several Macs, and hears about presses. Keys need a free account. While **Settings › Cloud** has no part called **Account**, accounts are not open yet: use a webhook, which needs none.

## Get a key

1. On the Mac, open **Settings › Cloud** and choose **Link to Account…**. It shows six digits, which work once and for 10 minutes.
2. Sign in on the page it names and enter the digits. The Mac now belongs to your account.
3. Make a key there. It is shown once, so copy it to where your server keeps its secrets.

A key begins with `ink_live_`. One that begins with `ink_test_` draws on the preview in the dashboard and never reaches a Mac.

| Permission | Allows |
|---|---|
| Push | Send, change and end cards |
| Read | List the live cards of this key |
| Actions | Buttons, the stream of presses, and callbacks |

A new key has only Push. It reaches all your Macs unless you choose some, and it lasts until you revoke it unless you set a date. A mail tells you seven days before that date.

## Send, change and end

```sh
export INKBEAD_API_KEY="ink_live_…"

curl https://api.inkbead.app/activities \
  -H "Authorization: Bearer $INKBEAD_API_KEY" \
  --json '{"id": "export", "title": "Export", "progress": 0.4}'

curl -X PATCH https://api.inkbead.app/activities/export \
  -H "Authorization: Bearer $INKBEAD_API_KEY" \
  --json '{"progress": 0.9}'

curl -X DELETE https://api.inkbead.app/activities/export \
  -H "Authorization: Bearer $INKBEAD_API_KEY"
```

The [command](command-line.md#through-the-cloud) does the same with `--remote`, and a machine without the app has a [command of its own](remote-command.md).

These are the calls of the [local API](local-api.md) at another address, so the same code can speak to both. Three things differ:

- `device` in the body, or `?device=` in the address, names one Mac by its name in `GET /devices`. Without it, all of the key's Macs get the card.
- A card can be 8 KB, not 64 KB.
- The answer has `results`, one entry for each Mac.

```json kind="none"
{
  "id": "export",
  "title": "Export",
  "progress": 0.4,
  "results": [
    {"device": "studio", "status": "delivered"},
    {"device": "laptop", "status": "queued"}
  ]
}
```

| `status` | What happened |
|---|---|
| `delivered` | The Mac took it |
| `queued` | The Mac is away. The card waits for it, for 24 hours at most |
| `dropped` | The Mac is away and holds nothing |
| `failed` | The Mac refused it. `error` says why |

The answer is 200 if any Mac took the card and 202 if all of them are away.

## Ask from a server

The key needs Actions. This waits for the press and prints the `id` of the button:

```js tap="allow"
import { Inkbead } from "inkbead";

const inkbead = new Inkbead(process.env.INKBEAD_API_KEY);
const answer = await inkbead.ask({
  title: "Deploy",
  question: "Ship build 214?",
  detail: "142 tests passed",
});
console.log(answer ?? "no answer");
```

```text
allow
```

```python tap="allow"
import os
from inkbead import Inkbead

inkbead = Inkbead(os.environ["INKBEAD_API_KEY"])
answer = inkbead.ask("Deploy", "Ship build 214?", detail="142 tests passed")
print(answer or "no answer")
```

```text
allow
```

With no answer within two minutes the result is `null` or `None`.

## Listen to presses

`GET /events` is a stream like the [local one](local-api.md#events). It hears one Mac, so a key that reaches several needs `?device=`:

```sh exit="any"
curl -N --max-time 2 https://api.inkbead.app/events -H "Authorization: Bearer $INKBEAD_API_KEY"
```

```text
id: evt_…
event: hello
data: {"type":"hello","stream":"s_…","api":1,"event_id":"evt_…"}
…
```

After a break, send the last id you saw as `Last-Event-ID`. `hello` has one too, for a break before the first press. The relay keeps the last 100 events of a key for 24 hours.

An event `devices` says that the key may reach other Macs now, because you linked one or changed the key. Ask `GET /devices` again and open a stream for each new one. When a stream is refused with 403 and the `reason` is `device`, its Mac is gone and the others go on.

The [client libraries](client-libraries.md) do all of this for you.

## Callbacks

A callback is the other way round: Inkbead posts each press to an address of yours. Enter it at the key, which shows you a signing secret once. The address must be `https`, on port 443, and public.

```json kind="event"
{
  "type": "action",
  "activity": "deploy",
  "action": "allow",
  "event_id": "evt_5f0c",
  "at": "2026-03-14T09:26:53Z",
  "device": "studio"
}
```

`type` is `action` for a press, `dismiss` when the card was closed by hand, and `expired` when its time ran out. `at` is when that was, which can be long ago if the Mac was away. Check the signature before you believe any of it:

```js callback="8080"
import { createServer } from "node:http";
import { verifyCallback } from "inkbead";

createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  try {
    const event = await verifyCallback(request.headers, body, process.env.INKBEAD_CALLBACK_SECRET);
    console.log(event.action, "on", event.activity);
    response.writeHead(204).end();
  } catch {
    response.writeHead(401).end();
  }
}).listen(8080);
```

```python callback="8080"
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from inkbead import InkbeadError, verify_callback


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        try:
            event = verify_callback(self.headers, body, os.environ["INKBEAD_CALLBACK_SECRET"])
            print(event.get("action"), "on", event["activity"], flush=True)
            self.send_response(204)
        except InkbeadError:
            self.send_response(401)
        self.end_headers()


HTTPServer(("", 8080), Handler).serve_forever()
```

Without a library: join `webhook-id`, `webhook-timestamp` and the body as it came with dots, make an HMAC with SHA-256 over that, and compare it in base64 with the part of `webhook-signature` after `v1,`. The key is the secret without `whsec_`, read as base64. After a rotation the header holds two signatures with a space between them, and one match is enough. Refuse a timestamp more than five minutes away. This is the scheme of [Standard Webhooks](https://www.standardwebhooks.com), which has libraries for many languages.

Answer with any 2xx within 5 seconds. Otherwise Inkbead tries twice more within half a minute, so the same `event_id` can arrive twice. A callback that fails for 20 events in a row is switched off until you enter it again.

## When a key gets out

Rotate it: the old key works for another 24 hours, so that you have time to replace it, or stops at once if you say so. Revoking a key ends it for good. Keep keys on servers. In an app or a web page, everyone who has the page has the key.

## How many

A free account has 3 keys, 3 Macs and 10,000 requests a month. A key can make 60 requests a minute and have 10 live cards. Only sending, changing and ending count towards the month. [Limits and errors](limits-and-errors.md#cloud) has the rest.
