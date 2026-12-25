---
title: What the relay sees
summary: What the cloud reads of a card on its way to your Mac, what it keeps, and for how long.
section: The app
order: 52
---

Inkbead Cloud is a relay. It takes a card from a [webhook](webhooks.md) or a [cloud key](cloud-keys.md) and hands it to your Mac. It is off until you turn it on. The command, the [local API](local-api.md) and the file tray never use it. Home uses it only for our plugins for YouTube.

**The relay can read a card while it passes it on.** It has to, because it checks the card before your Mac gets it. So do not send anything that nobody else may read, such as a password or a private message. "Build failed" is enough. The details can wait behind a link.

## On the way

| When | What happens to it |
|---|---|
| Your Mac is connected | The relay checks the card and passes it on. It writes nothing of it down |
| Your Mac is away | The relay seals the card so that only your Mac can open it, and keeps it for 24 hours at most, 100 cards in all. Then it is deleted |
| Your Mac is away, and **Hold pushes while offline** is off | The card is dropped |
| You press a button | The relay keeps the id of the card, the id of the button and the time for 24 hours, so that a program that was away can catch up. If the key or the webhook has a callback, that address gets them too |

What a service posts in its own format goes the same way. The relay does not check its signature, and it never asks for the secret. Your Mac does that.

## The plugins for YouTube

Our plugins for subscribers, video views and live viewers ask the cloud, and the cloud asks YouTube. Your Mac sends the name or the link that you typed. The cloud keeps that text, the channel or video that it stands for and YouTube's numbers, and deletes them two days after the last question. It never keeps which Mac asked. It only counts how many new ones a Mac and its network have brought that day, until midnight UTC, and not which. YouTube hears from our server and not from your Mac.

## What is kept

| What | How long |
|---|---|
| Of each request: the time, the key or webhook, the Mac, the result, the size, the name of the sending program, the country, the network, and the internet address without its last part. Never what was in it | Your dashboard shows 30 days |
| The number of requests in a day | 400 days |
| Names and limits of your webhooks and keys | Until 30 days after you revoke them |
| Their secrets, as a hash from which nobody can work them out | The same |
| The address for callbacks, and its signing secret, encrypted | Until you take it away |
| Your Mac: the name that you gave it, the version of the app, when it was last there, and two public keys | Until you turn the cloud off. Also after 90 days without a connection |
| An `Idempotency-Key`, as a hash | 10 minutes |
| With an account: your email address | Until you delete the account |
| If you turned on usage statistics: for each plugin and day, how many Macs had it, and how often it ran and failed | 400 days |
| If you sent a crash report: its text, without anything that says who sent it | 90 days at most |

The relay's own error log has ids, sizes and codes, and no texts.

## What it never gets

- The name of your computer in System Settings
- Cards that come from programs on your Mac, and your history
- The keys and secrets of your plugins, and the settings of all but those for YouTube
- What you type, copy or put into the file tray

## Turn it off

Switch the cloud off in **Settings › Cloud** and confirm with **Turn Off**. This deletes your Mac and its webhooks from the relay at once, together with everything that was waiting. Webhook addresses that you have given to somebody stop working for good. The plugins for YouTube stop until the cloud is on again, and your Mac deletes the numbers it had from them.
