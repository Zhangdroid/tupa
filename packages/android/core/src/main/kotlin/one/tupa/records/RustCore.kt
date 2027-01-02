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

  external fun patch(fields: Int, removals: Int, overlap: Int): Int
  external fun overlay(deleted: Int, intent: Int, order: Int): Int
  external fun backfill(cursor: Long, prior: Int, unfinished: Int): Int
  external fun migrate(version: Int, marker: Int, empty: Int): Int
  external fun legacy(copies: Int, archived: Int, matches: Int): Int
  external fun delta(previous: Long, next: Long, prefix: Int, sameUploads: Int): Int
  external fun storage(request: Int, state: Int, current: Int, approved: Int): Int
  external fun revision(kind: Int, selected: Int): Int
  external fun answer(current: Int, status: Int): Int
  external fun room(quota: Long, used: Long, free: Long): Long
  external fun cost(aws: Int, free: Long, room: Long, files: Long, fileLimit: Long, records: Long, recordLimit: Long): Int
  external fun step(most: Long): Long
  external fun participant(linked: Int, joined: Int, firstClaimed: Int): Int
  external fun share(total: Long, fixed: Long, count: Int, rank: Int): Long
  external fun amount(state: Long, low: Long, high: Long, count: Int, scale: Int, share: Int): Long
  external fun portion(total: Long, weight: Long, sum: Long, remainder: Int): Long
  external fun uneven(least: Long, most: Long): Int
  external fun span(start: Int, end: Int, today: Int): Long
  external fun next(anytime: Int, stay: Int, start: Int, end: Int): Int
  external fun gap(seconds: Int, flight: Int, stay: Int): Int
  external fun allowance(transit: Int, stay: Int, hasEnd: Int): Int
  external fun evening(end: Int, now: Int): Int
  external fun walk(centimeters: Int): Int
  external fun greeting(hour: Int): Int
  external fun preview(days: Int, flight: Int, weather: Int, offset: Int, stay: Int): Int
  external fun date(year: Int, month: Int, day: Int, months: Int): Int
  external fun checkpoint(watermark: Long, next: Long, saved: Int, received: Int, same: Int): Int
  external fun directory(count: Int, limit: Int, more: Int, advances: Int, matches: Int, complete: Int, roles: Int): Int
  external fun entry(previous: Long, seq: Long, watermark: Long, clocksValid: Int, selected: Int, added: Int): Int
  external fun page(last: Long, cursor: Long, watermark: Long, count: Int, limit: Int, more: Int): Int
  external fun writable(viewer: Int, selected: Int, home: Int, explicitWrite: Int): Int
  external fun admit(held: Int, member: Int): Int
  external fun failure(status: Int): Int
  external fun syncDisplay(state: Int, hasHistory: Int): Int
  external fun retryDelay(status: Int, pending: Int, previous: Int): Int
  external fun plan(flags: Int, cursor: Long, latest: Long): Int
  external fun tick(last: Long, counter: Int, now: Long): Long
  external fun fits(count: Int, bytes: Int): Int
  external fun receipts(sent: Int, received: Int, ids: Int, zones: Int): Int
  external fun fields(orders: Int, count: Int): Int
  external fun confirm(mask: Int, slot: Int, queued: Int, record: Int, fields: Int): Int
  external fun conflict(guarded: Int, expected: Int, replay: Int): Int
  external fun recovery(action: Int, writable: Int, same: Int, busy: Int): Int
  external fun settle(sent: Int, confirmed: Int, referenced: Int): Int
  external fun success(synced: Int, pending: Int, now: Long): Long
}
