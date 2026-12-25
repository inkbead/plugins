# API spend

What your team spent on the OpenAI API today and in the last 7 days, and today's tokens. It counts the API only, not a ChatGPT subscription.

## What you see

The widget "Spend and tokens": today's spend, today's tokens, and a bar for each of the last 7 days. The largest size adds their total, and the smallest shows the spend alone. "–" means that OpenAI does not list today yet.

- A day runs from midnight to midnight UTC, because that is how OpenAI counts.
- Recent use can take a while to appear. The bill is right where the two differ.
- Tokens are those of text models. Images, audio and embeddings are in the spend, not in the tokens.

## What to enter

A normal API key cannot read usage, so the plugin needs an **admin key**.

> **Careful: an admin key is powerful.** With every permission it can manage your whole team. Make one for this plugin only, and let it read usage and nothing else.

1. On platform.openai.com open Settings → Organization → **Admin keys**. Only an owner can.
2. **Create new admin key**, and allow it to read **usage** only.
3. Paste it into **Admin key** in the plugin's settings.

If you ever doubt who has it, delete the key on the same page. It stops working at once and nothing else is affected.

## What it contacts

`api.openai.com`, about every 5 minutes, two requests: one for costs, one for token counts. Both only read. It asks less often while Home stays closed. The key stays in your Mac's Keychain and is sent to `api.openai.com` only.

Not affiliated with, endorsed or sponsored by OpenAI.
