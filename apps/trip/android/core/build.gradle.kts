// What a trip is and does, without any Android code. It follows `apps/trip/shared`.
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

// The same texts, places and examples as the web and the iPhone.
val shared = tasks.register<Sync>("shared") {
  into(layout.buildDirectory.dir("shared"))
  from("../../shared") {
    include("messages/*.json", "words.json", "understand.json", "places.json", "samples.*.json", "sights.*.json")
    into("trip")
  }
}

sourceSets.main { resources.srcDir(shared) }
