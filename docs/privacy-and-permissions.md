---
title: Privacy and permissions
summary: What macOS asks you about, what others can see on your screen, and what leaves your Mac.
section: The app
order: 53
---

Inkbead works without an account, and nothing that it shows leaves your Mac by itself. It asks for a permission only when you turn on the thing that needs it. Say no, and everything else works as before.

## What macOS asks about

| Permission | What it is for | What the app does with it |
|---|---|---|
| Calendars | Your next events, and the button to join a call | Reads your events |
| Reminders | Reminders on Home, and a card when one is due | Reads them, ticks them off, and adds new ones when you ask |
| Location | The weather where you are | Asks for the forecast at your rough position. [Who gets what](#what-leaves-your-mac). You can type in a city instead |
| Camera | The mirror on Home | Shows the picture while the mirror is open. Nothing is recorded |
| Downloads folder | Progress of downloads | Looks at the files in this one folder |
| Automation | Music apps, and switching Dark Mode | Asks the player what is playing, and sends play, pause and skip; for Spotify also shuffle and repeat |
| Accessibility | Hiding macOS's own volume and brightness display, which is off until you turn it on | Takes the volume and brightness keys, and reads nothing else |
| Paste from Other Apps | Clips in the file tray | Reads the clipboard. [Private copies](file-tray.md#what-you-copy) are never kept |

You can take each of them back in **System Settings › Privacy & Security**.

A plugin never gets any of these. A recipe or a JavaScript plugin gets the hosts that you agreed to, and a [script plugin](script-plugins.md) has to ask macOS for itself.

## On a shared screen

A card can be marked as [sensitive](activity.md#what-it-does). In **Settings › Privacy**:

- **Presenting** hides the details of sensitive cards. The switch is in the menu bar window too.
- **Also during calls** counts as presenting while the camera or the microphone is in use.
- **Hide from screenshots and recordings** keeps the whole island out of them. macOS lets some apps capture it all the same, so do not rely on this alone.

macOS does not tell apps that a screen is being shared. Add the Inkbead filter to a Focus, and that Focus turns **Presenting** on for you.

## History

The last 30 days of finished cards are in the menu bar window. They stay on this Mac. **Keep history** in **Settings › Privacy** makes it 7 or 90 days, or turns it off. Of a sensitive card only the title and the result are kept.

What our plugins for YouTube and Twitch show goes sooner, whatever you chose: after 25 days, and within a day. Those services ask for that. For the same reason other programs cannot read these cards through the [local API](local-api.md).

## What leaves your Mac

| What | When |
|---|---|
| A question for a new version | Once a day, unless you turn off **Check for updates automatically** |
| A question for the list of the plugin store, which also names plugins that were taken out for good reason | Once a day, and when you open the store |
| A question for the list of plugins and features that a new macOS broke. It can only switch things off | Once a day, unless you turn off **Pause what stops working** in **Settings › Plugins** |
| A page of our website, which opens in your browser for a plugin that you picked before you had the app. The app adds nothing to its address | Once, when you finish the first start, if a browser downloaded this copy from our website |
| The check of your licence: the key, and the name that you gave this Mac | Once a day, after you have entered a key |
| Weather: the place, to Apple, which looks it up: a city as you typed it, or your position cut to about a kilometre. Then the place, cut the same way, to [MET Norway](https://www.met.no/en), which makes the forecast. As with every request, MET Norway sees your internet address too, and it keeps both in its logs | The first when you set a place. The forecast every hour in the Nordic countries and every three hours elsewhere at most, only while Weather is on Home or beside the notch. Sooner only after a request that failed |
| Requests of your plugins | As often as you set, to the hosts that you agreed to |
| A question for a picture that a card or a widget links to, to the server that has it. [What it learns](#pictures-from-the-web) | When the picture is to be seen, from senders for which **Load remote images** is on |
| Cards through the cloud, and the numbers of our plugins for YouTube | Only if you turn it on. See [What the relay sees](what-the-relay-sees.md) |
| Usage statistics | Only if you turn them on. **Show What Is Sent…** shows all of it. Of your plugins it counts those from the store or that came with the app, and leaves out your own. There is no number for your Mac in it. Only sums for each day are kept, for 400 days |
| A crash report | Only when you have read it and press **Send**. It is kept for 90 days at most, without anything that says who sent it |

The computer name in System Settings is never sent.

## Pictures from the web

A card can show a picture by its web address. Whoever runs the server of that picture then learns that this Mac asked for it, when, its internet address, and the name and version of the app. With an address made only for you, a sender can tell that you have seen the card.

- For cards through the cloud, from a cloud key or a webhook, it is off until you turn it on.
- For plugins, recipes, scripts and apps on this Mac it is on. A plugin or a recipe gets pictures only from the hosts that you agreed to.
- A card from a [link](url-scheme.md) never loads one.

**Load remote images** in **Settings › Sources** turns it on or off for each sender. Off, the card shows its usual icon. The app sends no cookies and does not say who sent the card. It never asks while the screen is locked or off, and keeps pictures only in memory.

## Where things are kept

Keys, secrets and sign-ins are in your Keychain. Your settings are in `~/Library/Preferences/app.inkbead.Inkbead.plist`. Everything else is in `~/Library/Application Support/Inkbead`: history, plugins, layouts, the copies in the tray, and the token of the [local API](local-api.md). Only your own user account can read that folder.
