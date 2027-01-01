// swift-tools-version: 6.2
import PackageDescription

// Apart from the app UI package, because the engine is large and few apps have a map.
let package = Package(
  name: "TupaMap",
  platforms: [.iOS(.v26)],
  products: [.library(name: "TupaMap", targets: ["TupaMap"])],
  dependencies: [
    .package(name: "TupaMapStyle", path: "../../shared/design/map-style"),
    .package(
      url: "https://github.com/maplibre/maplibre-gl-native-distribution", exact: "7.1.0"),
  ],
  targets: [
    .target(
      name: "TupaMap",
      dependencies: [
        "TupaMapStyle",
        .product(name: "MapLibre", package: "maplibre-gl-native-distribution"),
      ])
  ])
