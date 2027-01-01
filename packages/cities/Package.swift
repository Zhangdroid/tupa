// swift-tools-version: 6.2
import PackageDescription

// The list of cities for the phone. The web and Android read the same file.
let package = Package(
  name: "TupaCities",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [.library(name: "TupaCities", targets: ["TupaCities"])],
  targets: [
    .target(
      name: "TupaCities", path: ".", exclude: ["Tests", "cities.py"], sources: ["Cities.swift"],
      resources: [.copy("cities.txt")]),
    .testTarget(name: "TupaCitiesTests", dependencies: ["TupaCities"], path: "Tests"),
  ])
