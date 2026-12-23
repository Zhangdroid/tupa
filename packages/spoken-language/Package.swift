// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaSpoken",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaSpoken", targets: ["TupaSpoken"])],
  targets: [
    .target(
      name: "TupaSpoken", path: "apple/Sources", resources: [.process("SpokenLanguage.mlpackage")]),
    .testTarget(name: "TupaSpokenTests", dependencies: ["TupaSpoken"], path: "apple/Tests"),
  ])
