# Uptime check

Watches one web address and tells you when it stops answering.

## What you see

- **The widget:** Up or Down, and the number the address answered with.
- **An alert and a card in the notch** after two failed checks in a row, so one lost request does not wake you. The card goes away as soon as the address answers again.

An answer of 400 or more counts as down, and so does no answer.

## What to enter

- **Host:** only the host name, as your browser shows it once the page is open. If `example.com` sends you on to `www.example.com`, enter the second one: the app reaches no host but the one you enter.
- **Path:** optional, the part after the slash, without the slash: `health`, not `/health`. Leave it empty to check the home page.

There is no key and no account.

## What it contacts

The address you enter, about every minute while the card is shown or Home was open in the last ten minutes, and about every 4 minutes otherwise. It checks from your Mac, so nothing is checked while the Mac sleeps or has no network. While the screen is locked or off it asks only if its card is open, so an alert may wait until you are back.
