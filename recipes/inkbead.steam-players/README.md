# Steam players

How many people are playing one game on Steam right now.

## What you see

- **The widget:** the players, and on the larger size a chart of the last day. A press opens the game on the Steam store.
- **An alert** when the players exceed a number you choose, at most once an hour.

## What to enter

- **App ID:** the number in the game's address on store.steampowered.com. For `store.steampowered.com/app/730` it is `730`. "Nothing found" means that Steam has no player count for that number.
- **Name on the widget:** optional, over the number.
- **Alert when players exceed:** optional.

There is no key and no account.

## What it contacts

`api.steampowered.com`, about every minute while Home was open lately, and more slowly otherwise. While the screen is locked or off it does not ask, so an alert may wait until you are back.

Not made or approved by Valve.
