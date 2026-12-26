package one.tupa.trip.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color as Paint
import android.graphics.ImageDecoder
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.OpenMultipleDocuments
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.nio.ByteBuffer
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import one.tupa.app.LocalNotices
import one.tupa.design.FormGroup
import one.tupa.design.QuietButton
import one.tupa.design.RoundButton
import one.tupa.design.Sheet
import one.tupa.design.Tupa
import one.tupa.design.Icon
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.tupaText
import one.tupa.records.RecordStore
import one.tupa.trip.Paper
import one.tupa.trip.Phase
import one.tupa.trip.PickedPaper
import one.tupa.trip.TripPlan
import one.tupa.trip.addPapers
import one.tupa.trip.papersOf
import one.tupa.trip.remove

/** Tickets are needed where there is no connection, so they come to the phone with the trip. */
@Composable
fun KeepPapers(plan: TripPlan, store: RecordStore) {
  val wanted = if (plan.trip.phase == Phase.Past) emptyList() else plan.papers.map { it.assetId }
  LaunchedEffect(store, wanted) {
    for (asset in wanted) {
      val _ = store.file(asset, plan.trip.zoneId)
    }
  }
}

/**
 * The tickets of a plan or an idea, or the receipts of an expense, and the way to add one.
 * [onRemoved] closes what lies above.
 */
@Composable
fun Papers(plan: TripPlan, of: String, store: RecordStore, receipt: Boolean = false, onRemoved: () -> Unit) {
  val t = LocalFormats.current.t
  val notices = LocalNotices.current
  val papers = plan.papersOf(of)
  var shown by remember { mutableStateOf<Paper?>(null) }
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    if (papers.isNotEmpty()) FormGroup {
      for (paper in papers) {
        Row(
          Modifier.fillMaxWidth().clickable { shown = paper }.padding(8.dp),
          Arrangement.spacedBy(12.dp),
          Alignment.CenterVertically,
        ) {
          Face(paper, plan, store)
          Text(paper.title, Modifier.weight(1f), style = tupaText(17, 600))
          if (!plan.trip.readOnly) {
            RoundButton(TupaIcon.Trash, t("paper.remove", "title" to paper.title)) {
              val undo = store.remove(plan.trip, paper.id)
              onRemoved()
              notices.show(t("paper.removed", "title" to paper.title), t("common.undo"), undo)
            }
          }
        }
      }
    }
    if (!plan.trip.readOnly) AddPaper(plan, of, store, receipt)
  }
  shown?.let { PaperSheet(it, plan, store) { shown = null } }
}

@Composable
private fun AddPaper(plan: TripPlan, of: String, store: RecordStore, receipt: Boolean) {
  val t = LocalFormats.current.t
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  var problem by remember { mutableStateOf<String?>(null) }
  val picker =
    rememberLauncherForActivityResult(OpenMultipleDocuments()) { chosen ->
      if (chosen.isNotEmpty()) scope.launch {
        val files = withContext(Dispatchers.IO) { chosen.mapNotNull { read(context, it) } }
        problem =
          runCatching { if (files.isNotEmpty()) store.addPapers(plan.trip, of, files) }
            .fold({ if (files.size < chosen.size) t("paper.refused") else null }) { t("paper.failed") }
      }
    }
  QuietButton(t(if (receipt) "paper.addReceipt" else "paper.add"), Modifier.fillMaxWidth()) { picker.launch(Paper.types.toTypedArray()) }
  problem?.let { Text(it, Modifier.padding(horizontal = 8.dp), style = tupaText(15)) }
}

/** Null when it is too large, or not one of the kinds that can be shown. */
private fun read(context: Context, address: Uri): PickedPaper? = runCatching {
    val files = context.contentResolver
    val mime = files.getType(address)?.takeIf { it in Paper.types } ?: return null
    val name =
      files.query(address, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      }
    val bytes = files.openInputStream(address)?.use(::upToTheLargest)
    if (bytes == null) null else PickedPaper(name.orEmpty(), mime, bytes)
  }
  .getOrNull()

/** Stops at the first byte too many, so that a film of an hour is not read to its end. */
private fun upToTheLargest(file: InputStream): ByteArray? {
  val read = ByteArrayOutputStream()
  val part = ByteArray(64 * 1024)
  while (true) {
    val count = file.read(part)
    if (count < 0) return read.toByteArray()
    read.write(part, 0, count)
    if (read.size() > Paper.BYTES) return null
  }
}

@Composable
private fun Face(paper: Paper, plan: TripPlan, store: RecordStore) {
  val pages by produceState<List<Bitmap>?>(null, paper.assetId) {
    value = pagesOf(paper, plan, store, longest = 200, most = 1)
  }
  Box(
    Modifier.size(48.dp)
      .clip(RoundedCornerShape(14.dp))
      .background(Tupa.colors.ink.copy(alpha = 0.08f)),
    Alignment.Center,
  ) {
    val page = pages?.firstOrNull()
    if (page == null) Icon(TupaIcon.Ticket, Modifier.size(22.dp))
    else Image(page.asImageBitmap(), null, Modifier.size(48.dp), contentScale = ContentScale.Crop)
  }
}

/** The pages of a ticket, white as paper also at night, because a scanner reads a code best there. */
@Composable
fun PaperSheet(paper: Paper, plan: TripPlan, store: RecordStore, onClosed: () -> Unit) {
  val t = LocalFormats.current.t
  var isAway by remember { mutableStateOf(false) }
  val pages by produceState<List<Bitmap>?>(null, paper.assetId) {
    value = pagesOf(paper, plan, store, longest = 2400, most = 20)
    isAway = value.isNullOrEmpty()
  }
  Sheet(paper.title, t("common.close"), onClosed) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      if (isAway) Text(t("paper.away"), Modifier.padding(vertical = 24.dp), style = tupaText(17))
      for (page in pages.orEmpty()) {
        Image(
          page.asImageBitmap(),
          paper.title,
          Modifier.fillMaxWidth()
            .aspectRatio(page.width.toFloat() / page.height)
            .clip(RoundedCornerShape(TupaTokens.Radius.Field))
            .background(Color.White),
        )
      }
    }
  }
}

/** Drawn here, so it opens without another app. Null when the file is not on this phone yet. */
private suspend fun pagesOf(
  paper: Paper,
  plan: TripPlan,
  store: RecordStore,
  longest: Int,
  most: Int,
): List<Bitmap>? {
  val file = store.file(paper.assetId, plan.trip.zoneId) ?: return null
  return withContext(Dispatchers.IO) {
    runCatching { if (paper.mime == "application/pdf") drawn(file, longest, most) else listOf(decoded(file, longest)) }
      .getOrNull()
  }
}

private fun decoded(file: ByteArray, longest: Int): Bitmap =
  ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(file))) { decoder, info, _ ->
    val scale = longest.toFloat() / max(info.size.width, info.size.height)
    if (scale < 1) {
      decoder.setTargetSize(
        (info.size.width * scale).roundToInt().coerceAtLeast(1),
        (info.size.height * scale).roundToInt().coerceAtLeast(1),
      )
    }
  }

private fun drawn(file: ByteArray, longest: Int, most: Int): List<Bitmap> {
  // The renderer reads only from a file of its own.
  val copy = File.createTempFile("paper", null)
  try {
    copy.writeBytes(file)
    return ParcelFileDescriptor.open(copy, ParcelFileDescriptor.MODE_READ_ONLY).use { opened ->
      PdfRenderer(opened).use { pdf ->
        (0 until minOf(pdf.pageCount, most)).map { index ->
          pdf.openPage(index).use { page ->
            val scale = longest.toFloat() / max(page.width, page.height)
            createBitmap(
                (page.width * scale).roundToInt().coerceAtLeast(1),
                (page.height * scale).roundToInt().coerceAtLeast(1),
              )
              .also {
                it.eraseColor(Paint.WHITE)
                page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              }
          }
        }
      }
    }
  } finally {
    copy.delete()
  }
}
