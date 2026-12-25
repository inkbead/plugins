# Hacker News points

Points and comments of one Hacker News story, for the day your project is on it.

## What you see

- **The widget:** the points and the comments, and on the larger size the title and a chart of the last day. A press opens the discussion.
- **A card in the notch**, if you switch it on.
- **An alert** when the points pass a number you choose.

## What to enter

- **Story number:** the number at the end of the story's address. For news.ycombinator.com/item?id=8863 it is `8863`.
- **Keep the points in the notch:** off at first.
- **Alert when the points pass:** optional.

It works for stories, polls and job posts, not for comments. There is no key and no account.

## What it contacts

`hacker-news.firebaseio.com`, the official Hacker News API, about every 2 minutes while the card is in the notch or Home was open lately, and more slowly otherwise. While the screen is locked or off it asks only if its card is open, so an alert may wait until you are back.

Not made or approved by Hacker News or Y Combinator.
