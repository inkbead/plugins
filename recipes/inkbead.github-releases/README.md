# GitHub releases

The newest release of one public repository, and a card when the next one is out.

## What you see

- **The widget:** the newest release and how long ago it came out. A press opens it on github.com.
- **A card for a new release:** it opens by itself, stays for 10 minutes and links to the release notes.

It shows what GitHub calls the latest release: no drafts, no pre-releases, and nothing for a project that only makes tags.

## What to enter

- **Owner** and **Repository with a release:** the two parts of the address. For github.com/swiftlang/swift they are `swiftlang` and `swift`.
- **Show a card for a new release:** on by default.

A repository without a release, or with only tags or pre-releases, has nothing to show here yet, and GitHub then says "Not Found" although the name is right.

Only public repositories work. There is no key and no account.

## What it contacts

`api.github.com`, about every 30 minutes. GitHub lets a network ask 60 times an hour without a key.

Not made or approved by GitHub.
