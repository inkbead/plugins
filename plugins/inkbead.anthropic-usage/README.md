# Token spend

What your team spent on the Claude API today and in the last 7 days, and today's tokens. It counts the API only, not a Claude subscription such as Pro, Max or Team.

## What you see

The widget "Spend and tokens": today's spend, today's tokens, and a bar for each of the last 7 days. The largest size adds their total, and the smallest shows the spend alone.

- **Anthropic's figures run behind**, usually by up to 4 hours and at worst by 24. The widget says how far: "Claude · 3 h behind", or "3 h behind" at the smallest size. "–" means that nothing of today is counted yet.
- A day runs from midnight to midnight UTC, because that is how Anthropic counts.
- Tokens under a Priority Tier commitment count as $0, because the commitment is billed separately.

## What to enter

A normal API key cannot read usage, so the plugin needs an **admin key**.

> **Careful: an admin key is powerful.** It can manage your team's members, workspaces and API keys, and it cannot be limited to usage. Make one for this plugin only, with an expiry date, and keep it nowhere else.

1. On platform.claude.com open **Admin keys** and create one. Only an admin can. An account of one person has to set up a team first, under Settings → Organization.
2. Paste it into **Admin key** in the plugin's settings. It starts with `sk-ant-admin`.

With Claude Enterprise you can use a safer key: one made in claude.ai with only the permission `read:analytics`.

If you ever doubt who has it, delete the key where you made it. It stops working and nothing else is affected.

## What it contacts

`api.anthropic.com`, about every 15 minutes, up to three requests: two for costs, one for token counts. All only read. The key stays in your Mac's Keychain and is sent to `api.anthropic.com` only.

Not made or approved by Anthropic.
