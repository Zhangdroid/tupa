pluginManagement {
  repositories {
    google()
    mavenCentral()
    gradlePluginPortal()
  }
}

dependencyResolutionManagement {
  repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS
  repositories {
    google()
    mavenCentral()
  }
  versionCatalogs {
    create("libs") { from(files("../../../packages/app-android/libs.versions.toml")) }
  }
}

rootProject.name = "Trip"

include(":app", ":trip-core")

project(":trip-core").projectDir = file("core")

// What every Tupa app for Android shares.
for ((name, folder) in
  mapOf(
    ":tupa-core" to "packages/app-android/core",
    ":tupa-design" to "design/android",
    ":tupa-map" to "packages/app-android/map",
    ":tupa-ui" to "packages/app-android/ui",
  )) {
  include(name)
  project(name).projectDir = file("../../../$folder")
}
