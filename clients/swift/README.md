# InkbeadClient

Live activities in the notch of a Mac, from a Swift program on macOS 15 or later. No dependencies.

The whole repository is the package. In Xcode choose File › Add Package Dependencies… and enter `https://github.com/inkbead/plugins`, or Add Local… for a copy on your disk. In a `Package.swift`, with the copy in a folder `kit` beside yours:

```swift
dependencies: [.package(path: "../kit")],
targets: [.executableTarget(name: "Trainer", dependencies: [.product(name: "InkbeadClient", package: "kit")])]
```

Without a copy it is `.package(url: "https://github.com/inkbead/plugins", branch: "main")`, and `package: "plugins"`.

```swift
import InkbeadClient

let inkbead = try Inkbead()  // the app on this Mac

try await inkbead.push(ActivityDraft(id: "train", title: "Training", value: "12%", progress: 0.12))
try await inkbead.update("train", ActivityDraft(value: "40%", progress: 0.4))
try await inkbead.end("train")
```

To reach all your Macs, also from another one, pass a cloud key: `try Inkbead(key)`.

| Argument | Goes to |
|---|---|
| nothing | the app on this Mac, never the cloud, whatever the environment holds |
| `ink_local_…` | the app on this Mac |
| `ink_live_…` or `ink_test_…` | the cloud, which passes it on to your Macs |

An `ActivityDraft` has every field of an activity. `push` answers with the `activity` as the app stored it, and with `warnings` for what it had to change. `update` changes the fields that you give it; the ones in `removing: ["subtitle"]` go back to their defaults.

**In a sandboxed app** the token file is out of reach. Make a token in Settings › API and pass it, `try Inkbead(token)`, and give the app the entitlement `com.apple.security.network.client`.

## Show work

```swift
try await inkbead.run("Training") { card in
    for epoch in 1...epochs {
        try await train(epoch)
        try await card.update(ActivityDraft(progress: Double(epoch) / Double(epochs)))
    }
}
```

The activity says Running, then Done or Failed, and how long it took. An error passes through, and so does the result. The work stays on the actor that it was started from.

## Ask, and wait for a press

```swift
if try await inkbead.ask(title: "Deploy", question: "Ship build 214?") == "allow" {
    try await ship()
}
```

The answer is the id of the pressed button. It is nil when nobody pressed one within `timeout` (two minutes by default) or the question was dismissed. For buttons of your own, at most two: `actions: [Action(id: "later", label: "Later"), Action(id: "now", label: "Now")]`. Cancelling the task takes the question away.

An activity you push can have buttons too, as long as something listens for the presses. So open the events first:

```swift
let events = try await inkbead.events()
try await inkbead.push(ActivityDraft(id: "build", title: "Build failed", state: .needsAction, actions: [Action(id: "retry", label: "Retry")]))
for try await event in events where event.action == "retry" {
    try await retry()
}
```

A lost connection is opened again and asks for what it missed. If some of that is gone, it calls the `onReset` that you passed to `events`: call `list()` again then. The stream closes when you let go of it, or cancel the task that reads it. `waitFor(id)` waits for one press on one activity.

## Widgets

```swift
let subscribers = StatBlock(label: "Subscribers", value: "48,203")
try await inkbead.widget.set(Widget(id: "subs", title: "Subscribers", layout: .uniform([LayoutBlock(.stat(subscribers))])))
```

This puts a widget on Home, on this Mac only. `inkbead.widget.remove("subs")` takes it away.

## When something is wrong

- No app, or no way to the cloud: an `InkbeadUnavailableError`. In a program that also runs where there is no app, `try Inkbead(optional: true)` does nothing instead, and `run` still does the work.
- Any other refusal: an `InkbeadError` with `status`, `code` and, for a wrong field, `field`.
- The cloud is asked again, up to three times, when it is busy or the network fails. Each try carries the same `Idempotency-Key`, so nothing happens twice. If it asks for more than a minute, you get the error at once, with `retryAfter` in seconds.

## Callbacks

A cloud key can have a callback address, called with every press. Check that a call is the cloud's, on the raw body:

```swift
let event = try verifyCallback(headers: headers, body: body, secret: secret)
```

It throws an `InkbeadError` with the code `badSignature` when the call is not signed with your secret, or is older than five minutes. The same press can still come twice, from the cloud or from someone who recorded the call, so act once for each `eventID`.

## Test

`swift test`, in the root of the repository, runs the kit's conformance files against the app in test mode and the cloud's local server. It needs node and both of them: `INKBEAD_APP` names the app's debug build and `INKBEAD_CLOUD` the backend's folder. See the top of `clients/js/test/world.js`.

`Sources/InkbeadModel`, `Connection.swift` and `InkbeadClient.swift` are the app's own files. In the app's repository, a test keeps the two copies equal.
