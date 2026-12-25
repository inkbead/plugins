---
title: Webhooks
summary: A web address that puts cards on your Mac, for a server, a shop, a game or anything else that can post.
section: Send
order: 24
---

## Get an address

Open **Settings › Cloud** and turn on Inkbead Cloud. You need no account. A command with your new address is then on the clipboard. Paste it into a terminal, on any machine:

```sh
curl https://in.inkbead.app/h \
  -H "Authorization: Bearer ink_wh_…" \
  --json '{"title": "Hello from anywhere"}'
```

```text
{"ok":true,"status":"sent","id":"hello-from-anywhere","warnings":[]}
```

**Add Webhook…** makes another one. Give every service its own: then each has its name on its cards, and you can stop one without the others.

## Keep the secret out of the address

`ink_wh_…` is the secret of the webhook. Whoever has it can post to your Mac. Send it in the header, as above. If a service can only take an address, put it at the end:

```text
https://in.inkbead.app/h/ink_wh_…
```

Addresses end up in logs, so use this form only where there is no other.

## Send cards

Post a card as in [the activity object](activity.md), of 8 KB at most. The same `id` again replaces the card, and `"state": "done"` ends it:

```sh
export WEBHOOK="https://in.inkbead.app/h/ink_wh_…"
curl "$WEBHOOK" --json '{"id": "deploy", "title": "Deploy", "progress": 0.4}'
curl "$WEBHOOK" --json '{"id": "deploy", "title": "Deploy", "state": "done"}'
```

| `status` in the answer | What happened |
|---|---|
| `sent` | It is on its way to your Mac |
| `queued` | Your Mac is away. The card waits for it, for 24 hours at most |
| `dropped` | Your Mac is away and holds nothing, because **Hold pushes while offline** is off |

A webhook only sends. To change single fields, to list cards or to hear about presses, use a [cloud key](cloud-keys.md).

## What a webhook may do

Choose a webhook under **Settings › Cloud** to change this:

| Setting | At first | What it does |
|---|---|---|
| **Limit** | 60 a minute | More than this is refused. You can go down to 1 |
| **Template** and **Tint** | Automatic | Used when a card does not say |
| **Allow buttons** | Off | Lets its cards have buttons that open a link |
| **May alert** | Off | Lets a card with `"priority": "high"` open the island and make a sound. While it is off, `high` becomes `normal` |

Ten of its cards can be live at a time.

## Services with a format of their own

Shops, code hosts and payment services post what they like, not cards, and a plugin reads it. The page of such a plugin in **Settings › Plugins** has **Get Address**: it makes the webhook, and you paste its address into the settings of the service. In **New Webhook** the same is **Its own format** under **The sender posts**, with the id of the plugin, such as `inkbead.stripe-sales`.

The message goes to your Mac as it came, up to 256 KB, and the plugin checks its signature there, so the cloud never needs the service's secret. [Make a plugin](make-a-javascript-plugin.md#webhooks) shows how to read one.

For a service without a plugin there is [Any webhook](../recipes/inkbead.any-webhook). It makes a card of any JSON, once you have told it where the title is. It checks no signature, so keep that address to yourself.

## If the address gets out

**Rotate…** makes a new secret. The old one works for another 24 hours, so that you have time to replace it, or not at all after **Stop It Now**. **Revoke…** ends the webhook for good, together with its cards.

## How many

Without an account a Mac can have 3 webhooks and receive 10,000 requests a month. After that, cards are refused with the code `allowance_exhausted` until the month is over. A service with a format of its own still gets the answer 200, with the status `dropped`, because many services stop sending for good when they see errors. [Limits and errors](limits-and-errors.md#cloud) has all the numbers, and [What the relay sees](what-the-relay-sees.md) says what happens to a message on its way.
