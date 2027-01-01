// Tokens, icons, fonts and basic controls for Jetpack Compose.
plugins {
  alias(libs.plugins.android.library)
  alias(libs.plugins.compose)
}

android {
  namespace = "one.tupa.design"
  compileSdk { version = release(37) { minorApiLevel = 1 } }
  buildToolsVersion = "37.0.0"
  defaultConfig { minSdk = 30 }
}

kotlin { jvmToolchain(21) }

dependencies {
  api(platform(libs.compose.bom))
  api(libs.compose.foundation)
  api(libs.compose.material3)
  api(libs.compose.ui)
}

abstract class CopyArt : DefaultTask() {
  @get:InputFiles @get:PathSensitive(PathSensitivity.NAME_ONLY) abstract val files: ConfigurableFileCollection
  @get:OutputDirectory abstract val folder: DirectoryProperty
  @get:Inject abstract val system: FileSystemOperations

  @TaskAction
  fun copy() {
    system.sync {
      from(files)
      into(folder.dir("tupa"))
    }
  }
}

// The same fonts and pictures as the web and the iPhone.
val copyArt =
  tasks.register<CopyArt>("copyArt") {
    files.from(
      fileTree("../../shared/design/fonts") { include("*.ttf") },
      fileTree("../../shared/scenes/src/covers") { include("*.webp") },
    )
  }

androidComponents {
  onVariants { variant ->
    variant.sources.assets?.addGeneratedSourceDirectory(copyArt, CopyArt::folder)
    variant.sources.kotlin?.addStaticSourceDirectory("../../shared/design/tokens/generated")
    variant.sources.kotlin?.addStaticSourceDirectory("../../shared/design/icons/generated")
  }
}
