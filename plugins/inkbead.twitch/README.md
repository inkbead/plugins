# Stream viewers and follows

How many people watch your Twitch stream while you are live, and a card for new followers. It watches the channel you sign in with.

## What you see

- **A card while you are live:** the stream's title, how many are watching and a small chart. It ends with the highest count. A press opens your channel.
- **A card for new followers:** "New Twitch follower" and the name, or "5 new Twitch followers" and the newest three. From 20 at once it says "20+". A press opens the newest one's channel. Whoever followed before you signed in gets no card.
- **The widget "Your channel":** viewers, peak and followers while you are live; your follower count and the last peak otherwise.

## What to enter

Nothing. Press **Sign In with Twitch…**. The app shows a code and opens twitch.tv. Check that the code there is the same, and allow it.

If you registered an app of your own on dev.twitch.tv, its client ID goes under **Advanced**, and the sign-in uses that one.

**Show a card for new followers** is on by default.

## What it contacts

`id.twitch.tv` and `api.twitch.tv`, about once a minute, to check the sign-in, which Twitch asks of every app, and to read your stream and your newest 20 followers. It asks less often, every 4 minutes or so, while you are offline and Home stays closed.

The sign-in may read your followers and nothing else: it cannot write in chat or change your channel. It stays in your Mac's Keychain.

## What it keeps

On your Mac only: the number of your account, when your newest follower came, the viewers of the stream that is on, the highest count of the last one, and the picture on the widget. Finished cards go to History.

Twitch lets an app keep these things for a day. So the cards leave History within a day, whatever you chose there. The rest goes too when the plugin has not asked Twitch for a day, because it is off or your Mac was. After such a break it starts afresh, and nobody who followed meanwhile gets a card.

**Signing out** in the plugin's settings, or removing the plugin, deletes all of it and ends the sign-in at Twitch too.

Not made or approved by Twitch.
