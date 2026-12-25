# Live viewers for YouTube

How many people are watching your live stream, while there is one.

## What you see

- **A card while the channel is live:** the channel, the stream's title, how many are watching and a small chart. It ends with the last count. A press opens the stream.
- **The widget "Live viewers":** viewers, the stream's title and a chart while live, and "Offline" otherwise.

If YouTube gives no viewer count, for example because the channel hides it, the card only says "Live". A new stream is usually seen within five minutes, later at busy times and while the screen is locked. One that stands behind 50 newer videos of its channel is not found.

## What you need

- **Inkbead Cloud**, switched on. It costs nothing extra and needs no account. There is a button for it in the plugin's settings.
- **YouTube channel:** its @name, or the link of the channel. Any public channel works, not only your own.

## What it contacts

`api.inkbead.app`, which is Inkbead Cloud: about once a minute while there is a stream, and every two minutes or later to look for one. It says itself when asking again can bring something new. Your Mac sends it the channel as you typed it, and our cloud asks YouTube. So YouTube hears from our server and not from your Mac.

Our cloud keeps the channel, what was typed for it and YouTube's numbers, so that it need not ask YouTube each time. It deletes them two days after the last question, and it never keeps which Mac asked. A number can be older than it should be when YouTube does not answer; the widget then says from when it is.

## YouTube's terms

The numbers come from YouTube. Whoever uses this plugin agrees to [YouTube's Terms of Service](https://www.youtube.com/t/terms) and to [Inkbead's Privacy Policy](https://inkbead.app/privacy).

The app keeps the counts of the stream that is on and the last picture of the widget on your Mac, for 25 days at most. That goes for the finished cards in History too, whatever you chose there. When you turn the cloud off, all of it is deleted at once.

Not made or approved by YouTube or Google.
