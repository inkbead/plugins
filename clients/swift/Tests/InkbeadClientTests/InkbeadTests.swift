import Foundation
import Testing
@testable import InkbeadClient
@testable import InkbeadModel

/// The library against the app in test mode and the local cloud, driven by the kit's conformance files.
@Suite(.serialized, .timeLimit(.minutes(1)))
struct InkbeadTests {
    @Test(arguments: Target.allCases)
    func everyVector(_ target: Target) async throws {
        struct Vectors: Decodable {
            struct Valid: Decodable { var activity: JSONValue; var expect: JSONValue?; var warnings: [String]? }
            struct Invalid: Decodable { var name: String; var activity: JSONValue; var status: Int; var field: String; var code: String }
            var valid: [Valid]
            var invalid: [Invalid]
        }
        let vectors = try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: kit.appending(path: "conformance/vectors/activities.json")))
        // One of them has buttons and no way to hear a tap. In the cloud that is a key without the permission.
        let (inkbead, source) = try await connect(target, scopes: ["push"])
        for vector in vectors.valid {
            let raw = try InkbeadJSON.encoder().encode(vector.activity)
            let written: Written
            if let warnings = vector.warnings {
                written = try await inkbead.write("POST", "/activities", raw) // a draft has no words for what is wrong
                #expect(written.warnings.map(\.code) == warnings)
            } else {
                let draft = try InkbeadJSON.decoder().decode(ActivityDraft.self, from: raw)
                #expect(try json(draft) == vector.activity)
                written = try await inkbead.push(draft)
                #expect(written.warnings == [])
            }
            #expect(missing(vector.expect ?? [:], in: try json(written.activity), source: source) == nil, "\(vector.activity)")
            try await inkbead.end(written.id, state: .none)
        }
        for vector in vectors.invalid {
            let error = await #expect(throws: InkbeadError.self) {
                try await inkbead.write("POST", "/activities", InkbeadJSON.encoder().encode(vector.activity))
            }
            #expect(error?.status == vector.status, "\(vector.name)")
            #expect(error?.field == vector.field, "\(vector.name)")
            #expect(error?.code.rawValue == vector.code, "\(vector.name)")
        }
    }

    struct Case: Decodable {
        struct Step: Decodable {
            struct Request: Decodable { var method, path: String; var headers: [String: String]?; var body, raw_body, auth: JSONValue? }
            struct Answer: Decodable { var status: Int; var body: JSONValue? }
            struct Event: Decodable { var data: JSONValue? }
            var request: Request?
            var expect: Answer?
            var stream, read: String?
            var expect_events: [Event]?
        }
        var name: String
        var steps: [Step]
    }

    /// A step of a case as a call of the library; nil when the library has no words for it.
    private func call(_ inkbead: Inkbead, _ target: Target, _ request: Case.Step.Request) throws -> (() async throws -> JSONValue)? {
        if request.path == "/_test/tap" {
            guard case .object(let body) = request.body, case .string(let id) = body["activity"], case .string(let action) = body["action"] else { return nil }
            return { try await tap(target.rawValue, id, action); return [:] }
        }
        let url = URLComponents(string: request.path)!
        let parts = url.path.split(separator: "/").map(String.init)
        let raw = try InkbeadJSON.encoder().encode(request.body ?? [:])
        guard parts.first == "activities", request.raw_body == nil, request.auth == nil, Set((request.headers ?? [:]).keys).isSubset(of: ["Inkbead-Hold"]),
              let body = try? InkbeadJSON.decoder().decode(ActivityDraft.self, from: raw) else { return nil }
        let query = Dictionary(uniqueKeysWithValues: (url.queryItems ?? []).map { ($0.name, $0.value ?? "") })
        let id = parts.dropFirst().first
        switch request.method {
        case "POST" where query.isEmpty: return { try json(await inkbead.push(body).activity) }
        case "PATCH": return { try json(await inkbead.update(id!, body).activity) }
        case "DELETE":
            guard let state = EndState(rawValue: query["state"] ?? "done") else { return nil }
            return { try await inkbead.end(id!, state: state); return ["ok": true] }
        case "GET": return { if let id { try json(await inkbead.get(id)) } else { try json(["activities": await inkbead.list()]) } }
        default: return nil
        }
    }

    @Test(arguments: Target.allCases)
    func casesALibraryCanExpress(_ target: Target) async throws {
        struct File: Decodable { var cases: [Case] }
        let cases = try ["requests", "events"].flatMap {
            try JSONDecoder().decode(File.self, from: Data(contentsOf: kit.appending(path: "conformance/cases/\($0).json"))).cases
        }
        var played: [String] = []
        for one in cases {
            let (inkbead, source) = try await connect(target, scopes: one.name.contains("no delivery route") ? ["push"] : ["push", "read", "actions"])
            let known = try one.steps.allSatisfy { step in
                guard let request = step.request else { return step.read != nil }
                return try step.stream != nil ? request.headers == nil : call(inkbead, target, request) != nil
            }
            guard known else { continue }
            played.append(one.name)
            var streams: [String: AsyncThrowingStream<InkbeadEvent, any Error>.Iterator] = [:]
            for step in one.steps {
                if let stream = step.stream {
                    let activity = URLComponents(string: step.request!.path)!.queryItems?.first { $0.name == "activity" }?.value
                    streams[stream] = try await inkbead.events(activity: activity).makeAsyncIterator()
                }
                for event in step.expect_events ?? [] {
                    var stream = streams[step.read!]!
                    #expect(missing(event.data ?? [:], in: try json(await stream.next()), source: source) == nil, "\(one.name)")
                }
                guard let answer = step.expect, let work = try call(inkbead, target, step.request!) else { continue }
                if step.request?.method == "GET", answer.status == 404 {
                    #expect(try await work() == .null)
                } else if answer.status >= 400 {
                    let error = await #expect(throws: InkbeadError.self) { try await work() }
                    #expect(error?.status == answer.status, "\(one.name)")
                    #expect(missing(answer.body ?? [:], in: try json(APIError.Envelope(error: #require(error).details)), source: source) == nil, "\(one.name)")
                } else {
                    guard case .object(var expected) = answer.body ?? [:] else { continue }
                    expected["warnings"] = nil // not a field of the activity
                    #expect(missing(.object(expected), in: try await work(), source: source) == nil, "\(one.name)")
                }
            }
        }
        #expect(played.count == 3, "\(played)")
    }

    @Test(arguments: Target.allCases)
    func askAnsweredNotAnsweredAndCancelled(_ target: Target) async throws {
        let (inkbead, _) = try await connect(target)
        func open() async throws -> [Activity] { try await inkbead.list().filter { $0.state == .needsAction } }
        func question() async throws -> Activity {
            while true {
                if let card = try await open().first { return card }
                try await Task.sleep(for: .milliseconds(100))
            }
        }
        async let answer = inkbead.ask(title: "Deploy", question: "To production?", detail: "git push", timeout: .seconds(20))
        let card = try await question()
        #expect(missing(["template": "approval", "title": "Deploy", "subtitle": "To production?", "detail": "git push", "ttl": 20,
                         "actions": [["id": "deny"], ["id": "allow"]]], in: try json(card)) == nil)
        #expect(card.id.wholeMatch(of: /ask-[0-9a-f]{8}/) != nil)
        try await tap(target.rawValue, card.id, "deny")
        #expect(try await answer == "deny")

        #expect(try await inkbead.ask(title: "Deploy", question: "Nobody there?", actions: [Action(id: "ok", label: "OK")], timeout: .milliseconds(300)) == nil)
        #expect(try await open() == []) // withdrawn

        let asking = Task { try await inkbead.ask(title: "Deploy", question: "Never mind") }
        _ = try await question()
        asking.cancel()
        await #expect(throws: CancellationError.self) { try await asking.value }
        #expect(try await open() == [])
    }

    @Test(arguments: Target.allCases)
    func waitFor(_ target: Target) async throws {
        let (inkbead, _) = try await connect(target)
        // Open for as long as cards here have buttons. A wait of its own begins once its card has been fetched, so after a moment.
        var taps: AsyncThrowingStream<InkbeadEvent, any Error>? = try await inkbead.events()
        try await inkbead.push(approval("release"))
        async let tapped = inkbead.waitFor("release")
        try await Task.sleep(for: .seconds(1))
        try await tap(target.rawValue, "release", "ok")
        #expect(try await tapped?.action == "ok")

        try await inkbead.push(approval("again"))
        async let gone = inkbead.waitFor("again")
        try await Task.sleep(for: .seconds(1))
        try await inkbead.end("again")
        #expect(try await gone == nil)
        #expect(try await inkbead.waitFor("again") == nil) // finished, still on screen
        await #expect { try await inkbead.waitFor("nothing") } throws: { ($0 as? InkbeadError)?.code == .notFound }

        try await inkbead.push(approval("silent"))
        #expect(try await inkbead.waitFor("silent", timeout: .milliseconds(100)) == nil)
        let waiting = Task { try await inkbead.waitFor("silent") }
        try await Task.sleep(for: .milliseconds(500))
        waiting.cancel()
        await #expect(throws: CancellationError.self) { try await waiting.value }

        // The app keeps a tap that nobody heard for the next stream. It is no answer to a newer activity with the same id.
        withExtendedLifetime(taps) { taps = nil }
        try await Task.sleep(for: .milliseconds(300))
        try await tap(target.rawValue, "silent", "ok")
        try await inkbead.push(ActivityDraft(id: "silent", title: "New"))
        #expect(try await inkbead.waitFor("silent", timeout: .milliseconds(300)) == nil)
    }

    @Test(arguments: Target.allCases)
    func updateAndRun(_ target: Target) async throws {
        let (inkbead, _) = try await connect(target)
        try await inkbead.push(ActivityDraft(id: "x", title: "X", subtitle: "Soon gone", value: "1"))
        let changed = try await inkbead.update("x", ActivityDraft(value: "2"), removing: ["subtitle"]).activity
        #expect(changed?.value == "2" && changed?.subtitle == nil && changed?.title == "X")

        var seen: Activity?
        let result = try await inkbead.run("Nightly import") { card in
            try await card.update(ActivityDraft(progress: 0.5))
            seen = try await inkbead.get(card.id)
            await #expect { try await card.update(ActivityDraft(progress: 7)) } throws: { ($0 as? InkbeadError)?.field == "progress" }
            return 7
        }
        #expect(result == 7)
        #expect(missing(["title": "Nightly import", "status": "Running", "progress": 0.5], in: try json(seen)) == nil)
        let id = try #require(seen?.id)
        #expect(id.wholeMatch(of: /run-nightly-import-[0-9a-f]{4}/) != nil)
        #expect(missing(["state": "done", "status": "Done"], in: try json(await inkbead.get(id))) == nil)

        struct Broken: LocalizedError { var errorDescription: String? { "line 7\nof a long story" } }
        var failed = ""
        await #expect(throws: Broken.self) {
            try await inkbead.run("Broken") { card in
                failed = card.id
                throw Broken()
            }
        }
        // What went wrong stays on this Mac.
        #expect(missing(["state": "failed", "status": "Failed", "detail": target == .cloud ? .null : "line 7"], in: try json(await inkbead.get(failed))) == nil)

        let long = Task { try await inkbead.run("Long") { _ in try await Task.sleep(for: .seconds(50)) } }
        while try await !inkbead.list().contains(where: { $0.title == "Long" }) {}
        long.cancel()
        await #expect(throws: CancellationError.self) { try await long.value }
        #expect(try await inkbead.list().first { $0.title == "Long" }?.status == "Cancelled")
    }

    @Test(arguments: Target.allCases)
    func aBodyTooLarge(_ target: Target) async throws {
        let (inkbead, _) = try await connect(target)
        await #expect { try await inkbead.push(ActivityDraft(title: "Big", subtitle: String(repeating: "x", count: 70_000))) } throws: {
            ($0 as? InkbeadError)?.code == .payloadTooLarge
        }
    }

    @Test(arguments: Target.allCases)
    func aLostStreamIsOpenedAgainAndMissesNothing(_ target: Target) async throws {
        struct Key: Decodable { var key: String }
        let inkbead = target == .cloud
            ? try client(JSONDecoder().decode(Key.self, from: await control("/key").body).key, world.cloudProxied)
            : try client(world.token, world.httpProxied)
        var taps = try await inkbead.events(types: [.action]).makeAsyncIterator()
        for id in ["one", "two", "three"] { try await inkbead.push(approval(id)) }
        try await tap(target.rawValue, "one", "ok")
        #expect(try await taps.next()?.activity == "one")
        try await control("/cut")
        try await tap(target.rawValue, "two", "ok")
        try await Task.sleep(for: .milliseconds(600)) // long enough for a refused try
        try await control("/mend")
        #expect(try await taps.next()?.activity == "two")
        try await tap(target.rawValue, "three", "ok")
        #expect(try await taps.next()?.activity == "three") // and not "two" again
        for card in try await inkbead.list() { try await inkbead.end(card.id, state: .none) }
    }

    @Test func aQuestionGoesAwayWithWhoeverAsked() async throws {
        let (owner, _) = try await connect(.http)
        let inkbead = try client(world.token, world.httpProxied)
        async let answer = inkbead.ask(title: "Deploy", question: "Still there?", timeout: .seconds(60))
        while try await owner.list().isEmpty { try await Task.sleep(for: .milliseconds(50)) }
        try await control("/cut") // what the app sees of a killed process
        let since = ContinuousClock.now
        while try await owner.list().contains(where: { $0.state == .needsAction }) { try await Task.sleep(for: .milliseconds(200)) }
        #expect(ContinuousClock.now - since < .seconds(20)) // and not by its `ttl`
        try await control("/mend")
        #expect(try await answer == nil)
    }

    @Test(arguments: Target.allCases)
    func aDroppedStreamLeavesNothingBehind(_ target: Target) async throws {
        let (inkbead, _) = try await connect(target)
        func files() throws -> Int { try FileManager.default.contentsOfDirectory(atPath: "/dev/fd").count }
        let before = try files()
        for _ in 1...12 { _ = try await inkbead.events() } // the app takes eight at once
        while try files() > before + 3 { try await Task.sleep(for: .milliseconds(50)) }
    }

    @Test func aStreamThatFallsSilentIsLost() async throws {
        var cloud = Cloud(base: world.stub, key: world.bothKey)
        cloud.patience = (.milliseconds(500), .milliseconds(200))
        let quiet = try await cloud.listen(InkbeadClient.Request(method: "GET", path: "/events"))
        #expect(await quiet.next() == nil)
        await #expect(throws: InkbeadUnavailableError.self) {
            _ = try await cloud.listen(InkbeadClient.Request(method: "GET", path: "/events", query: ["activity": "mute"]))
        }
        // One that answers the pings lives on.
        let (inkbead, _) = try await connect(.cloud)
        cloud = try #require(inkbead.cloud)
        cloud.patience = (.milliseconds(500), .milliseconds(200))
        let alive = try await cloud.listen(InkbeadClient.Request(method: "GET", path: "/events"))
        try await inkbead.push(approval("patient"))
        async let tapped = alive.next()
        try await Task.sleep(for: .seconds(2))
        try await tap("cloud", "patient", "ok")
        guard case .event(let event) = await tapped else { Issue.record("the stream was given up"); return }
        #expect(event.activity == "patient")
    }

    @Test func aStreamThatTalksNonsenseOrHangsUpGoesOnAndIsNotStormed() async throws {
        let inkbead = try client(world.bothKey, world.stub)
        var babble = try await inkbead.events(activity: "babble").makeAsyncIterator()
        #expect(try await [babble.next()?.eventID, babble.next()?.eventID] == ["evt_1", "evt_2"])
        let rude = try await inkbead.events(activity: "rude")
        try await Task.sleep(for: .seconds(3))
        struct Record: Decodable { var streams: [String: [String?]] }
        let streams = try JSONDecoder().decode(Record.self, from: await control("/tries").body).streams
        #expect(streams["babble"] == [nil, "evt_1"])
        #expect((2..<8).contains(streams["rude"]?.count ?? 0), "opened \(streams["rude"]?.count ?? 0) times in three seconds")
        withExtendedLifetime(rude) {}
    }

    @Test func tapsFromEveryMacTheKeyReachesAndTheirCallback() async throws {
        let inkbead = try client(world.bothKey, world.cloud)
        var taps = try await inkbead.events().makeAsyncIterator()
        #expect(try await inkbead.push(approval("shared")).results.map(\.device).sorted() == world.macs.sorted())
        try await tap("second", "shared", "ok")
        let first = try await taps.next()
        #expect(first?.activity == "shared" && first?.action == "ok" && first?.device == world.macs[1])
        try await tap("cloud", "shared", "no")
        let second = try await taps.next()
        #expect(second?.action == "no" && second?.device == world.macs[0])
        try await inkbead.end("shared")

        struct Callback: Decodable { var headers: [String: String]; var body: String }
        var sent = try await control("/callback")
        while sent.status == 404 { sent = try await control("/callback") }
        let callback = try JSONDecoder().decode(Callback.self, from: sent.body)
        let (headers, body, secret) = (callback.headers, Data(callback.body.utf8), world.callbackSecret)
        #expect(try verifyCallback(headers: headers, body: body, secret: secret).type == .action)
        func refused(_ headers: [String: String], _ body: Data, _ secret: String, _ code: APIErrorCode) {
            #expect { try verifyCallback(headers: headers, body: body, secret: secret) } throws: { ($0 as? InkbeadError)?.code == code }
        }
        refused(headers, body + Data(" ".utf8), secret, .badSignature)
        refused(headers, body, "whsec_\(Data("another secret".utf8).base64EncodedString())", .badSignature)
        refused(headers.merging(["webhook-timestamp": String(Int(headers["webhook-timestamp"]!)! - 301)]) { $1 }, body, secret, .badSignature)
        refused([:], body, secret, .badSignature)
        for missing in ["", "whsec_", "whsec_?", secret + "\n"] { refused(headers, body, missing, .invalidKey) }
    }

    @Test func aMacThatJoinsLaterIsHeardAndOneThatLeavesEndsNothing() async throws {
        struct Key: Decodable { var key, id, source: String }
        let key = try JSONDecoder().decode(Key.self, from: await control("/key").body) // for the first Mac alone
        let inkbead = try client(key.key, world.cloudProxied)
        let taps = try await inkbead.events(types: [.action])
        func press(_ to: String, _ activity: String) async throws {
            try await control("/tap", ["to": .string(to), "source": .string(key.source), "activity": .string(activity), "action": "ok"])
        }
        func heard(_ activity: String) async throws -> String? {
            for try await event in taps where event.activity == activity { return event.device }
            return nil
        }
        try await inkbead.push(approval("first"))
        try await control("/reach", ["id": .string(key.id), "macs": ["first", "second"]])
        let pressing = Task {
            while !Task.isCancelled {
                try await control("/tap", ["to": "second", "source": .string(key.source), "activity": "joined", "action": "ok"])
                try await Task.sleep(for: .milliseconds(100))
            }
        }
        #expect(try await heard("joined") == world.macs[1])
        pressing.cancel()
        try await control("/cut")
        try await press("cloud", "first")
        try await control("/mend")
        #expect(try await heard("first") == world.macs[0]) // its stream names the Mac, now that there are two
        try await control("/reach", ["id": .string(key.id), "macs": ["second"]])
        try await Task.sleep(for: .seconds(1.5)) // long enough for the first Mac's stream to be refused
        try await press("second", "still")
        #expect(try await heard("still") == world.macs[1])
    }

    @Test func aRefusedStreamSaysWhy() async throws {
        let (inkbead, _) = try await connect(.cloud, scopes: ["push"])
        let error = await #expect(throws: InkbeadError.self) { _ = try await inkbead.events() }
        #expect(error?.status == 403 && error?.code == .forbidden && error?.details.reason == "scope")
    }

    @Test func aPushWaitsForAMacThatIsAway() async throws {
        let (inkbead, _) = try await connect(.cloud)
        try await inkbead.push(ActivityDraft(title: "Later"))
        try await control("/mac", ["online": false])
        let changed = try await inkbead.update("later", ActivityDraft(value: "1"))
        #expect(changed.id == "later" && changed.activity == nil) // the cloud keeps no copy to answer with
        #expect(changed.results.map(\.status) == ["queued"] && changed.results.map(\.device) == [world.macs[0]])
        try await control("/mac", ["online": true])
        while try await inkbead.list().first?.value != "1" { try await Task.sleep(for: .milliseconds(100)) }
    }

    @Test func whatIsTriedAgainAndWhatIsNot() async throws {
        let inkbead = try client(world.bothKey, world.stub)
        func push(_ id: String) async throws { try await inkbead.push(ActivityDraft(id: id, title: id)) }
        try await push("busy")
        try await push("cut")
        await #expect(throws: InkbeadUnavailableError.self) { try await push("dead") }
        await #expect { try await push("full") } throws: { ($0 as? InkbeadError)?.code == .tooManyLive }
        await #expect { try await push("trial") } throws: { ($0 as? InkbeadError)?.status == 402 }
        await #expect { try await push("moved") } throws: { ($0 as? InkbeadError)?.status == 307 }
        await #expect { try await push("tomorrow") } throws: { ($0 as? InkbeadError)?.retryAfter == 86_400 } // nobody waits for a day without a word
        await #expect { try await push("odd") } throws: { ($0 as? InkbeadError)?.status == 422 && ($0 as? InkbeadError)?.retryAfter == nil }
        struct Record: Decodable { var tries: [String: [String?]]; var leaks: [String?] }
        let record = try JSONDecoder().decode(Record.self, from: await control("/tries").body)
        #expect(record.tries.mapValues(\.count) == ["busy": 2, "cut": 2, "dead": 4, "full": 1, "trial": 1, "moved": 1, "tomorrow": 1, "odd": 1])
        for (id, keys) in record.tries { #expect(keys[0] != nil && Set(keys).count == 1, "one Idempotency-Key for every try of \(id)") }
        #expect(record.leaks == [], "the key does not follow a redirect")
    }

    @Test func aTapInTheMillisecondOfACardIsTheOneBefores() async throws {
        let inkbead = try client(world.token, world.stub.appending(path: "api"))
        #expect(try await inkbead.waitFor("tie")?.action == "new")
    }

    @Test func widgetsGoToTheMacItself() async throws {
        let inkbead = try client(world.token, world.stub.appending(path: "api"))
        try await inkbead.widget.set(Widget(id: "subs", title: "Subscribers", layout: .uniform([])))
        try await inkbead.widget.remove("subs")
        struct Record: Decodable { var widgets: [String] }
        #expect(try JSONDecoder().decode(Record.self, from: await control("/tries").body).widgets == [
            #"PUT /api/widgets/subs {"id":"subs","layout":[],"title":"Subscribers"}"#, "DELETE /api/widgets/subs ",
        ])
        let cloud = try client(world.bothKey)
        await #expect { try await cloud.widget.remove("subs") } throws: { ($0 as? InkbeadError)?.code == .localOnly }
    }

    @Test func noKeyStaysOnThisMacAndOptionalForgivesAMissingApp() async throws {
        let environment = ["INKBEAD_API_KEY": world.bothKey]
        await #expect(throws: InkbeadUnavailableError.self) { try await client(nil, environment: environment).list() }
        let file = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try Data("\(world.token)\n".utf8).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let byFile = try client(nil, world.http, environment: environment, tokenPath: file.path())
        #expect(try await byFile.push(ActivityDraft(title: "By file")).activity?.source?.id == "token:default")
        let byName = try client(nil, world.http, environment: ["INKBEAD_LOCAL_TOKEN": world.token])
        try await byName.end("by-file", state: .none)

        let inkbead = try client(nil, optional: true)
        let written = try await inkbead.push(ActivityDraft(title: "Nightly build"))
        #expect(written.id == "nightly-build" && written.activity == nil)
        try await inkbead.update("x", ActivityDraft(value: "1"))
        try await inkbead.end("x")
        #expect(try await inkbead.get("x") == nil)
        #expect(try await inkbead.list() == [])
        #expect(try await inkbead.ask(title: "Q", question: "?") == nil)
        #expect(try await inkbead.waitFor("x") == nil)
        for try await event in try await inkbead.events() { Issue.record("\(event)") }
        #expect(try await inkbead.run("Work") { _ in 7 } == 7)
    }

    /// The work of `run` may touch what belongs to its caller's actor.
    @MainActor @Test func runStaysOnTheCallersActor() async throws {
        var steps = 0
        try await client(nil, optional: true).run("Work") { _ in
            MainActor.assertIsolated()
            steps += 1
        }
        #expect(steps == 1)
    }

    @Test func aKeyGoesOnlyWhereItBelongs() {
        func refused(_ key: String?, to base: String? = nil, _ code: APIErrorCode) {
            #expect { try client(key, base.flatMap(URL.init)) } throws: {
                ($0 as? InkbeadError)?.code == code && !$0.localizedDescription.contains(world.bothKey)
            }
        }
        for wrong in ["", "sk_live_1", world.bothKey + "\n", "ink_live_ä"] { refused(wrong, .invalidKey) }
        refused(world.bothKey, to: "http://api.example.com", .invalidURL)
        refused(world.bothKey, to: "file://localhost/etc", .invalidURL)
        refused(world.token, to: "https://example.com/api", .invalidURL)
        refused(nil, to: "http://example.com/api", .invalidURL)
    }

    @Test func durationsAndErrorsInWords() {
        #expect([0.04, 12.44, 59.9, 60, 125.4, 3599.4, 3600, 3725].map { Inkbead.duration(.seconds($0)) }
            == ["0.0 s", "12.4 s", "59.9 s", "1 min 00 s", "2 min 05 s", "59 min 59 s", "1 h 00 min", "1 h 02 min"])
        enum Plain: Error { case noDisk }
        #expect(Inkbead.firstLine(Plain.noDisk) == "noDisk")
        #expect(Inkbead.firstLine(NSError(domain: "x", code: 1, userInfo: [NSLocalizedDescriptionKey: "Disk full\nReally"])) == "Disk full")
        #expect(Inkbead.firstLine(NSError(domain: "x", code: 1, userInfo: [NSLocalizedDescriptionKey: ""])) == nil)
    }

    @Test func theTypesHaveTheSchemasFields() throws {
        struct Schema: Decodable {
            struct Rules: Decodable {
                var code: String?
                enum CodingKeys: String, CodingKey { case code = "x-code" }
            }
            var properties: [String: Rules]
            /// The others are the app's own.
            var sent: Set<String> { Set(properties.filter { $1.code != "ignored_field" }.keys) }
        }
        func schema(_ name: String) throws -> Schema {
            try JSONDecoder().decode(Schema.self, from: Data(contentsOf: kit.appending(path: "schema/\(name).schema.json")))
        }
        #expect(try schema("activity").sent == Set(ActivityDraft.CodingKeys.allCases.map(\.rawValue)))
        let widget = Mirror(reflecting: Widget(id: "a", title: "A", layout: .uniform([]))).children.compactMap(\.label)
        #expect(try schema("widget").sent == Set(widget).subtracting(["source", "updatedAt"]))
    }

    /// The model and the transport are the app's own files. Only the app's repository has both copies.
    static let app = kit.deletingLastPathComponent().appending(path: "Sources")

    @Test(.enabled(if: FileManager.default.fileExists(atPath: app.path())), arguments: ["InkbeadModel", "InkbeadClient"])
    func theCopiedSourcesAreTheApps(_ target: String) throws {
        let theirs = Self.app.appending(path: target)
        // What only the app's own command needs, and the version, which each has of its own.
        let apart: Set = ["DeveloperRequest.swift", "Terminal.swift", "Tools.swift", "Version.swift"]
        for name in try FileManager.default.contentsOfDirectory(atPath: theirs.path()) where name.hasSuffix(".swift") && !apart.contains(name) {
            let ours = kit.appending(path: "clients/swift/Sources/\(target)/\(name)")
            #expect(try Data(contentsOf: ours) == Data(contentsOf: theirs.appending(path: name)), "copy \(target)/\(name) again")
        }
    }

    private func approval(_ id: String) -> ActivityDraft {
        ActivityDraft(id: id, title: id, state: .needsAction, actions: [Action(id: "no", label: "No"), Action(id: "ok", label: "OK")])
    }
}
