# New orders

A card for each new order of your [Shopify](https://www.shopify.com/) store, the moment it is placed.

## What you see

**A card for each order**, for 30 seconds: the total and the order's number. A test order says so.

## What to enter

1. In the app: Settings → Cloud, and switch it on. Press **Add Webhook…**, name it Shopify, choose **Its own format** and type the plugin `inkbead.shopify-orders`. Press **Create and Copy URL**.
2. In your Shopify admin open Settings → Notifications → **Webhooks** and press **Create webhook**. Choose the event **Order creation** and the format **JSON**, paste the URL and save.
3. The same page shows the text that your webhooks are signed with. Paste it into **Signing secret** in the recipe's settings.

To try it, choose **Send test** in the menu of the new webhook. A card "Test order" appears.

## What it contacts

Nothing. Shopify posts to your webhook URL, the app's cloud passes the post on to your Mac, or keeps it for up to 24 hours while the Mac is offline, and the app checks Shopify's signature before the recipe sees it. The secret stays in your Mac's Keychain.

Not made or approved by Shopify.
