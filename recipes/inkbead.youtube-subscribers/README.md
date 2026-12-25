# Subscriber count for YouTube

The subscribers and views of one YouTube channel.

## What you see

- **The widget:** the subscribers, the views, and on the larger size a chart of the last day. A press opens the channel.
- **A card when a milestone is reached**, if you enter one.

YouTube rounds the subscribers down to three digits, so 12,345 shows as 12,300. If the channel hides its number, the widget says so.

## What you need

- **Inkbead Cloud**, switched on. It costs nothing extra and needs no account. There is a button for it in the plugin's settings.
- **YouTube channel:** its @name, or the link of the channel. Any public channel works.
- **Celebrate at:** optional. The card opens once, when the count passes this number.

## What it contacts

`api.inkbead.app`, which is Inkbead Cloud: about every 5 minutes while Home was open lately, and more slowly otherwise. Your Mac sends it the channel as you typed it, and our cloud asks YouTube. So YouTube hears from our server and not from your Mac.

Our cloud keeps the channel, what was typed for it and YouTube's numbers, so that it need not ask YouTube each time. It deletes them two days after the last question, and it never keeps which Mac asked. A number can be older than it should be when YouTube does not answer; the widget then says from when it is.

## YouTube's terms

The numbers come from YouTube. Whoever uses this plugin agrees to [YouTube's Terms of Service](https://www.youtube.com/t/terms) and to [Inkbead's Privacy Policy](https://inkbead.app/privacy).

The app keeps the numbers for the chart and the last picture of the widget on your Mac, for 25 days at most. That goes for the finished cards in History too, whatever you chose there. When you turn the cloud off, all of it is deleted at once.

Not made or approved by YouTube or Google.
