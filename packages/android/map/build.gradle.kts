// Maps in the colors of Tupa. A module of its own, because the engine is large.
plugins {
  alias(libs.plugins.android.library)
  alias(libs.plugins.compose)
}

android {
  namespace = "one.tupa.map"
  compileSdk { version = release(37) { minorApiLevel = 1 } }
  buildToolsVersion = "37.0.0"
  defaultConfig { minSdk = 30 }
}

kotlin { jvmToolchain(21) }

dependencies {
  api(project(":tupa-core"))
  api(project(":tupa-design"))
  implementation(libs.lifecycle)
  implementation(libs.maplibre)
}

abstract class CopyStyle : DefaultTask() {
  @get:InputFiles @get:PathSensitive(PathSensitivity.NAME_ONLY) abstract val files: ConfigurableFileCollection
  @get:OutputDirectory abstract val folder: DirectoryProperty
  @get:Inject abstract val system: FileSystemOperations

  @TaskAction
  fun copy() {
    system.sync {
      from(files)
      into(folder.dir("tupa/map"))
    }
  }
}

// The same look as on the web and the iPhone.
val copyStyle =
  tasks.register<CopyStyle>("copyStyle") {
    files.from(fileTree("../../shared/design/map-style/generated") { include("*.json") })
  }

androidComponents {
  onVariants { it.sources.assets?.addGeneratedSourceDirectory(copyStyle, CopyStyle::folder) }
}
