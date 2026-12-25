# Recipes

Every folder is one recipe of the plugin store: a JSON file without code, its page and its tests. [CONTRIBUTING.md](../CONTRIBUTING.md) shows how to add yours.

## Two of the same

A recipe can be installed once. To follow a second repository or a second server, copy the folder under your own name, as you would copy a template. The folder and the file get the new name, and so do `id` and `author` in the file.

## Real answers

The answers in `fixtures` were recorded from the services in December 2026 and then shortened, names and places of private people were taken out, and prices of shares and coins are invented. Where a file has a line `unverified`, its answer was not recorded like this, and the line says why. `uptime`, `json-url` and `any-webhook` read whatever you point them at, so their answers are examples. When a service changes its answers, put the new one into the fixture first and see what breaks.

## Whose data it is

| Data | Source | Terms |
|---|---|---|
| Weather | [MET Norway](https://www.met.no/en) | CC BY 4.0, so its page names the source |
| Matches | [OpenLigaDB](https://www.openligadb.de/) | ODbL 1.0, so its page names the source |
| Prices of coins | [CoinLore](https://www.coinlore.com/) | Free for commercial use too, and asks to be named with a link |
| Fine dust | [Sensor.Community](https://sensor.community/en/) | DbCL 1.0, collected by volunteers |
| Page views | [Wikimedia](https://wikimedia.org/) | CC0 |

All the others show a number that a service publishes about a page, a game or an account. No recipe here is made or approved by the service it asks, and the names belong to their owners.

## Tried and left out

As of December 2026:

- **Reddit** answered 403 to a request without a login.
- **Open-Meteo** is free for non-commercial use only.
- **football-data.org** needs a key and does not say whether an app may use the free one. The free key of **TheSportsDB** shows home matches only.
- **Followers on X, Instagram and TikTok** have no public address that works without a login or a key.
- **Twitch** and **parcel tracking** have none either. For Twitch there is [a plugin](../plugins/inkbead.twitch) with a sign-in.
- **CoinGecko** wants a paid plan from everybody who sells an app that shows its prices, even if users bring their own key.
- **Vercel with the user's token:** its API terms do not let an app take the tokens of its users. [Deployments](../plugins/inkbead.vercel-webhook) waits for Vercel's webhooks instead and needs none.
