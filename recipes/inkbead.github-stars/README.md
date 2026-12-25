# GitHub stars

Stars, open issues and forks of one public repository.

## What you see

- **The widget:** the stars and the open issues, and on the larger size also the forks and a chart of the last week. GitHub counts open pull requests as issues, so the number can be higher than on the Issues tab. A press opens the repository.
- **An alert for new stars**, if you switch it on, and **a card at a number you choose**.

## What to enter

- **Owner** and **Repository:** the two parts of the address. For github.com/swiftlang/swift they are `swiftlang` and `swift`.
- **Alert on new stars:** off at first. It says how many came since the last check, so it suits a repository that gets a few a day.
- **Celebrate at:** optional.

Only public repositories work. There is no key and no account.

## What it contacts

`api.github.com`, about every 10 minutes, and every 15 while Home stays closed. GitHub lets a network ask 60 times an hour without a key. If something else on yours uses them up, the widget keeps its last numbers and tries again later. While the screen is locked or off it does not ask, so an alert may wait until you are back.

Not made or approved by GitHub.
