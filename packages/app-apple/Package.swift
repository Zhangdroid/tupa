// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaApp",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [
    .library(name: "TupaRecords", targets: ["TupaRecords"]),
    .library(name: "TupaWorld", targets: ["TupaWorld"]),
  ],
  targets: [
    .target(name: "TupaRecords"),
    .target(name: "TupaWorld"),
    .testTarget(name: "TupaRecordsTests", dependencies: ["TupaRecords"]),
    .testTarget(name: "TupaWorldTests", dependencies: ["TupaWorld"]),
  ])
