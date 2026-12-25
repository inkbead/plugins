# Stock price

The price of one share and how it changed today, with your own free Finnhub key.

## What you see

- **The widget:** the price, the change since the last close, and on the larger size the lowest and highest price of the day and a chart of the last 8 hours. The chart is green while the price is up and red while it is down.
- **An alert** when the price rises above or falls below a number you choose, at most once an hour.

## What to enter

- **Finnhub API key:** make a free account at [finnhub.io](https://finnhub.io/) and copy the key from its dashboard. The free key is for private use, not for a business or for people who work with securities: see [their terms](https://finnhub.io/terms-of-service).
- **Symbol:** the ticker in capitals, such as `AAPL`. A free key knows shares on US exchanges only.
- **Currency:** the one the share trades in. The price is not converted.
- **Alert when the price rises above** or **falls below:** optional.

## What it contacts

`finnhub.io`, about every minute while Home was open lately, and more slowly otherwise. The key stays in your Mac's Keychain. While the screen is locked or off it does not ask, so an alert may wait until you are back.

Not made or approved by Finnhub.
