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
}
