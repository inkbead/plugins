// swift-tools-version: 6.0
// The Swift library in clients/swift. SwiftPM takes a package only from the root of a repository, so its manifest is here.
import PackageDescription

let package = Package(
    name: "InkbeadClient",
    platforms: [.macOS(.v15)],
    products: [
        .library(name: "InkbeadClient", targets: ["InkbeadClient"]),
        .library(name: "InkbeadModel", targets: ["InkbeadModel"]),
    ],
    targets: [
        .target(name: "InkbeadModel", path: "clients/swift/Sources/InkbeadModel"),
        .target(name: "InkbeadClient", dependencies: ["InkbeadModel"], path: "clients/swift/Sources/InkbeadClient"),
        .testTarget(name: "InkbeadClientTests", dependencies: ["InkbeadClient"], path: "clients/swift/Tests/InkbeadClientTests"),
    ]
)
