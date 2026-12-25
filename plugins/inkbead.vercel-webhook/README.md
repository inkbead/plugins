# Deployments

A card the moment Vercel starts or ends a deployment.

Vercel offers these webhooks to teams on **Pro and Enterprise** only, so on the free plan this plugin has nothing to show.

## What you see

- **A card for each deployment** while it builds: the project, Production, Staging or Preview, and the first line of the commit message. It ends as Ready or Failed, and a cancelled one goes away. A press opens the deployment on vercel.com.
- **The widget "Latest deployments"** with the last four.

If your Mac never hears how a build ended, its card goes after an hour.

## What to enter

1. In the app: Settings → Cloud, and switch it on. Press **Add Webhook…**, name it Vercel, choose **Its own format** and type the plugin `inkbead.vercel-webhook`. Press **Create and Copy URL**.
2. On vercel.com open your team → **Settings** → **Webhooks**. Tick the events Deployment Created, Deployment Succeeded, Deployment Error and Deployment Cancelled, choose the projects, paste the URL and press **Create Webhook**.
3. Vercel now shows a secret, this once. Paste it into **Webhook secret** in the plugin's settings.

**Show preview deployments** is on by default. Off shows production only.

## What it contacts

Nothing. Vercel posts to your webhook URL, the app's cloud passes the post on to your Mac, or keeps it for up to 24 hours while the Mac is offline, and the app checks Vercel's signature before the plugin sees it. The secret stays in your Mac's Keychain.

Not made or approved by Vercel. Vercel and its marks are trademarks of Vercel, Inc. or its affiliates.
