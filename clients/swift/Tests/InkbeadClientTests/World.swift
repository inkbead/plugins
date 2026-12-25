import Foundation
@testable import InkbeadClient

let kit = URL(filePath: "../../../..", relativeTo: URL(filePath: #filePath)).standardizedFileURL

/// The test world of all the client libraries: the app in test mode and the local cloud. `clients/js/test/world.js` tells what
/// it needs.
struct World: Decodable {
    var token, bothKey, callbackSecret: String
    var macs: [String]
    var http, httpProxied, cloud, cloudProxied, stub, control: URL
}

let world: World = {
    let node = Process()
    node.executableURL = URL(filePath: "/usr/bin/env")
    node.arguments = ["node", kit.appending(path: "clients/js/test/world.js").path()]
    let (input, output) = (Pipe(), Pipe())
    (node.standardInput, node.standardOutput) = (input, output)
    try! node.run()
    _ = dup(input.fileHandleForWriting.fileDescriptor) // the world lives until this closes, with this process
    var line = Data()
    while line.last != UInt8(ascii: "\n") {
        guard let byte = try? output.fileHandleForReading.read(upToCount: 1), !byte.isEmpty else { fatalError("the test world did not start") }
        line += byte
    }
    let decoder = JSONDecoder()
    decoder.keyDecodingStrategy = .convertFromSnakeCase
    return try! decoder.decode(World.self, from: line)
}()

enum Target: String, CaseIterable { case http, cloud }

/// A client that finds no token of whoever runs this.
func client(_ key: String?, _ base: URL? = nil, optional: Bool = false, environment: [String: String] = [:], tokenPath: String = "/none") throws(InkbeadError) -> Inkbead {
    try Inkbead(key, baseURL: base, optional: optional, environment: environment, tokenPath: tokenPath)
}

/// A client for one target with no activities yet. In the cloud that is a new key, and `scopes` are what it may do.
func connect(_ target: Target, scopes: JSONValue = ["push", "read", "actions"]) async throws -> (inkbead: Inkbead, source: String) {
    if target == .cloud {
        struct Key: Decodable { var key, source: String }
        let new = try JSONDecoder().decode(Key.self, from: await control("/key", ["scopes": scopes]).body)
        return (try client(new.key, world.cloud), new.source)
    }
    let inkbead = try client(world.token, world.http)
    for card in try await inkbead.list() { try await inkbead.end(card.id, state: .none) }
    return (inkbead, "token:default")
}

@discardableResult
func control(_ path: String, _ body: JSONValue = [:]) async throws -> InkbeadClient.Response {
    var request = URLRequest(url: world.control.appending(path: path))
    request.httpMethod = "POST"
    request.httpBody = try JSONEncoder().encode(body)
    let (answer, response) = try await URLSession.shared.data(for: request)
    return InkbeadClient.Response(status: (response as! HTTPURLResponse).statusCode, body: answer)
}

/// Presses a button, as the owner of the Mac would.
func tap(_ target: String, _ activity: String, _ action: String) async throws {
    let answer = try await control("/tap", ["to": .string(target), "activity": .string(activity), "action": .string(action)])
    if answer.status >= 400 { throw InkbeadError(answer) }
}

func json(_ value: some Encodable) throws -> JSONValue {
    try JSONDecoder().decode(JSONValue.self, from: InkbeadJSON.encoder().encode(value))
}

/// Where `actual` lacks something that `expected` names; nil when it has all of it.
func missing(_ expected: JSONValue, in actual: JSONValue?, source: String = "", at path: String = "") -> String? {
    switch (expected, actual) {
    case (.object(let expected), .object(let actual)):
        return expected.compactMap { missing($1, in: actual[$0], source: source, at: "\(path).\($0)") }.first
    case (.array(let expected), .array(let actual)) where expected.count == actual.count:
        return expected.indices.compactMap { missing(expected[$0], in: actual[$0], source: source, at: "\(path)[\($0)]") }.first
    default:
        let expected = expected == "{{source}}" ? .string(source) : expected
        return expected == actual ?? .null ? nil : "\(path) is \(actual ?? .null), not \(expected)"
    }
}

extension JSONValue: ExpressibleByStringLiteral, ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral,
    ExpressibleByBooleanLiteral, ExpressibleByFloatLiteral, ExpressibleByIntegerLiteral {
    public init(stringLiteral value: String) { self = .string(value) }
    public init(arrayLiteral elements: JSONValue...) { self = .array(elements) }
    public init(dictionaryLiteral elements: (String, JSONValue)...) { self = .object(Dictionary(uniqueKeysWithValues: elements)) }
    public init(booleanLiteral value: Bool) { self = .bool(value) }
    public init(floatLiteral value: Double) { self = .number(value) }
    public init(integerLiteral value: Int) { self = .number(Double(value)) }
}
