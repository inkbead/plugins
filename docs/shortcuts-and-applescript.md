---
title: Shortcuts and AppleScript
summary: Show cards and ask questions from the Shortcuts app, from Siri and from AppleScript.
section: Send
order: 23
---

## Actions in Shortcuts

Open the Shortcuts app and search for Inkbead. There are eight actions:

| Action | What it does | What it hands on |
|---|---|---|
| **Push Activity** | Shows a card. Give it a title and whatever else you like: subtitle, value, progress, icon, tint, buttons, a link | The card |
| **Update Activity** | Changes what you fill in and leaves the rest | The card |
| **End Activity** | Ends a card as Done, Failed or Removed | |
| **Ask in Inkbead** | Asks a question with one or two buttons and waits for the answer, 2 minutes unless you say otherwise | The button |
| **Wait for Button Click** | Waits for a press on a card that has buttons | The button |
| **Start Timer** | Starts a timer, 5 minutes unless you say otherwise | The timer |
| **Stop Timer** | Stops the timer you pick, or the one started last | |
| **Add to Tray** | Puts files into the [file tray](file-tray.md) | How many |

The button is its label in lower case with dashes: Allow Once becomes `allow-once`. Compare with that in an If action. If nobody answers in time, the shortcut stops with an error.

Shortcuts sees and changes only the cards that Shortcuts sent.

You can say to Siri: Start a timer in Inkbead, or: Stop the timer in Inkbead.

## Run a shortcut from a card

**Settings › Automations** turns it around: when a button is pressed on a card, one of your shortcuts runs. A rule names the button, and if you like the sender and the id of the card, in which `*` stands for any characters. The shortcut gets the press as its input, in JSON:

```json kind="event"
{ "type": "action", "activity": "deploy-42", "action": "approve", "event_id": "evt_01JFK2", "at": "2026-12-21T19:30:00Z" }
```

Only your own press starts it. Up to four shortcuts run at a time, each for five minutes at most.

## AppleScript

```applescript skip="needs the app and the user's permission"
tell application "Inkbead"
  push activity "Export" with properties {progress:0.64, tint:"blue"}
  update activity "export" with properties {progress:0.9, subtitle:"Almost there"}
  end activity "export" final state done
end tell
```

The first time a script does this, macOS asks whether it may control Inkbead. `push activity` takes the title, the other two the id, which is the title in lower case with dashes unless you give one.

```applescript skip="needs the app and the user's permission"
tell application "Inkbead"
  set answer to ask "Deploy to production?" detail "git push origin main" buttons {"Cancel", "Deploy"} timeout 120
  if answer is "deploy" then
    do shell script "~/bin/deploy"
  end if
end tell
```

`ask` waits up to the `timeout` in seconds, 120 unless you say otherwise. AppleScript itself gives up on any command after two minutes, so put `with timeout of 600 seconds` around a longer wait. When nobody answers, the script gets the error -1712.

| | |
|---|---|
| Properties of a card | `id`, `title`, `subtitle`, `detail`, `value`, `progress`, `status`, `template`, `icon`, `tint`, `state`, `priority`, `expiry` in seconds, `link` |
| `state` | `running`, `needs action`, `done`, `failed` |
| `priority` | `low`, `normal`, `high` |
| `final state` | `done`, `failed`, `removed` |
| The cards that scripts sent | `get title of every live activity` |

The same in JavaScript for Automation:

```js skip="needs the app and the user's permission"
const app = Application("Inkbead");
app.pushActivity("Export", { withProperties: { progress: 0.64, tint: "blue" } });
```

## Hotkeys

Under **Settings › Hotkeys** you choose keys that open and close the island, open Home or the file tray, bring the next card to the front, use the island with the keyboard, switch Pause or Presenting on, and start a timer. They work in every app, and never press a button on a card.
