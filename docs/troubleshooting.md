---
title: Troubleshooting
summary: What the doctor command says, what to do about it, and where to look when a card does not show.
section: The app
order: 54
---

Start with this. It changes nothing, and it does not start the app:

```sh exit="any"
inkbead doctor
```

Each line begins with `ok`, `warn` or `fail`. `--json` prints the same for a script, and the exit code is 1 when one of them is `fail`.

| Line | What it looks at | When it is not `ok` |
|---|---|---|
| `cli` | The command itself, its version and where it is | It always is |
| `app` | Whether the app answers, and with the same version | **not running**: open the app. **Another version**: quit the app and open it again, so that both are the newest |
| `socket` | The private way from the command to the app. Only you may use it | Quit the app and open it again. It sets the permissions right |
| `token` | The file with the default token of the [local API](local-api.md) | The same |
| `port` | The port of the local API: 47317, or the one you chose | **held by** another program: choose another port in **Settings › API**, and give it to your programs. **nothing listens**: turn on **Local HTTP server** there. The command works without it |
| `path` | Which `inkbead` your terminal finds | **not on PATH**: press **Install** in **Settings › API**, then **Copy Line** if it is there and paste that into Terminal, and open a new Terminal window. **another copy**: remove the old one, whose address is in the line |
| `scheme` | Which app opens [`inkbead://` links](url-scheme.md) | Another app has taken them. Links do not reach Inkbead then, and everything else does |
| `feature` | Only there when something is switched off for now, because it does not work with your macOS. The line says why | Nothing. It comes back by itself, or with the next update |
| `plugin` | Only there for a plugin that is paused, with the reason | Its page in **Settings › Plugins** says what to do |
| `island.occupancy` and other names with a dot | Parts of the app that can be switched off one by one, as the open app has them | It always is. **Off** says why: by you under **Settings › Advanced**, or because it is off by default |

If the terminal says that it cannot find `inkbead` at all, it is the same as **not on PATH**.

## A card does not show

```sh
inkbead push "Hello"
inkbead list
```

- **`push` prints an error.** It names the field, or the reason. [Limits and errors](limits-and-errors.md) has them all.
- **`push` prints a warning.** The card is there, without the part that the warning names. With `--strict` it is refused instead.
- **`list` has the card, but it is not beside the notch.** Only one or two cards fit there. Point at the notch to see the others. Cards of a sender that is on **Mute** or **Ambient** in **Settings › Sources** never come to the front by themselves.
- **The card is gone already.** A finished one leaves after 4 seconds, and any other when its `ttl` is over.
- **The island does not open by itself.** Most cards do not open it: [this table](activity.md#when-it-opens-the-island) says which do. It also stays closed during quiet hours, while you have chosen **Pause** in the menu bar, and for a sender that is muted.
- **There is no island at all.** An app fills the display, or you are presenting. **Settings › Displays** and **Settings › Privacy** say what the island does then.

## A press does nothing

A button sends the press to the program that showed the card, and that program has to be there to hear it. A question that nobody listens to for a minute ends with **No reply**. [Buttons on any card](buttons-and-questions.md#buttons-on-any-card) says how a program listens.

## A webhook does not arrive

The answer to the request has a `status`:

| `status` | What it means |
|---|---|
| `sent` | It went to your Mac. If no card shows, the Mac refused it, or the message has a format of its own and the plugin that reads it is not installed |
| `queued` | Your Mac is away. It gets the card when it is back, within 24 hours |
| `dropped` | Nobody gets it. The month's requests are used up, or your Mac is away and does not hold pushes |

An answer with an error names the field, as the command does. **Settings › Cloud** shows whether your Mac is connected.

## A plugin does not work

Its page in **Settings › Plugins** says why:

| State | What to do |
|---|---|
| **Needs set-up** | Fill in what its settings ask for |
| **Check key** | The service refused the key. Make a new one there |
| **Sign in** | Sign in again. A service lets go of a sign-in after some time |
| **Not working** | Open the **Log**. It has the plugin's messages and the sites it asked |
| **Needs your approval** | A new version wants more than the last one. Read what, and decide |
| **Paused** | It made mistakes again and again, or you or the list of broken plugins stopped it. The page says which |

**Check Connection** tries it at once. `inkbead plugin list` prints the state of all your plugins.

## Report a bug

`inkbead doctor --bundle` puts these checks, the app's own report and its log into a zip file in the current folder. It has no tokens and nothing of your cards, it calls your home folder `~`, and it is sent to nobody. Read it, then attach it to an issue. A security problem is not for an issue; [SECURITY.md](../SECURITY.md) says where it goes.
