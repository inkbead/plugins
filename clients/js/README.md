# inkbead

Live activities in the notch of a Mac, from JavaScript. Works in node 22 or later, bun and deno. No dependencies.

Add it from the kit; it is not on npm. With the kit beside your project:

```sh
npm install ../kit/clients/js
```

```js
import { Inkbead } from "inkbead";

const inkbead = new Inkbead(); // the app on this Mac

await inkbead.push({ id: "deploy", title: "Deploy", progress: 0.4, value: "40%" });
await inkbead.update("deploy", { progress: 0.9, value: "90%" });
await inkbead.end("deploy");
```

From another machine, pass a cloud key: `new Inkbead(process.env.INKBEAD_API_KEY)`.

| Argument | Goes to |
|---|---|
| nothing | the app on this Mac, never the cloud, whatever the environment holds |
| `ink_local_…` | the app on this Mac, over HTTP |
| `ink_live_…` or `ink_test_…` | the cloud, which passes it on to your Macs |

`push` takes every field of an activity; your editor knows them from the types. The answer is the activity as the app stored it, with `warnings` for what it had to change.

## Ask, and wait for a press

```js
const answer = await inkbead.ask({ title: "Deploy", question: "Ship build 214?" });
if (answer === "allow") await ship();
```

The answer is the id of the pressed button. It is null when nobody pressed one within `timeoutMs` (two minutes by default) or the question was dismissed. For buttons of your own, at most two: `actions: [{ id: "later", label: "Later" }, { id: "now", label: "Now" }]`.

A card you push can have buttons too, as long as something listens for the presses. So open the events first:

```js
const events = inkbead.events();
await inkbead.push({ id: "build", title: "Build failed", state: "needs_action", actions: [{ id: "retry", label: "Retry" }] });
for await (const event of events) {
  if (event.type === "action" && event.action === "retry") retry();
}
```

A lost connection is opened again and asks for what it missed. An event of the type `reset` says that some events may be gone: call `list()` again. `waitFor(id)` waits for one press on one card.

## Show work

```js
await inkbead.run("Nightly import", async ({ update }) => {
  for (const [i, file] of files.entries()) {
    await load(file);
    await update({ progress: (i + 1) / files.length });
  }
});
```

The card says Running, then Done or Failed, and how long it took. The result or the error of the work comes back to you.

## Widgets

`inkbead.widget.set("subs", { title: "Subscribers", layout: [{ type: "stat", label: "Subscribers", value: "48,203" }] })` puts a widget on Home, on this Mac only. `inkbead.widget.remove("subs")` takes it away.

## When something is wrong

- No app, or no way to the cloud: an `InkbeadUnavailableError`. In a script that also runs where there is no Mac, `new Inkbead(undefined, { optional: true })` does nothing instead, and `run` still runs the work.
- Any other refusal: an `InkbeadError` with `status`, `code` and, for a wrong field, `field`.
- The cloud is asked again, up to three times, when it is busy or the network fails. Each try carries the same `Idempotency-Key`, so nothing happens twice. If it asks for more than a minute, you get the error at once, with `retryAfter` in seconds.

## Callbacks

A cloud key can have a callback address, called with every press. Check that a call is the cloud's, on the raw body:

```js
import { verifyCallback } from "inkbead";

const event = await verifyCallback(request.headers, await request.text(), process.env.CALLBACK_SECRET);
```

It throws an `InkbeadError` with the code `bad_signature` when the call is not signed with your secret, or is older than five minutes. The same press can still come twice, from the cloud or from someone who recorded the call, so act once for each `event_id`.

## In a browser

Only with a cloud key, and only where the key stays private, such as an extension that has permission for the cloud's address. A key in a web page belongs to everyone who opens the page, and the cloud lets no page read its answers.

## Test

`npm test` runs the kit's conformance files against the app in test mode and the cloud's local server. It needs both: `INKBEAD_APP` names the app's debug build and `INKBEAD_CLOUD` the backend's folder. See the top of `test/world.js`.
