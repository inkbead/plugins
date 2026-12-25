# Inkbead, the open kit

Inkbead turns the notch of a Mac into a place for what is happening right now: a build, a match, a delivery, the players in your game. This repository is its open half. Every plugin in the plugin store is here, with the file formats, the client libraries and the tools that check and sign it all.

## Put something in the notch

Whatever can run a command can do it. The app installs the command in Settings › API.

```sh
inkbead push "Export" --progress 0.64
inkbead run -- npm test
```

So can whatever speaks HTTP:

```sh
curl --unix-socket ~/Library/Application\ Support/Inkbead/inkbead.sock http://localhost/api/activities --json '{"title": "Export", "progress": 0.64}'
```

There are libraries for [JavaScript](clients/js), [Python](clients/python) and [Swift](clients/swift). A machine without the app, such as a server, has the same command in [one Python file](cli-remote). It goes through the cloud, so it needs your key.

[The quick start](docs/quick-start.md) goes through all of this step by step, and [`docs`](docs) has a page for everything else.

## Make a plugin

A plugin keeps an eye on something and shows it: the players in your Roblox game, your YouTube channel, your shop, the weather. Take the first line that fits:

| You want to show | You make |
|---|---|
| What a program or server of yours already knows | No plugin. Push it, as above |
| What one web address answers as JSON, or what a service sends as a webhook | [A recipe](templates/recipe): one JSON file, no code |
| What takes several requests, a decision, a button or a sign-in | [A JavaScript plugin](templates/js) |
| What only your Mac knows | [A script](templates/script). It runs with all your rights, so you can share it, but the plugin store takes none |

You do not have to write a recipe by hand. In the app, **Settings › Plugins › New Recipe…** makes one from a web address: you click the values you want to see.

**[CONTRIBUTING.md](CONTRIBUTING.md) goes from nothing to a plugin that everybody can install.**

## What is where

| Folder | What is in it |
|---|---|
| [`docs`](docs), [`snippets`](snippets) | The manual, and lines to copy into a script, a build or a cron job |
| [`plugins`](plugins), [`recipes`](recipes) | Everything in the plugin store, one folder each |
| [`gallery`](gallery) | Shared Home layouts and themes, what is blocked, and how the plugin store is run |
| [`templates`](templates) | Three folders to start from |
| [`schema`](schema) | Every field of every file, as JSON Schema |
| [`plugin-types`](plugin-types) | The same for TypeScript, and for your editor |
| [`clients`](clients), [`cli-remote`](cli-remote) | The libraries, and the command for machines without the app |
| [`conformance`](conformance) | The examples that the app, the cloud and the libraries must all agree on |
| [`tools`](tools) | What checks, builds and signs |

## What a plugin can do to you

A recipe is data. A JavaScript plugin runs in a sandbox, without your files and without a network of its own. Both reach only the hosts that they name, and the app shows you those before it installs anything. An update that asks for more waits until you agree. The list of the plugin store is signed, and a file that differs from it by one byte is refused.

Found a way around that? [SECURITY.md](SECURITY.md) says how to tell us.

## Questions

A plugin that shows something wrong, or an idea for the kit, is [an issue](https://github.com/inkbead/plugins/issues). About a plugin in the store you can also write to plugins@inkbead.app, and about everything else to hello@inkbead.app. The app and all it can do are on [inkbead.app](https://inkbead.app).

## Licence

[MIT](LICENSE). A plugin with another licence says so in its own folder.
