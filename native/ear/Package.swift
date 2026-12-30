// swift-tools-version: 6.0
// FluidAudio's sources are put in FluidAudio/ by scripts/build-ear.sh (pinned commit), without its text-to-speech parts
// and its prebuilt library, which SkySurfing doesn't use.
import PackageDescription
let package = Package(name: "skyear", platforms: [.macOS(.v14)], targets: [
    .target(name: "FastClusterWrapper", path: "FluidAudio/Sources/FastClusterWrapper", publicHeadersPath: "include"),
    .target(name: "MachTaskSelfWrapper", path: "FluidAudio/Sources/MachTaskSelfWrapper", publicHeadersPath: "include"),
    .target(name: "FluidAudio", dependencies: ["FastClusterWrapper", "MachTaskSelfWrapper"], path: "FluidAudio/Sources/FluidAudio",
            exclude: ["ASR/Parakeet/Unified/benchmark.md"], swiftSettings: [.define("Diarizer")]),
    .executableTarget(name: "skyear", dependencies: ["FluidAudio"], swiftSettings: [.swiftLanguageMode(.v5)]),
], cxxLanguageStandard: .cxx17)
