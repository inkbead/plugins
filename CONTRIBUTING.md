# From nothing to a plugin in the store

You need Git, [Node](https://nodejs.org) 24 or newer and a GitHub account. There is nothing else to install.

## 1. Get the kit

Fork [this repository](https://github.com/inkbead/plugins) on GitHub. Then, with the address of your fork:

```sh
git clone <address> kit
cd kit
git switch -c weather
```

## 2. Copy a template

[README.md](README.md#make-a-plugin) helps you choose between a recipe and JavaScript.

A plugin is a folder, and the folder's name is its id: your GitHub name, a dot, and what it shows. If you are `kate` and want the weather, this makes a recipe:

```sh
cp -R templates/recipe recipes/kate.weather
cd recipes/kate.weather
mv your-name.my-plugin.recipe.json kate.weather.recipe.json
perl -pi -e 's/your-name/kate/g; s/my-plugin/weather/g; s/My plugin/Weather/g' *.* fixtures/*
cd ../..
```

For JavaScript, copy `templates/js` to `plugins/kate.weather` and leave out the `mv`. The app's command does the same in one go: `inkbead new`.

The copy is a whole plugin that works. See what the checker says of it:

```sh
node tools/gallery/check.mjs recipes/kate.weather
```

## 3. Make it yours

[templates/README.md](templates/README.md) says what to change first. These show how others did it:

- [github-stars](recipes/inkbead.github-stars): numbers from one address
- [minecraft-server](recipes/inkbead.minecraft-server): alerts, and another look when something is wrong
- [github-actions](plugins/inkbead.github-actions): several requests, with the user's own key
- [stripe-sales](plugins/inkbead.stripe-sales): a webhook
- [twitch](plugins/inkbead.twitch): a sign-in

Never put a key into a file. What a plugin needs to know goes into `settings`, and what nobody else may know into `secrets`: everybody enters their own, and it stays in their Keychain.

Read the terms of the service before you go on. They have to allow a program that others use, inside an app that is sold, and as often as yours asks.

Plugins for Twitch are not taken yet: Twitch wants a contract with every store that offers other people's programs for its data, and this one has none. Nor does the store take a plugin for YouTube that asks its users for a Google key: YouTube wants one Google project for one app.

## 4. Show that it works

The folder `fixtures` holds the tests. They need no network and no account.

- `works.json` is what the service answered, one of its `steps` for each time the plugin looked. Save real answers, then put invented names, numbers, addresses and keys in place of the real ones: everybody can read this file, and sees it in the store.
- `works.expected.json` is what must come of each step.
- One more pair is for a bad day, when the service is down or knows nothing. If you write an answer by hand, say why in it: `"unverified": "From the service's documentation"`.

`inkbead test recipes/kate.weather` runs them in the engine of the app on your Mac. The checker plays recipes by itself. If a recipe shows something else than its expected file says, the checker names the field and gives the command that writes the file again.

### What people see in the store

You make no picture and upload none. The store draws your live activity from these samples, in the app and on the website.

- **You need one good day:** a step without a problem that shows the card, or a widget if your plugin has no card.
- **The best good day comes first.** That is one with a card and a widget, then a card alone, then a widget alone. Bad days come last, and there are seven at most.
- **A `title` says when it looks like that.** It ends the sentence "See it when …", so `"title": "it rains within the hour"` at the top of `rain.json` reads well. It has up to 60 characters and no full stop. Without one people read the name of the file.

`node tools/gallery/check.mjs recipes/kate.weather` lists all of it under "The store will show".

## 5. Describe it

- `README.md` becomes the plugin's page: what people see, what they enter, what it contacts. It needs no picture. If you want one in the text, it has to be a PNG or JPEG in the folder.
- **The manifest** needs a `description`, an `author`, a `licence`, an `icon` and one of the nine categories. [What goes into them](docs/test-and-publish.md#send-it-to-the-plugin-store)
- **The name leaves the service out**, unless its own rules allow a form such as "for npm". Say what people see, "Players in your game", and begin the `description` with the service: "Your Roblox game: how many people play right now". The store searches both.
- **The last line of the page** is "Not made or approved by" and the service. Some want their own words, as [OpenAI](plugins/inkbead.openai-usage), [npm](recipes/inkbead.npm-downloads) and [Minecraft](recipes/inkbead.minecraft-server) do. A plugin that asks only an address people type in needs no such line.
- `CHANGELOG.md` has a heading for each version, such as `## 1.0.0`, and a line or two under it. The app shows them with the update.

## 6. Send it

```sh
node tools/gallery/check.mjs recipes/kate.weather
git add recipes/kate.weather
git commit -m "Add kate.weather"
git push origin weather
```

An `error` has to go before anybody can merge. A `warning` is a question that a reviewer will ask, so answer it in the pull request.

Now open the pull request on GitHub. The same check runs there. A JavaScript plugin also runs in the released app on one of GitHub's Macs, as soon as there is a release. Then a person reads every line and tries it. After the merge a maintainer approves the new list, and within a day every Mac knows your plugin.

## A new version

Raise `version`, add its heading to `CHANGELOG.md` and open another pull request. Only `fixtures` can change without that. If the new version asks for more, such as another host, everybody has to agree again before they get it.

## Layouts and themes

A Home layout or a theme comes from the app: right-click your own in Settings › Home or Settings › Appearance and choose **Export for the plugin store…**. You get a zip with the whole folder: the file, `preview.png`, which the app draws with invented data, a `CHANGELOG.md` as above, and an `entry.json`. Nobody makes a picture. Put the folder under the name of its `id`, such as `gallery/layouts/kate.desk` or `gallery/themes/kate.night`, and fill in the empty places of `entry.json`:

```json
{
  "id": "kate.desk",
  "name": "Desk",
  "author": "Kate",
  "version": "1.0.0",
  "licence": "MIT",
  "description": "Weather beside the music.",
  "requires": ["kate.weather"]
}
```

`requires` lists the plugins that the layout has widgets of. A theme needs none, so leave it out there. Check and send it like a plugin.

## The kit itself

Changes to the tools, schemas and libraries are welcome too. For anything large, open an issue first, so that no work is lost. These have to pass:

```sh
node --test tools/*/test/*.test.mjs templates/*.test.mjs
node tools/gallery/build.mjs --out /tmp/gallery
```

What you send is under the licence that its folder names, and under [MIT](LICENSE) where it names none.
