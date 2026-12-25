# inkbead for machines without the app

Live activities on your Macs from a server, a build machine or a container. It is one file that needs Python 3.9 or later on macOS or Linux, and nothing else. On a Mac with the app, use the app's own command: it takes the same words, and nothing leaves the Mac.

Copy the file `inkbead` from this folder to a place in your `PATH`, such as `/usr/local/bin`. It finds your key in the environment:

```sh
export INKBEAD_API_KEY=ink_live_…

inkbead push "Backup" --progress 0.5                    # shows a card, and prints its id
inkbead update backup --progress 0.8 --subtitle "1.2 GB"
inkbead end backup

inkbead run -- ./backup.sh                              # Running, then Done or Exit 1, and how long it took
ffmpeg -i in.mov out.mp4 2>&1 | inkbead pipe "Encode"   # the progress that a tool prints
inkbead ask "Deploy to production?" && ./deploy.sh      # waits for a press in the notch
```

`inkbead help` lists the commands, and `inkbead help push` the options of one.

`run` and `pipe` never get in the way of the work. The output passes through unchanged, `run` ends with the command's own exit code, and when there is no key or no network they say so in one line and carry on.

## What leaves this machine

- What you put in the command.
- With `run`: the name of the command and its first argument, unless you give a `--title`; how long it took; its exit code. None of its output, unless you ask for it. `--tail 3` sends the last three lines of a command that failed. `--parse auto` sends the progress it finds, with the speed or the step beside it.
- With `pipe`: the progress it finds, with the speed or the step beside it. Lines that are JSON objects are sent as they are, because they are taken as fields of the card.

Everything goes to one address, through `HTTPS_PROXY` if there is one.

## Several Macs

A key can reach more than one. Without `--device`, a card goes to all of them, and the first press answers a question. `--device studio` picks one; `inkbead list` shows their names once there are cards on several.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | It worked. For `ask` and `wait`: the last button was pressed, or the one named by `--ok` |
| 1 | Another error |
| 2 | A mistake in the command |
| 3 | The cloud cannot be reached |
| 4 | No key, or one that may not do this |
| 5 | There is no such card |
| 6 | A field is wrong, or the card too large |
| 7 | A limit was hit |
| 8 | A licence is needed |
| 10 | `ask` and `wait`: another button was pressed |
| 11 | `ask` and `wait`: dismissed, or ended without a press |
| 124 | `ask` and `wait`: the time ran out |
| 126 | `run`: the command cannot be started |
| 127 | `run`: there is no such command |
| any | `run`: the command's own, or 128 and the signal that ended it |

## What is not the same as in the app's command

- `open`, `timer`, `tray`, `token`, `doctor`, `completion`, `hook` and `--socket` need the app, so they are refused. `--remote` and `--no-launch` are taken and change nothing.
- A `run` or `pipe` that is killed with `kill -9` leaves its card at Running until you dismiss it. The app sees that by itself; the cloud cannot.
- `end` and `list` fail when the cloud cannot be reached. The app's command takes an app that is not running for an empty notch.
- `--regex` takes Python's patterns. Named groups may be written `(?<pct>…)` or `(?P<pct>…)`.

## Test

`python3 -m unittest discover tests` gives this command and the app's own the same arguments and compares what they print, how they end and what the notch shows. It needs node, the app's debug build and the backend: `INKBEAD_CLI` names the app's command, and for `INKBEAD_APP` and `INKBEAD_CLOUD` see the top of `clients/js/test/world.js`.

To teach `pipe` another tool, add its patterns to `Parser` and lines that the tool really printed to `ParserTest`. That part needs only Python: `python3 -m unittest tests.test_cli.ParserTest`.

The block between the dashed lines is `clients/python/inkbead/_core.py`, copied. Change it there.
