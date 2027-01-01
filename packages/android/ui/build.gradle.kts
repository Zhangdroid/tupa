// What every Tupa app for Android shows: signing in, the person, their settings, photos and sentences.
plugins {
  alias(libs.plugins.android.library)
  alias(libs.plugins.compose)
}

android {
  namespace = "one.tupa.app"
  compileSdk { version = release(37) { minorApiLevel = 1 } }
  buildToolsVersion = "37.0.0"
  defaultConfig { minSdk = 30 }
}

kotlin { jvmToolchain(21) }

dependencies {
  api(project(":tupa-core"))
  api(project(":tupa-design"))
  api(libs.activity)
  api(libs.core.ktx)
  api(libs.lifecycle)
  implementation(libs.coil)
  implementation(libs.coil.network)
  // The camera that reads a sign-in code.
  implementation(libs.camera)
  implementation(libs.camera.compose)
  implementation(libs.camera.lifecycle)
  implementation(libs.zxing)
  testImplementation(platform(libs.compose.bom))
  testImplementation(libs.compose.test)
}

val nativeLibraries = layout.buildDirectory.dir("rust/jniLibs")
val androidCore = tasks.register<Exec>("androidCore") {
  val core = file("../../shared/sync-core")
  inputs.file(core.resolve("native.sh"))
  inputs.dir(core.resolve("src"))
  outputs.dir(nativeLibraries)
  commandLine("bash", core.resolve("native.sh"), "android", nativeLibraries.get().asFile)
}
android.sourceSets["main"].jniLibs.srcDir(nativeLibraries.get().asFile)
tasks.named("preBuild") { dependsOn(androidCore) }
