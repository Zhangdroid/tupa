plugins {
  alias(libs.plugins.android.app)
  alias(libs.plugins.compose)
}

android {
  namespace = "one.tupa.trip.app"
  compileSdk { version = release(37) { minorApiLevel = 1 } }
  buildToolsVersion = "37.0.0"
  defaultConfig {
    applicationId = "one.tupa.trip"
    minSdk = 30
    targetSdk = 37
    versionCode = 2
    versionName = "0.9.1"
  }
  buildTypes {
    release {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "rules.pro")
      // One file for every phone. The map brings a large engine for each kind of processor, and x86 with
      // 32 bits is only found in old emulators.
      ndk.abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64")
    }
    // As fast as a release, to try on an emulator without a key for the store.
    create("preview") {
      initWith(getByName("release"))
      signingConfig = signingConfigs.getByName("debug")
      matchingFallbacks += "release"
    }
  }
  testOptions.unitTests {
    isIncludeAndroidResources = true
    all {
      it.maxHeapSize = "3g"
      it.systemProperty("robolectric.graphicsMode", "NATIVE")
      it.systemProperty("robolectric.pixelCopyRenderMode", "hardware")
      it.systemProperty("screens", layout.buildDirectory.dir("screens").get().asFile.path)
      it.outputs.dir(layout.buildDirectory.dir("screens"))
    }
  }
  // The checks that every app shares.
  sourceSets["test"].kotlin.srcDir("../../../../packages/app-android/testing")
  // A list of libraries that only Google can read.
  dependenciesInfo { includeInApk = false }
  packaging { resources.excludes += "META-INF/{AL2.0,LGPL2.1,versions/**}" }
}

kotlin { jvmToolchain(21) }

dependencies {
  implementation(project(":tupa-ui"))
  implementation(project(":tupa-map"))
  implementation(project(":trip-core"))
  implementation(libs.navigation.runtime)
  implementation(libs.navigation.ui)
  implementation(libs.splash)
  testImplementation(platform(libs.compose.bom))
  testImplementation(libs.compose.test)
  testImplementation(libs.robolectric)
  debugImplementation(platform(libs.compose.bom))
  debugImplementation(libs.compose.test.manifest)
}
