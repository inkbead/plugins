# Steam games

How many people are playing each of up to six games on Steam, the busiest first.

## What you see

The widget "Players" with a line for each game: its name, how many are playing now, and an arrow that says whether that is more or fewer than last time. "Not found" means that Steam has no player count for that number. A press opens the busiest one's page in the Steam store.

## What to enter

**Games:** the number from the game's address on store.steampowered.com, then a name of your choice. Its first 40 characters are shown. For `store.steampowered.com/app/480/Spacewar/` that is:

```
480 Spacewar
```

The first six are shown. There is no key and no account.

## What it contacts

`api.steampowered.com`, about once a minute, one request for each game. It asks less often while Home stays closed. Steam sees which games you ask about. Your Steam account has no part in it.

Not made or approved by Valve.
