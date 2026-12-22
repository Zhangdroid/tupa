// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "TupaApp",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [
    .library(name: "TupaRecords", targets: ["TupaRecords"]),
  ],
  targets: [
    .target(name: "TupaRecords"),
    .testTarget(name: "TupaRecordsTests", dependencies: ["TupaRecords"]),
  ])
