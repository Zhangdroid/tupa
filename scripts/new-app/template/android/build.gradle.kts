plugins {
  alias(libs.plugins.android.app) apply false
  alias(libs.plugins.android.library) apply false
  alias(libs.plugins.compose) apply false
  alias(libs.plugins.kotlin.jvm) apply false
  alias(libs.plugins.serialization) apply false
}

// Each app builds the shared parts for itself, so two apps never write to the same place.
subprojects {
  if (name.startsWith("tupa-")) layout.buildDirectory = rootProject.layout.buildDirectory.dir(name)
}
