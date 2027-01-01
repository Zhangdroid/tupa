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
    create("libs") { from(files("../../../../packages/android/libs.versions.toml")) }
  }
}

rootProject.name = "Sample"

include(":app", ":sample-core")

project(":sample-core").projectDir = file("core")

// What every Tupa app for Android shares.
for ((name, folder) in
  mapOf(
    ":tupa-core" to "packages/android/core",
    ":tupa-design" to "packages/android/controls",
    ":tupa-ui" to "packages/android/ui",
  )) {
  include(name)
  project(name).projectDir = file("../../../../$folder")
}
