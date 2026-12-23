// What the app keeps and does, without any Android code. It follows `shared/Core`.
plugins {
  alias(libs.plugins.kotlin.jvm)
  alias(libs.plugins.serialization)
}

kotlin { jvmToolchain(21) }

dependencies {
  api(project(":tupa-core"))
  testImplementation(kotlin("test"))
  testImplementation(testFixtures(project(":tupa-core")))
}

tasks.test { useJUnitPlatform() }

// The same texts and examples as the web and the iPhone.
val shared = tasks.register<Sync>("shared") {
  into(layout.buildDirectory.dir("shared"))
  from("../../shared") {
    include("messages/*.json", "samples.*.json", "types.json")
    into("sample")
  }
}

sourceSets.main { resources.srcDir(shared) }
