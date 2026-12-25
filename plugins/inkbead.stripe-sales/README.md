# Payments received

A card for each successful payment in your Stripe account, and today's total.

## What you see

- **A card for each payment**, for 20 seconds: the amount and what it was for. Payments made in test mode or a sandbox say "Test sale". A press opens the payment on dashboard.stripe.com.
- **The widget "Sales today"** with the total and the number of sales. It names the day that the total is for, and starts again with the first sale of a new day. Test sales do not count, refunds are not subtracted, and other currencies are listed separately rather than converted.

The closed island shows a dot in place of the amount. Open it to read the amount.

## What to enter

1. In the app: Settings → Cloud, and switch it on. Press **Add Webhook…**, name it Stripe, choose **Its own format** and type the plugin `inkbead.stripe-sales`. Press **Create and Copy URL**.
2. On dashboard.stripe.com open Workbench → **Webhooks** → **Create an event destination** → **Your account**.
3. Choose the payload **Snapshot**, tick the event `payment_intent.succeeded` and nothing else, and go on to **Webhook endpoint**. Paste the URL.
4. Press **Reveal secret** and copy it. It starts with `whsec_`. Paste it into **Signing secret** in the plugin's settings.

**Restricted key** can stay empty. It is only for the payload **Thin**, where Stripe sends a payment's number without its details: make a restricted key that may read PaymentIntents and nothing else.

To try it, make a payment in a Stripe sandbox that has its own event destination. Its signing secret is a different one, so change it back afterwards.

## What it contacts

Nothing with **Snapshot**. Stripe posts to your webhook URL, the app's cloud passes the post on to your Mac, or keeps it for up to 24 hours while the Mac is offline, and the app checks Stripe's signature before the plugin sees it. With **Thin** it also asks `api.stripe.com` once for each payment. Both keys stay in your Mac's Keychain.

Not made or approved by Stripe.
