package one.tupa.trip.app

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import java.io.File
import one.tupa.trip.CalendarWords
import one.tupa.trip.Formats
import one.tupa.trip.TripPlan
import one.tupa.trip.toCalendar

/** Hands all plans to the calendar of this phone. Where none opens the file, it can be sent on. */
fun openInCalendar(context: Context, plan: TripPlan, formats: Formats) {
  val t = formats.t
  val words =
    CalendarWords(t("form.number"), t("form.confirmation"), t("form.seat"), t("form.room"))
  // One file at a time, in a folder that this app shares nothing else from.
  val folder = File(context.cacheDir, "calendar").apply { mkdirs() }
  val file = File(folder, "trip.ics").apply { writeText(plan.toCalendar(words)) }
  val address = FileProvider.getUriForFile(context, context.packageName + ".files", file)
  val open =
    Intent(Intent.ACTION_VIEW)
      .setDataAndType(address, "text/calendar")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
  try {
    context.startActivity(open)
  } catch (_: ActivityNotFoundException) {
    val send =
      Intent(Intent.ACTION_SEND)
        .setType("text/calendar")
        .putExtra(Intent.EXTRA_STREAM, address)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData = ClipData.newRawUri(null, address)
    context.startActivity(Intent.createChooser(send, t("trip.toCalendar")))
  }
}
