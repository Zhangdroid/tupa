package one.tupa.records

import java.io.File

/** Scalar JNI bindings. The APK supplies the library for the device ABI. */
internal object RustCore {
  init {
    val host = System.getProperty("tupa.test.core")
    if (host == null || System.getProperty("java.vm.name") == "Dalvik") {
      System.loadLibrary("tupa_core")
    } else {
      // Each isolated JVM test class loader needs its own copy.
      val library = File.createTempFile("tupa", File(host).name)
      library.deleteOnExit()
      File(host).copyTo(library, overwrite = true)
      System.load(library.absolutePath)
    }
  }

  external fun admit(held: Int, member: Int): Int
  external fun failure(status: Int): Int
  external fun plan(flags: Int, cursor: Long, latest: Long): Int
  external fun tick(last: Long, counter: Int, now: Long): Long
  external fun fits(count: Int, bytes: Int): Int
  external fun settle(sent: Int, confirmed: Int, referenced: Int): Int
  external fun success(synced: Int, pending: Int, now: Long): Long
}
