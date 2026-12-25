# In-game events

Your Roblox game tells you about joins and purchases as they happen. It is for people who can edit the game: a small module goes into it. If you only want to know how many people are playing, the recipe for player counts is simpler.

**Send no user names and no user IDs**, and nothing else about a single player, such as a message. What happened is enough, and how often.

## What you see

- **A card for purchases:** "Sale" with the Robux and the item, or "3 sales" when several arrive together.
- **The widgets "Joins today" and "Robux today".** Both start again with the first event of a new day.

Each game server sends what happened every 30 seconds, so events are at most about half a minute late.

## What to enter

In the app:

1. Settings → Cloud, and switch it on. Press **Add Webhook…**, name it Roblox, choose **Its own format** and type the plugin `inkbead.roblox-events`. Press **Create and Copy URL**.
2. The last part of that URL, from `ink_wh_` on, is the secret. Anyone who has it can post to your Mac, so it belongs in the next step and nowhere else.

On create.roblox.com (only the owner of the game or its group can do this):

3. Creations → your game → **Secrets** → **Create Secret**. Name: `inkbead_webhook`. Secret: the `ink_wh_…` part. Domain: the host in the URL you copied.

In Roblox Studio:

4. File → Experience Settings → Security: switch on **Allow HTTP Requests**.
5. Put a ModuleScript named `Inkbead` into ServerScriptService and paste the text of `roblox/Inkbead.luau` into it, a file in this plugin's folder. `URL` at the top has to be the URL you copied, without its last part.
6. Call it from a server script:

```lua
local Inkbead = require(game.ServerScriptService.Inkbead)

game.Players.PlayerAdded:Connect(function()
	Inkbead.track("join")
end)

-- Where you grant a purchase:
Inkbead.track("purchase", { robux = 99, item = "Gold sword" })
```

7. Publish the game and join it on roblox.com. Studio does not know the secret from step 3, so test in the published game.

**Show a card for purchases** in the plugin's settings is on by default. The widgets count either way.

## If nothing arrives

Open the server log of the running game (press F9, then choose Server).

| The log says | Do this |
|---|---|
| Http requests are not enabled | Step 4 |
| Can't find secret with given key | The name in step 3 is not `inkbead_webhook`, or you are testing in Studio |
| `Inkbead: HTTP 401` | The secret is wrong, or you made a new URL. Paste the current secret |
| `Inkbead: HTTP 429` | More than 60 posts a minute from all servers together. Raise `FLUSH_EVERY` in the module |

## What it contacts

Nothing. Your game's servers post to your webhook URL, and the app's cloud passes each post on to your Mac, or keeps it for up to 24 hours while the Mac is offline. The module sends what you pass to `track` and the server's job ID.

Not made or approved by Roblox.
