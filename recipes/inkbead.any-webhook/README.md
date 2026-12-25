# Any webhook

A card for every webhook of a service that has no plugin of its own.

## What you see

**A card** with the title, the text and the value that you picked. It goes away after 20 seconds. Closed, the island shows the value, or "New" if you picked none.

## What to enter

1. In the app: Settings → Cloud, and switch it on. Press **Add Webhook…**, name it after the service, choose **Its own format** and type the plugin `inkbead.any-webhook`. Press **Create and Copy URL**.
2. Paste the URL where the service asks for a webhook, and let it send JSON.
3. In the plugin's settings say where in that JSON the words for the card are. The service's documentation shows an example. If it looks like this:

```json
{ "id": 77, "event": { "name": "Order paid" }, "total": { "amount": "$31.50" } }
```

then the title is at `$.event.name`, the value at `$.total.amount` and the ID at `$.id`. In a list, `$.items[0].name` is the name of the first one. Only the title is needed.

Whoever knows the URL can send you a card, because the plugin cannot check who sent it. Keep it to yourself.

## If nothing arrives

"Nothing found. Check: Title" means that there is nothing at that place in the JSON, or that the service does not send JSON.

## What it contacts

Nothing. The service posts to your webhook URL, and the app's cloud passes the post on to your Mac, or keeps it for up to 24 hours while the Mac is offline.
