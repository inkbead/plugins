---
title: Remote command line
summary: The same inkbead command on a server, a build machine or in a container, with cards on your Mac.
section: Send
order: 27
---

The remote command is one file that needs Python 3.9 or later, on Linux or macOS, and nothing else. It takes the words of [the command line](command-line.md) and sends the cards through the cloud. On a Mac that has the app, use the app's own command: there nothing leaves the Mac, unless you add [`--remote`](command-line.md#through-the-cloud).

## Set it up

1. Make a [cloud key](cloud-keys.md) with the permission Push. Add Actions if the machine should ask questions, and Read if it should list its cards.
2. Copy the file `inkbead` from the kit's folder [cli-remote](../cli-remote) to a folder in the `PATH` of that machine:

```sh remote
install -m 755 ../kit/cli-remote/inkbead /usr/local/bin/inkbead
export INKBEAD_API_KEY="ink_live_…"
inkbead push "Hello from the server"
```

```text
hello-from-the-server
```

## Use it

```sh remote tap="allow"
inkbead push "Backup" --progress 0.5
inkbead update backup --progress 0.8 --subtitle "1.2 GB"
inkbead end backup

inkbead run --title "Nightly backup" --tail 3 -- ./backup.sh
ffmpeg -i in.mov -c:v mpeg4 out.mp4 2>&1 | inkbead pipe "Encode"
inkbead ask "Deploy to production?" --timeout 10m && ./deploy.sh
```

`run` and `pipe` never get in the way of the work. The output passes through, `run` ends with the exit code of the command, and with no key or no network they say so once and carry on.

## In GitHub Actions

Put the file into your repository, and the key into its secrets as `INKBEAD_API_KEY`:

```sh
mkdir -p tools && cp ../kit/cli-remote/inkbead tools/
```

Then this workflow shows its tests on your Mac:

```yaml remote
name: Tests
on: push
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Test
        env:
          INKBEAD_API_KEY: ${{ secrets.INKBEAD_API_KEY }}
        run: tools/inkbead run --title "Tests of ${GITHUB_REF_NAME:0:31}" --alert-on-fail --tail 3 -- npm test
```

A title can have 40 characters, so a long branch name is cut. Without the secret, as in a fork, the tests run as before and show no card. To watch the runs of a repository without a change to its workflows, use the plugin [Workflow runs](../plugins/inkbead.github-actions).

## What leaves the machine

- What you write in the command.
- With `run`: the title, or else the name of the command and its first argument, how long it took, and its exit code. None of its output, unless you ask for it with `--tail` or `--parse`.
- With `pipe`: the progress it finds, with the speed or the step beside it. Lines that are JSON objects go out as they are, because they are taken as fields of the card.

It all goes to one address, `https://api.inkbead.app`, and through the proxy in `HTTPS_PROXY` if there is one. A machine behind a firewall needs that address and nothing else.

## Several Macs

A card goes to every Mac that the key reaches, and the first answer counts. `--device studio` picks one of them.

## What is different

- `open`, `timer`, `tray`, `token`, `doctor`, `completion` and `hook` need the app, so they are refused with the exit code 2.
- With no network, `end` and `list` fail with 3 instead of doing nothing.
- A `run` that is killed with `kill -9` leaves its card at Running until you dismiss it. The app would see that by itself, but the cloud cannot.

The [exit codes](command-line.md#exit-codes) are the same.
