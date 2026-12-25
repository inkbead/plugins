---
title: Limits and errors
summary: Every error code and warning with what to do about it, and every number.
section: The app
order: 55
---

The Mac and the cloud refuse a card in the same way: with a status from 400 up, and one JSON object.

```sh
curl -s --unix-socket ~/Library/Application\ Support/Inkbead/inkbead.sock \
  http://localhost/api/activities --json '{"title": "A title that is much longer than forty characters"}'
```

```text
{"error":{"code":"invalid_field","field":"title","limit":40,"message":"title is at most 40 characters"}}
```

| In `error` | What it is |
|---|---|
| `code` | One of the words below, for your program |
| `message` | The same in a sentence, for you. It can change |
| `field` | Which field is wrong, such as `actions[1].label` |
| `limit` | The most that is allowed |
| `reason` | With `forbidden`: why |
| `errors` | If several fields are wrong: all of them, each with its `code`, `field` and `message` |

The `inkbead` command prints the message and the code, and ends with a [number](command-line.md#exit-codes) for each kind.

## Codes

| Status | `code` | What happened | What to do |
|---|---|---|---|
| 400 | `invalid_json` | The body is not a JSON object | Look for a quote or a comma |
| 401 | `unauthorised` | The token, key or address is missing, wrong or revoked | Copy it again, or make a new one |
| 402 | `licence_required` | The trial of the app is over | Enter a licence on the Mac |
| 403 | `forbidden` | It is not allowed. `reason` says why | See below |
| 404 | `not_found` | No live card of yours has this `id`, or there is no such path | Send the card again as a new one |
| 413 | `payload_too_large` | The body is over `limit` bytes | Send less |
| 422 | `invalid_field` | A field is wrong | `field` says which |
| 422 | `no_delivery_route` | A button has no `url`, and nobody listens for its press | [Listen first](buttons-and-questions.md#buttons-on-any-card), then send |
| 429 | `rate_limited` | Too many requests | Wait as many seconds as the header `Retry-After` says |
| 429 | `too_many_live` | You have `limit` cards already | End one. Waiting does not help |
| 429 | `allowance_exhausted` | The month's requests are used up. From the cloud only | `resets_at` says when it goes on |
| as the Mac said | `refused` | The Mac refused it without giving a code. From the cloud only | Read `message` |
| 500 | `internal` | A fault on the other side | Try again later |

More codes may come. Treat one that you do not know by its status.

| `reason` | Why it is forbidden |
|---|---|
| `scope` | The cloud key does not have this permission |
| `device` | The cloud key does not reach this Mac |
| `source_capped` | This kind of sender may not do it. A webhook, for example, shows no buttons until you allow it |
| `revoked` | The user has ended this sender in **Settings › Sources** |
| `owner_only` | Only the app's own command may do it |
| `origin` | The request came from a page in a browser |
| `host` | The header `Host` names something else than this Mac |
| `signature` | The signature of a webhook for a plugin is missing, wrong or too old |

## Warnings

A card with a slip in it is shown without the slip, and the answer lists it under `warnings`, each with `code`, `field` and `message`. The command prints them. With `?strict=1`, or `--strict`, a warning becomes an error.

| `code` | What the app did |
|---|---|
| `unknown_field` | It left out a field that nobody knows. Often a typing mistake |
| `ignored_field` | It left out a field that means nothing here, or a value that is not one of the words |
| `unknown_template` | It drew the card as `status` |
| `unknown_icon` | It drew the usual icon |
| `unknown_block` | It drew the `fallback` of the block, or nothing |
| `image_skipped` | It left out a picture that it [may not load](activity.md#pictures) |
| `newer_schema` | The card was made for a newer version of the app |

## On your Mac

These are for one sender: a token, a script, or a plugin.

| What | Limit |
|---|---|
| One card, with everything in it | 64 KB |
| Live cards | 20 |
| Requests | 50 a second |
| New cards | 120 a minute |
| Open event streams | 8 for each token |
| Events that a stream catches up with | The last 100, or 10 minutes |

Send as often as you want within that. The island draws at most 10 changes of a card in a second and always ends with the last one. How long each text may be is in [the activity object](activity.md#what-it-says).

All programs together can hold 64 connections to the local API open, and 256 through the private socket that the command uses. The app answers one request of a connection at a time, and closes a connection that brings no whole request in 10 seconds, or does not read its answer for as long. Links with `inkbead://` have limits of their own: 5 live cards for each app, and one new card every 5 seconds.

Plugins: [what a JavaScript plugin may use](make-a-javascript-plugin.md#limits).

## Cloud

| What | Limit |
|---|---|
| One card | 8 KB |
| A message in a service's own format | 256 KB |
| Requests of one key | 60 a minute |
| Requests of one webhook | 60 a minute, or fewer if you set it so |
| Cards that reach one Mac | 180 a minute |
| Live cards of one key or webhook | 10 |
| Open event streams of one key | 8 |
| Waiting for a Mac that is away | The last 100, for 24 hours |
| Events that a stream catches up with | The last 100, or 24 hours |

| | No account | Account | Cloud Plus |
|---|---|---|---|
| Requests in a month | 10,000 | 10,000 | 500,000 |
| Macs | 1 | 3 | 10 |
| Webhooks | 3 | 3 | 50 |
| Keys | None | 3 | 50 |

Only cards and messages count, not reading and not event streams. One that is refused does not count. A new month begins at midnight, Greenwich time.
