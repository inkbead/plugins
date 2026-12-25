---
title: Command line
summary: Every command, with its options, its output and its exit codes.
section: Send
order: 20
---

**Settings › API › Command line › Install** puts `inkbead` where your terminal finds it: into `/usr/local/bin`, or into `~/.local/bin` when that needs a password, as it does on a new Mac. Terminal does not look there by itself: press **Copy Line** beside it, paste the line into Terminal once and open a new window. It needs no key, because it talks to the app on this Mac through a private socket. For a machine without the app there is a [remote command](remote-command.md).

| Command | What it does |
|---|---|
| `inkbead push <title>` | Shows a card, or replaces the one with the same id |
| `inkbead update <id>` | Changes the fields you name |
| `inkbead end <id>` | Ends a card |
| `inkbead run -- <command>` | Runs a command and shows how it goes |
| `inkbead pipe <title>` | Reads another program's output and shows its progress |
| `inkbead ask <question>` | Asks, and waits for the answer |
| `inkbead wait <id>` | Waits for a press on a card that is already there |
| `inkbead list` | Lists the cards that are live |
| `inkbead events` | Prints presses and endings as they happen |
| `inkbead timer 25m` | Starts a timer |
| `inkbead tray add <path>` | Puts files in the [file tray](file-tray.md) |
| `inkbead widget set <id>` | Puts a [widget of your own](home-widgets.md) on Home, or changes it. `inkbead widget remove <id>` takes it away |
| `inkbead open` | Opens the island, or a window of the app |
| `inkbead token` | Manages the keys of the local API |
| `inkbead hook` | Connects a [coding agent](coding-agents.md) |
| `inkbead new <name>` | Makes a plugin that works, to start from |
| `inkbead dev <folder>` | Runs a plugin out of its folder, and again at every save |
| `inkbead test <folder>` | Runs a plugin against its tests |
| `inkbead validate <folder>` | Lists the mistakes in a plugin |
| `inkbead publish <folder>` | Sends a plugin to the plugin store |
| `inkbead plugin list` | Lists, installs and removes plugins |
| `inkbead config list` | Reads and changes the settings of the app |
| `inkbead doctor` | Finds out why nothing arrives |
| `inkbead completion zsh` | Prints completions for your shell |
| `inkbead version`, `inkbead help` | Print the version, and how a command is used |

## push, update and end

```sh
inkbead push "Export" --progress 64% --subtitle "Holiday film" --icon film --tint blue
inkbead update export --progress 0.9
inkbead end export
```

`push` prints the id. Without `--id` it is made from the title. `end` shows a tick; `--state failed` shows a cross, and `--state none` takes the card away at once. A `push` that you type yourself opens the island: when it prints to a terminal, its `priority` is `high` unless you give another. In a pipe, a cron job or a build it stays `normal`. A script that people run in a terminal can say `--priority normal`.

These options are the fields of [the activity object](activity.md):

| Option | What it takes |
|---|---|
| `--title`, `--subtitle` or `-s`, `--detail`, `--value` or `-v`, `--status` | Text |
| `--id`, `--icon`, `--tint`, `--url`, `--group`, `--sound` | As in the object |
| `--template` or `-t`, `--state`, `--priority` | One of the words in the object |
| `--progress` or `-p` | `0.64` or `64%`. It also sets the value beside the notch, unless you give a `--value` |
| `--steps` | `2/5`, or `2/5:A,B,C,D,E` with names |
| `--timer` | Counts down from now: `25m`, `1h30m` or `90s` |
| `--until` | Counts down to a time, such as `2030-01-01T12:04:00+02:00` |
| `--history` | Numbers: `1,2,3` |
| `--score` | `2-1`, or `2-1@67'` with the clock |
| `--action` | A button: `id=Label`. Twice at most. Somebody has to [hear the press](buttons-and-questions.md#buttons-on-any-card) |
| `--ttl` | Whole seconds until the card ends by itself |
| `--sensitive` | Nothing. For what others should not read: it hides the text while you are presenting, and shows a dot in place of the value beside the notch |
| `--public` | Nothing. The opposite: anybody may read the card. Only a question needs it, because every other card is so already |
| `--layout` | A list of [blocks](layout-blocks.md), as JSON |
| `--body` | A whole card as JSON. The other options win over what is in it |

`--layout` and `--body` take the JSON itself, `@` and the name of a file, or `-` for what is piped in:

```sh
echo '{"title": "Studio", "layout": [{"type": "stat", "label": "Viewers", "value": "312"}]}' > card.json
inkbead push --body @card.json --tint purple
```

## run

```sh exit="any"
inkbead run --title "Nightly build" --tail 3 --alert-on-fail -- make release
```

The card says Running, then Done, or Exit 1 and the last line of the output, and how long it took. Your terminal shows what it always shows, and the exit code is the command's own.

| Option | What it does |
|---|---|
| `--title` | Names the card. Otherwise it is the command and its first argument |
| `--id` | Gives the card an id of your own. Otherwise every run gets a new one |
| `--after 2s` | Shows no card for a command that is done sooner. One that fails is always shown |
| `--tail 3` | Shows the last 1 to 4 lines when the command fails |
| `--alert-on-fail` | Opens the island with a sound when the command fails, if the user allows that |
| `--parse ffmpeg` | Reads progress from the output. It knows the formats of `pipe` |
| `--no-output` | Keeps the output off the card |
| `--public` | Says that anybody may read the card, as with `push`. It is so without it too |

If the app is not there, the command still runs. `run` says so once and carries on.

## pipe

```sh
ffmpeg -i in.mov -c:v mpeg4 out.mp4 2>&1 | inkbead pipe "Encode" --format ffmpeg
```

What comes in goes out again, so `pipe` can stand in the middle of a line. The card ends as failed when the program reports an error. `pipe` itself ends with 0, unless what it passes on cannot be written, on a full disk for example; use `set -o pipefail` if your script has to know.

| `--format` | Reads |
|---|---|
| `ffmpeg` | ffmpeg, which reports on the error output, so add `2>&1` |
| `yt-dlp` | yt-dlp, with its option `--newline` |
| `rsync` | rsync 3 with `--info=progress2`. The one that comes with macOS does not know that option. See below |
| `curl` | curl's own meter, which is on the error output as well |
| `docker` | `docker build --progress=plain`, also on the error output. It shows steps |
| `percent` | The last percentage in a line |
| `fraction` | The last `3/10` in a line. With `--total 10`, the last number |
| `ndjson` | A JSON object in each line, with the fields to change |
| `auto` | Knows ffmpeg, yt-dlp, rsync, curl, docker and JSON when it sees them, and takes the last percentage of anything else. This is what you get without `--format` |

For anything else, say with `--regex` where the numbers are. It needs a group named `pct`, or two named `cur` and `total`. A third one named `value` is shown beside the notch:

```sh
for i in 1 2 3; do echo "epoch $i of 3, loss 0.$i"; done |
  inkbead pipe "Training" --regex 'epoch (?<cur>\d+) of (?<total>\d+), loss (?<value>\S+)'
```

The rsync that comes with macOS shows how far each file is, not the whole copy. This counts its files:

```sh
rsync -a --progress ~/Documents/ /Volumes/Backup/Documents/ |
  inkbead pipe "Backup" --regex 'to-check=(?<cur>\d+)/(?<total>\d+)'
```

`--id` gives the card an id of your own. Without it, the same title is the same card.

## ask and wait

```sh tap="allow"
inkbead ask "Deploy to production?" --detail "git push origin main" --timeout 5m && ./deploy.sh
```

`--title` names the card, `--id` gives it an id, up to two `--action id=Label` are the buttons, and `--ok` names the one that ends with 0. `inkbead wait <id>` takes `--ok` and `--timeout` too, and waits as long as it takes if you give no time. A question is private: beside the notch there is only a hand and a dot, and while you are presenting its text and buttons are hidden. With `--public` it says Allow? there and hides nothing. [Buttons and questions](buttons-and-questions.md) explains both.

## widget

```sh
inkbead widget set players --title "Players" --value 412 --size 1x1 --tint green
inkbead widget remove players
```

`set` puts the widget into the list of those you can place on Home, or changes the one with that id. Without a `--title` it is called by its id. `--value` is one large value; in its place `--layout` or `--body` take the [blocks of a widget](home-widgets.md). `--size` is in cells of Home.

## list and events

```sh
inkbead push "Render" --progress 0.25
inkbead list
```

```text
render
ID      SOURCE  STATE    VALUE  TITLE   AGE
render  cli     running  25%    Render  0s
…
```

`list` shows the cards that the command sent, and `--all` those of every sender. `events` prints one JSON object per line until you press Control-C. When the app quits, it ends with 3. `--activity` keeps to one card, `--type action` to presses, and `--all` listens to the cards of every sender. Both leave out the cards of our plugins for YouTube and Twitch, because those services do not let us hand them on to other programs.

## timer

```sh skip="the test app has no clock of its own"
inkbead timer 25m --title Focus
inkbead timer stop
```

It is the same timer as the one in the island: 1 second to 24 hours. The command prints its id, and `inkbead timer stop <id>` stops that one. Without an id, the one you started last goes.

## tray

```sh skip="the test app has no file tray"
inkbead tray add report.pdf photos/
inkbead tray list
inkbead tray clear
```

`clear` empties the tray and never touches your own files. For a name that begins with a dash, write `inkbead tray add -- -draft.txt`.

## open

`inkbead open` opens the island. A word after it says where: `live`, `home` or `tray` for its tabs, `history`, `settings` with the name of a pane, as in `inkbead open settings api`, or `console` for the pane Advanced. `inkbead open --activity <id>` brings one card to the front.

## token

The local API asks programs that come over HTTP for a token. The command itself needs none.

| Command | What it does |
|---|---|
| `inkbead token show` | Prints the usual token |
| `inkbead token create <name>` | Makes one for a single program and prints it once |
| `inkbead token list` | Lists the ones you made, with the last four characters and when they were last used |
| `inkbead token revoke <name>` | Ends one, and the cards it sent |
| `inkbead token rotate` | Replaces the usual token. The old one works for another 24 hours, or stops at once with `--now` |

## hook

`inkbead hook install claude-code` and `inkbead hook install codex` let you answer a coding agent in the notch, and `uninstall` takes that back. With `--project` it is for the current folder only. `inkbead push` and `inkbead ask` have the option `--hook` for this, which the agent uses and you do not. See [Coding agents](coding-agents.md).

## new, dev, test, validate and publish

These are for making plugins. [Test and publish](test-and-publish.md) shows them one after the other.

| Option | What it does |
|---|---|
| `new <name> --kind recipe` | Says what to make: `recipe`, which it is without the option, `js` or `script` |
| `dev <folder> --simulate <file>` | Runs the plugin against one fixture, without the app and without the network |
| `dev <folder> --record` | Keeps a real answer of the service as a fixture |
| `dev <folder> --webhook <file>` | Hands the plugin this file as a webhook, after every save |
| `dev <folder> --once` | Stops after one run |
| `publish <folder> --dry-run` | Checks the plugin and shows the pull request, but sends nothing |
| `publish <folder> --not-a-key` | Goes on although an address in the plugin [looks as if it held a key](test-and-publish.md#send-it-to-the-plugin-store) |

## plugin

`inkbead plugin list` shows your plugins and how they are. `inkbead plugin install <id>` takes one from the store, and a folder, a zip or a recipe file will do as well. The app then shows what the plugin may do and waits for you. Only your own press there installs it. `inkbead plugin remove <id>` takes one out.

## config

```sh skip="needs the app"
inkbead config set quiet_hours.enabled on
inkbead config set quiet_hours.start_minute 22:30
```

`inkbead config list` prints every setting of the app and of your plugins, with what it takes. `inkbead config get <key>` prints one value and nothing else, for a script. A change shows at once. Some are for you alone, such as the switch of the local HTTP server and the host that a plugin asks. The list says so, and only the Settings window changes them.

## doctor

`inkbead doctor` checks the app, the socket, the token, the port and the command itself, and never changes anything. A line `feature` or `plugin` is there only when we have switched off a part of the app or a plugin for now, because it does harm or does not work with your macOS, and says why. [Troubleshooting](troubleshooting.md) goes through every line. `inkbead doctor --bundle` puts a report for a bug into a zip file in the current folder, and sends nothing.

## completion

```sh
inkbead completion zsh > _inkbead
```

For zsh, put the file into a folder of your `fpath`. It also takes `bash` and `fish`.

## Options for every command

| Option | What it does |
|---|---|
| `--json` | Prints the answer of the API instead of text for people. Use it in scripts, because the text may change |
| `--quiet` or `-q` | Prints no ids and no warnings. `pipe` then swallows what it reads |
| `--strict` | Turns every warning into an error |
| `--no-launch` | Does not start the app when it is not running |
| `--socket` | The path of another socket |
| `--remote` | Goes through the cloud. See below |
| `--device` | With `--remote`: the name or the id of one Mac, or `all` |

They stand before or after the command, but before the `--` of `run`. After `--`, words that begin with a dash are text: `inkbead push -- "-5 degrees"`.

## Through the cloud

`--remote` sends a card to all the Macs of a [cloud key](cloud-keys.md), which the command takes from `INKBEAD_API_KEY`:

```sh
export INKBEAD_API_KEY="ink_live_…"
inkbead push "Export" --progress 0.4 --remote
inkbead run --remote -- make release
```

It works with `push`, `update`, `end`, `list`, `ask`, `wait`, `events`, `run` and `pipe`. Without it, no card goes through the cloud, even if there is a key. A machine without the app has the [remote command](remote-command.md), which does the same.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | It worked. For `ask` and `wait`: the button that means yes |
| 1 | Something else went wrong. For `test`: a plugin did something else than its test says |
| 2 | The command was written wrongly |
| 3 | The app cannot be reached |
| 4 | The app did not accept the credential |
| 5 | There is no such card, plugin, setting or file |
| 6 | A field was refused, or a plugin has a mistake |
| 7 | A limit was reached. Try again later |
| 8 | A licence is needed |
| 10 | `ask` and `wait`: the other button |
| 11 | `ask` and `wait`: the card was dismissed, or is gone. `plugin install`: you did not allow it |
| 124 | `ask` and `wait`: nobody answered in time |

`run` ends with the code of the command it ran, 127 if there is no such command, 126 if it cannot be started, and 128 and the number of the signal if it was killed. When its output cannot be written, on a full disk for example, it ends with 1, even if the command itself said 0.

An error is one line on the error output, with its code in brackets:

```sh exit="6"
inkbead push "This title is much longer than forty characters are"
```

```text
inkbead: title is at most 40 characters (invalid_field)
```

## When the app is not running

`push`, `update`, `ask`, `run`, `pipe`, `open`, `timer`, `tray add`, `dev` and `plugin` start the app without bringing it to the front. They do not do so over SSH, with `--no-launch`, or while `INKBEAD_NO_LAUNCH` is `1`. `end` and `list` have nothing to do then, and end with 0.

`INKBEAD_SOCKET` names another socket, like `--socket`.
