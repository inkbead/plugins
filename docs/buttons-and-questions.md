---
title: Buttons and questions
summary: Ask something in the notch and wait for the answer, or put buttons on a card.
section: Cards
order: 13
---

## Ask from a script

```sh tap="deploy"
if inkbead ask "Ship build 214 to production?" --title Deploy --detail "git push origin main" \
    --action wait="Not now" --action deploy="Deploy"; then
  echo "shipping"
fi
```

```text
deploy
shipping
```

The island opens with the question and the two buttons. The command prints the id of the button that is pressed. Its exit code is 0 when that is the last button, or the one that `--ok` names:

| Exit code | What happened |
|---|---|
| 0 | The last button was pressed, or the one named by `--ok` |
| 10 | The other button |
| 11 | The card was dismissed, or is gone |
| 124 | Nobody answered within `--timeout`, which is 2 minutes unless you say otherwise. The question is taken back |

Without `--action` the buttons are Deny and Allow once. Put into `--detail` exactly what the answer is about, such as the command that will run: up to 500 characters and 6 lines. The card has room for 8 lines of about 49 characters. If the text is longer, the card says how many lines follow, and the first press on a button shows them instead of answering. A question lives for 10 minutes at most, whatever `--timeout` says.

## Ask from a program

```js tap="allow"
import { Inkbead } from "inkbead";

const answer = await new Inkbead().ask({ title: "Deploy", question: "Ship build 214?" });
console.log(answer === "allow" ? "shipping" : "not now");
```

```python tap="allow"
from inkbead import Inkbead

answer = Inkbead().ask("Deploy", "Ship build 214?")
print("shipping" if answer == "allow" else "not now")
```

The answer is the id of the button, or nothing when nobody answered. [Client libraries](client-libraries.md) says where the libraries come from.

## Buttons on any card

A card has at most two buttons:

| Field | What it is |
|---|---|
| `id` | Comes back to you when the button is pressed: 1 to 32 of `a-z`, `0-9`, `_` and `-`, different for each button |
| `label` | The words on it, at most 24 characters |
| `style` | `default`, `primary` or `danger`. If no button has a style, the last one is `primary` |
| `url` | Opens when the button is pressed |

A button with a `url` needs nobody to listen for it:

```json kind="activity"
{
  "title": "Pull request 214",
  "subtitle": "All checks passed",
  "actions": [
    { "id": "open", "label": "Open", "url": "https://example.com/pull/214" }
  ]
}
```

A button without one needs somebody who hears the press. So open the events first, and send the card after that. If nobody listens, the card is refused with `no_delivery_route`.

```js tap="retry"
import { Inkbead } from "inkbead";

const inkbead = new Inkbead();
const events = inkbead.events();
await inkbead.push({
  id: "build",
  title: "Build failed",
  state: "needs_action",
  actions: [{ id: "retry", label: "Retry" }],
});
for await (const event of events) {
  if (event.type === "action" && event.action === "retry") break;
}
await inkbead.update("build", { state: "running", actions: null });
```

## Events

`inkbead events` prints what happens to your cards, one JSON object per line, until you stop it. The [local API](local-api.md) and the libraries have the same events.

```sh tap="retry"
inkbead events --type action > presses.jsonl &
sleep 1
inkbead push "Build failed" --state needs_action --action retry=Retry
inkbead wait build-failed
cat presses.jsonl
kill %1
```

```text
build-failed
retry
{"action":"retry","activity":"build-failed","at":"…","event_id":"evt_…","type":"action"}
```

| `type` | What happened |
|---|---|
| `action` | A button was pressed. `action` is its id |
| `dismiss` | The user dismissed the card |
| `expired` | Its `ttl` ran out |
| `ended` | It ended without a press: you ended it, or its sender went away |

A widget with a block of `buttons` sends `action` too, with its id as `widget` in place of `activity`.

`inkbead wait` waits for a press on a card that is already there, whichever program sent it, and ends with the same exit codes as `inkbead ask`.

Give every question an `id` of its own, as `ask` does. Through the cloud a press can reach you late, when the Mac was away, and under an `id` used before it would pass for the answer to the newer question.

## What you owe the user

A card with the state `needs_action` shows after a press which button it was, and waits for you. Send an update or end the card within 10 seconds, so that it says what came of it. If you send nothing, it ends as done with the words of the button. If nobody was listening any more, the press is kept for a minute, and then the card ends as failed and says No reply.

On a card with any other state, a button sends its event and changes nothing. Pause on a running download, for example, can be pressed again and again.

## What you can rely on

- Only a real click or key press in the island counts as an answer. No link, script, shortcut or plugin can press a button.
- For the first 0.4 seconds after a question appears, presses are ignored, so nobody answers something that has just moved under the pointer. When the text or the buttons of a question on the screen change, it is 1.5 seconds. So do not count down in them: use `value` for that.
- Nobody answers a question before its last line was on the screen.
- `detail` is shown as it is. Hidden characters, such as those that turn the direction of writing around, are drawn as their code.
- A question is [`sensitive`](activity.md#what-it-does): beside the notch there is a dot in place of its value, and while the user is presenting, its text and buttons are not shown. If anybody may read it, send `"sensitive": false`, or `--public` with `inkbead ask`.
- Links with `inkbead://` cannot ask questions or carry buttons, and a webhook can only once the user allows it.
