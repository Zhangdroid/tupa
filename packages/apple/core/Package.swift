// swift-tools-version: 6.2
import PackageDescription

#if os(Linux)
let core = Target.systemLibrary(name: "TupaCore", path: "TupaCoreLinux")
#else
let core = Target.binaryTarget(name: "TupaCore", path: "TupaCore.xcframework")
#endif

let package = Package(
  name: "TupaApp",
  platforms: [.iOS(.v26), .macOS(.v26)],
  products: [
    .library(name: "TupaRecords", targets: ["TupaRecords"]),
    .library(name: "TupaUploads", targets: ["TupaUploads"]),
    .library(name: "TupaTime", targets: ["TupaTime"]),
    .library(name: "TupaWorld", targets: ["TupaWorld"]),
    .library(name: "TupaUnderstanding", targets: ["TupaUnderstanding"]),
    .library(name: "TupaAssistant", targets: ["TupaAssistant"]),
    .library(name: "TupaProblems", targets: ["TupaProblems"]),
  ],
  dependencies: [
    .package(name: "TupaMessages", path: "../../shared/messages"),
    .package(name: "TupaUploadFormats", path: "../../shared/upload-formats"),
  ],
  targets: [
    core,
    .systemLibrary(name: "CSQLite", path: "CSQLite"),
    .target(name: "TupaRecords", dependencies: [
      "TupaCore", .target(name: "CSQLite", condition: .when(platforms: [.linux])),
    ]),
    .target(name: "TupaUploads", dependencies: ["TupaRecords", "TupaUploadFormats"]),
    .target(name: "TupaTime", dependencies: ["TupaMessages", "TupaCore"]),
    .target(name: "TupaWorld"),
    .target(name: "TupaUnderstanding", dependencies: ["TupaRecords"]),
    .target(name: "TupaAssistant"),
    .target(name: "TupaProblems"),
    .testTarget(name: "TupaRecordsTests", dependencies: ["TupaRecords"]),
    .testTarget(name: "TupaTimeTests", dependencies: ["TupaTime"]),
    .testTarget(name: "TupaWorldTests", dependencies: ["TupaWorld"]),
    .testTarget(name: "TupaUnderstandingTests", dependencies: ["TupaUnderstanding"]),
    .testTarget(name: "TupaAssistantTests", dependencies: ["TupaAssistant"]),
    .testTarget(name: "TupaProblemsTests", dependencies: ["TupaProblems"]),
  ])
