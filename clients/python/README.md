# inkbead

Live activities in the notch of a Mac, from Python 3.9 or later. No dependencies.

Add it from the kit; it is not on PyPI. With the kit beside your project:

```sh
pip install ../kit/clients/python
```

```python
from inkbead import Inkbead

inkbead = Inkbead()  # the app on this Mac

inkbead.push(id="train", title="Training", progress=0.12, value="12%")
inkbead.update("train", progress=0.4, value="40%")
inkbead.end("train")
```

From another machine, pass a cloud key: `Inkbead(os.environ["INKBEAD_API_KEY"])`.

| Argument | Goes to |
|---|---|
| nothing | the app on this Mac, never the cloud, whatever the environment holds |
| `ink_local_…` | the app on this Mac, over HTTP |
| `ink_live_…` or `ink_test_…` | the cloud, which passes it on to your Macs, through `HTTPS_PROXY` if there is one |

`push` takes every field of an activity; your editor knows them from the types. The answer is the activity as the app stored it, with `warnings` for what it had to change.

## Show work

```python
with inkbead.activity("Training") as card:
    for epoch in range(epochs):
        train(epoch)
        card.update(progress=(epoch + 1) / epochs)
```

The card says Running, then Done or Failed, and how long it took. An exception passes through. `inkbead.run("Training", work)` does the same for a function that takes the card, and returns its result.

## Ask, and wait for a press

```python
if inkbead.ask("Deploy", "Ship build 214?") == "allow":
    ship()
```

The answer is the id of the pressed button. It is None when nobody pressed one within `timeout` seconds (two minutes by default) or the question was dismissed. For buttons of your own, at most two: `actions=[{"id": "later", "label": "Later"}, {"id": "now", "label": "Now"}]`.

A card you push can have buttons too, as long as something listens for the presses. So open the events first:

```python
events = inkbead.events()
inkbead.push(id="build", title="Build failed", state="needs_action", actions=[{"id": "retry", "label": "Retry"}])
for event in events:
    if event["type"] == "action" and event["action"] == "retry":
        retry()
```

A lost connection is opened again and asks for what it missed. An event of the type `reset` says that some events may be gone: call `list()` again. `events.close()` ends it. `wait_for(id)` waits for one press on one card.

## Widgets

`inkbead.widget.set("subs", title="Subscribers", layout=[{"type": "stat", "label": "Subscribers", "value": "48,203"}])` puts a widget on Home, on this Mac only. `inkbead.widget.remove("subs")` takes it away.

## When something is wrong

- No app, or no way to the cloud: an `InkbeadUnavailableError`. In a script that also runs where there is no Mac, `Inkbead(optional=True)` does nothing instead, and `with inkbead.activity(…)` still runs its block.
- Any other refusal: an `InkbeadError` with `status`, `code` and, for a wrong field, `field`.
- The cloud is asked again, up to three times, when it is busy or the network fails. Each try carries the same `Idempotency-Key`, so nothing happens twice. If it asks for more than a minute, you get the error at once, with `retry_after` in seconds.

## Callbacks

A cloud key can have a callback address, called with every press. Check that a call is the cloud's, on the raw body:

```python
from inkbead import verify_callback

event = verify_callback(request.headers, request.get_data(), os.environ["CALLBACK_SECRET"])
```

It raises an `InkbeadError` with the code `bad_signature` when the call is not signed with your secret, or is older than five minutes. The same press can still come twice, from the cloud or from someone who recorded the call, so act once for each `event_id`.

## Test

`python3 -m unittest discover tests` runs the kit's conformance files against the app in test mode and the cloud's local server. It needs node and both of them: `INKBEAD_APP` names the app's debug build and `INKBEAD_CLOUD` the backend's folder. See the top of `clients/js/test/world.js`.
