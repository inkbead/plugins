---
title: Client libraries
summary: Cards from JavaScript, Python and Swift, with the waiting, the retries and the signatures done for you.
section: Send
order: 26
---

Each library is one folder of the [kit](../clients) with no dependencies.

| Language | Needs | Add it, with the kit beside your project |
|---|---|---|
| JavaScript | Node 22, Bun or Deno | `npm install ../kit/clients/js` |
| Python | Python 3.9 | `pip install ../kit/clients/python` |
| Swift | macOS 15 | `.package(path: "../kit")` in Package.swift, or in Xcode **File › Add Package Dependencies…** with the address of the kit |

## Send, change and end

```js
import { Inkbead } from "inkbead";

const inkbead = new Inkbead();
await inkbead.push({ id: "deploy", title: "Deploy", progress: 0.4, value: "40%" });
await inkbead.update("deploy", { progress: 0.9, value: "90%" });
await inkbead.end("deploy");
```

```python
from inkbead import Inkbead

inkbead = Inkbead()
inkbead.push(id="train", title="Training", progress=0.12, value="12%")
inkbead.update("train", progress=0.4, value="40%")
inkbead.end("train")
```

```swift file="Sources/Trainer/main.swift"
import InkbeadClient

let inkbead = try Inkbead()
try await inkbead.push(ActivityDraft(id: "train", title: "Training", value: "12%", progress: 0.12))
try await inkbead.update("train", ActivityDraft(value: "40%", progress: 0.4))
try await inkbead.end("train")

let result = try await inkbead.run("Import") { card in
    for step in 1...4 {
        try await card.update(ActivityDraft(progress: Double(step) / 4))
    }
    return "4 files"
}
print(result)
```

That program needs this beside it:

```swift file="Package.swift"
// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Trainer",
    platforms: [.macOS(.v15)],
    dependencies: [.package(path: "../kit")],
    targets: [.executableTarget(name: "Trainer", dependencies: [.product(name: "InkbeadClient", package: "kit")])]
)
```

```sh
swift run --quiet Trainer
```

```text
4 files
```

A push takes every field of [the activity object](activity.md), and your editor knows them. The answer is the card as the app stored it, with `warnings` for what it had to change.

## Where cards go

| You pass | They go to |
|---|---|
| Nothing | The app on this Mac. Never the cloud, whatever the environment holds |
| `ink_local_…` | The app on this Mac, over HTTP. Make such a token in **Settings › API** |
| `ink_live_…` or `ink_test_…` | The [cloud](cloud-keys.md), and from there your Macs |

The Swift library always uses HTTP. So **Local HTTP server** has to be on in **Settings › API**, and a port other than 47317 goes in as `baseURL`. A sandboxed Mac app also needs a token of its own and the entitlement `com.apple.security.network.client`.

## Every call

| | JavaScript | Python | Swift |
|---|---|---|---|
| Send a card | `push({…})` | `push(id=…, title=…)` | `push(ActivityDraft(…))` |
| Change some fields | `update(id, {…})` | `update(id, progress=…)` | `update(id, ActivityDraft(…))` |
| Clear a field | `update(id, {subtitle: null})` | `update(id, subtitle=None)` | `update(id, ActivityDraft(), removing: ["subtitle"])` |
| End it | `end(id)`, `end(id, {state: "failed"})` | `end(id)`, `end(id, state="failed")` | `end(id)`, `end(id, state: .failed)` |
| Your live cards | `list()` | `list()` | `list()` |
| Show work | `run(title, work)` | `run(title, work)`, `with activity(title)` | `run(title) { card in … }` |
| Ask and wait | `ask({title, question})` | `ask(title, question)` | `ask(title:question:)` |
| Wait for one press | `waitFor(id)` | `wait_for(id)` | `waitFor(id)` |
| Every press | `events()` | `events()` | `events()` |
| Check a callback | `verifyCallback(…)` | `verify_callback(…)` | `verifyCallback(headers:body:secret:)` |

`ask` waits two minutes unless you say otherwise: `timeoutMs`, `timeout` in seconds, or `timeout: .seconds(…)`. It returns the `id` of the button, or nothing if nobody answered. [Buttons and questions](buttons-and-questions.md) has examples.

## Show work

`run` puts a card up while your code runs. The card says Running, then Done or Failed, and how long it took. Your result, or your error, comes back to you.

```js
import { Inkbead } from "inkbead";

const files = ["a.csv", "b.csv", "c.csv"];
const rows = await new Inkbead().run("Import", async ({ update }) => {
  for (const [index, file] of files.entries()) {
    // … load the file …
    await update({ subtitle: file, progress: (index + 1) / files.length });
  }
  return 1200;
});
console.log(rows);
```

```text
1200
```

```python
from inkbead import Inkbead

epochs = 3
with Inkbead().activity("Training") as card:
    for epoch in range(epochs):
        # … train …
        card.update(progress=(epoch + 1) / epochs, value=f"{epoch + 1}/{epochs}")
```

## When the app is not there

By default a call fails with `InkbeadUnavailableError`. A script that also runs where there is no Mac can say that cards are optional. Then every call does nothing, and `run` still does the work:

| Language | Cards are optional |
|---|---|
| JavaScript | `new Inkbead(undefined, { optional: true })` |
| Python | `Inkbead(optional=True)` |
| Swift | `try Inkbead(optional: true)` |

Everything else that goes wrong is an `InkbeadError` with `status`, `code` and, for a wrong field, `field`. [Limits and errors](limits-and-errors.md) lists the codes. When the cloud is busy or the network fails, the library tries again, up to three times, with the same `Idempotency-Key`, so nothing happens twice.

## In a browser

Use a library in a web page only with a cloud key, and only where nobody else gets the page, such as an extension of your own. A key in a public page belongs to everyone who opens it.

## Another language

Any language that can send a web request can send a card: [the local API](local-api.md) and [cloud keys](cloud-keys.md) show the requests, and [openapi.yaml](../schema/openapi.yaml) describes both for tools that generate code. The files in [conformance](../conformance) say what every library has to do, case by case.
