// Records, sign-in, texts and days without any Android code, so they are tested in seconds.
plugins {
  `java-test-fixtures`
  alias(libs.plugins.kotlin.jvm)
  alias(libs.plugins.serialization)
}

kotlin { jvmToolchain(21) }

dependencies {
  api(libs.coroutines)
  api(libs.serialization)
  implementation(libs.okhttp)
  implementation(libs.sqlite)
  // Android has this library built in, so tests on a computer write dates and money the same way.
  testFixturesImplementation(libs.icu)
  testImplementation(kotlin("test"))
  testImplementation(libs.coroutines.test)
}

tasks.test { useJUnitPlatform() }

// The same texts as the web and the iPhone. Each keeps its own folder inside the app.
val texts = tasks.register<Sync>("texts") {
  into(layout.buildDirectory.dir("texts"))
  from("../../shared/messages") {
    include("*.json")
    exclude("package.json")
    into("tupa/messages")
  }
  from("../../apple/account/Sources/TupaAccount/Resources/Localizable.xcstrings") {
    into("tupa")
    rename { "account.json" }
  }
  from("../../shared/cities/cities.txt") { into("tupa") }
}

sourceSets.main { resources.srcDir(texts) }

// The JVM and emulator run the same Rust source as the APK.
val hostLibrary = layout.buildDirectory.file("rust/" + System.mapLibraryName("tupa_core")).get().asFile
val hostCore = tasks.register<Exec>("hostCore") {
  val core = file("../../shared/sync-core")
  inputs.file(core.resolve("native.sh"))
  inputs.dir(core.resolve("src"))
  outputs.file(hostLibrary)
  commandLine("bash", core.resolve("native.sh"), "host", hostLibrary)
}
// Robolectric runs the app on the host. Android's AAR only carries device
// binaries. Use the matching desktop driver for local unit tests, never APKs.
val sqliteVersion = libs.sqlite.get().version
rootProject.allprojects {
  configurations.matching { it.name.endsWith("UnitTestRuntimeClasspath") }.configureEach {
    resolutionStrategy.dependencySubstitution {
      for (library in listOf("sqlite", "sqlite-bundled")) {
        substitute(module("androidx.sqlite:$library"))
          .using(module("androidx.sqlite:$library-jvm:$sqliteVersion"))
      }
    }
  }

  tasks.withType<Test>().configureEach {
    dependsOn(hostCore)
    inputs.file(hostLibrary)
    systemProperty("tupa.test.core", hostLibrary.absolutePath)
  }
}
