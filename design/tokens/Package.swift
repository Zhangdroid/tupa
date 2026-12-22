// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "TupaTokens",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "TupaTokens", targets: ["TupaTokens"])],
  targets: [
    .target(
      name: "TupaTokens", path: ".", exclude: ["build.ts", "build.test.ts", "tokens.json", "tsconfig.json"],
      sources: ["generated/TupaTokens.swift", "Style.swift"])
  ])
