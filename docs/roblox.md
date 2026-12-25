---
title: Roblox
summary: Players, visits and favourites of a game without code, and joins, purchases and your own events from inside it.
section: Guides
order: 41
---

There are two ways, and you can use both. Numbers that everybody can see need no code. What happens inside your game has to be sent by the game.

| You want to see | Take |
|---|---|
| How many people are playing, and the visits | [Players in your game](../recipes/inkbead.roblox-players) |
| How many made the game a favourite | [Game favourites](../recipes/inkbead.roblox-favourites) |
| The members of a community | [Community members](../recipes/inkbead.roblox-community) |
| Joins and purchases as they happen | [In-game events](../plugins/inkbead.roblox-events), as described below |
| Anything else that happens in your game | [Your own events](#your-own-events) |

**Send no user names and no user IDs** from your game, and nothing else about a single player. No example here does, and the numbers are enough.

The first three ask for the ID of the game or the community. They need no key and no account.

## Joins and purchases

You need the right to edit the game, and the app's cloud, because a game server cannot reach your Mac by itself.

We have run the module's code, but not yet in a published game. If nothing arrives, [look here](#if-nothing-arrives).

**On your Mac**

1. Install **In-game events** under **Settings › Plugins**.
2. In **Settings › Cloud** switch the cloud on and press **Add Webhook…**. Name it Roblox, choose **Its own format** and type `inkbead.roblox-events`. Then press **Create and Copy URL**.

The last part of that address, from `ink_wh_` on, is the secret. Whoever knows it can post to your Mac, so it goes into the next step and never into the game's code.

**On create.roblox.com**

3. Open **Creations**, your game, **Secrets**, **Create Secret**. The name is `inkbead_webhook`, the secret is the `ink_wh_…` part, and the domain is the host of the address.

**In Roblox Studio**

4. Under **File › Experience Settings › Security**, switch on **Allow HTTP Requests**.
5. Put a ModuleScript with the name `Inkbead` into ServerScriptService, and paste [Inkbead.luau](../plugins/inkbead.roblox-events/roblox/Inkbead.luau) into it. `URL` at the top has to be the address without its last part.
6. Call it from a server script:

```luau skip="runs in a Roblox game"
local Inkbead = require(game.ServerScriptService.Inkbead)

game.Players.PlayerAdded:Connect(function()
	Inkbead.track("join")
end)

-- Where you grant a purchase:
Inkbead.track("purchase", { robux = 99, item = "Gold sword" })
```

7. Publish the game and join it on roblox.com. Studio does not know the secret, so nothing arrives from there.

Each server collects its events and sends them every 30 seconds, or at once when it has 40. It sends the rest when it shuts down. If a post fails, its events are lost, and the game never waits for one.

## One card from the game

For something that happens a few times an hour, the game can send a card itself. Add a second webhook, leave **The sender posts** at **An activity**, and put its secret into Creator Hub as `inkbead_cards`. Try it from your Mac before you touch the game:

```sh
curl https://in.inkbead.app/h --header "Authorization: Bearer ink_wh_…" \
  --json '{"id": "boss", "title": "Boss defeated", "subtitle": "By 12 players", "state": "done", "ttl": 20}'
```

```text
{"ok":true,"status":"sent",…}
```

The same from a server script:

```luau skip="runs in a Roblox game"
local HttpService = game:GetService("HttpService")

local function show(card)
	local sent, response = pcall(function()
		return HttpService:RequestAsync({
			Url = "https://in.inkbead.app/h",
			Method = "POST",
			Headers = {
				["Content-Type"] = "application/json",
				Authorization = HttpService:GetSecret("inkbead_cards"):AddPrefix("Bearer "),
			},
			Body = HttpService:JSONEncode(card),
		})
	end)
	if not sent then
		warn("Inkbead:", response)
	elseif not response.Success then
		warn("Inkbead: HTTP", response.StatusCode)
	end
end

show({ id = "boss", title = "Boss defeated", subtitle = "By 12 players", state = "done", ttl = 20 })
```

[The activity object](activity.md) lists what a card can have. A webhook takes 60 posts a minute from all your servers together, so do not send one for every player who joins.

## Your own events

The module sends whatever you track, with up to 40 events in one post. So for anything that happens often, track it:

```luau skip="runs in a Roblox game"
Inkbead.track("boss", { players = 12 })
```

The one from the plugin store understands only `join` and `purchase`. A small plugin of your own takes the rest:

```json file="kate.my-game/manifest.json" kind="manifest" warns
{
  "id": "kate.my-game",
  "name": "My game",
  "version": "1.0.0",
  "icon": "gamecontroller.fill",
  "webhook": {"verify": {"scheme": "none"}}
}
```

```js file="kate.my-game/main.js"
export default {
  onWebhook(ctx, request) {
    for (const { kind, data } of request.json?.events ?? []) {
      if (kind !== "boss") continue;
      ctx.activity.set({ id: "boss", title: "Boss defeated", subtitle: `By ${data.players} players`, state: "done", ttl: 20 });
    }
  },
};
```

Install it as in [Make a JavaScript plugin](make-a-javascript-plugin.md), and give the webhook its id in place of `inkbead.roblox-events`.

Nothing signs these posts, which is what the scheme `none` says. Their secret is all that keeps others out. Send no user names, no user IDs, no messages and nothing else about single players.

## If nothing arrives

Join the published game, press F9 and choose **Server**.

| The log says | Do this |
|---|---|
| Http requests are not enabled | Step 4 |
| Can't find secret with given key | The name of the secret is another one, or you are testing in Studio |
| `Inkbead: HTTP 401` | The secret is wrong, or you made a new address since |
| `Inkbead: HTTP 429` | More than 60 posts a minute. Raise `FLUSH_EVERY` in the module |

If the log is quiet, look at the webhook in **Settings › Cloud**, and at the plugin's log in **Settings › Plugins**.
