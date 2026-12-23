package one.tupa.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.camera.compose.CameraXViewfinder
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.SurfaceRequest
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.lifecycle.awaitInstance
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import java.util.concurrent.Executors
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.awaitCancellation
import one.tupa.account.AccountProblem
import one.tupa.account.PairingLink
import one.tupa.design.OnPhoto
import one.tupa.design.QuietButton
import one.tupa.design.SoftButton
import one.tupa.design.tupaText

internal fun Context.hasCamera() = packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)

private fun Context.mayUseCamera() =
  checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/** The camera, looking for the QR code of a signed-in device. */
@Composable
internal fun CodeScanner(onClosed: () -> Unit, onFound: (PairingLink) -> Unit) {
  val words = LocalSpeech.current.account
  val context = LocalContext.current
  val haptics = LocalHapticFeedback.current
  // Null until the person has answered.
  var allowed by remember { mutableStateOf(if (context.mayUseCamera()) true else null) }
  var foreign by remember { mutableStateOf(false) }
  var broken by remember { mutableStateOf(false) }
  val ask = rememberLauncherForActivityResult(RequestPermission()) { allowed = it }
  LaunchedEffect(Unit) { if (allowed == null) ask.launch(Manifest.permission.CAMERA) }
  // Someone can come back from the settings with the permission.
  LifecycleResumeEffect(Unit) {
    if (context.mayUseCamera()) allowed = true
    onPauseOrDispose {}
  }

  Dialog(
    onClosed,
    DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
  ) {
    OnPhoto {
      Box(Modifier.fillMaxSize().background(Color.Black)) {
        if (allowed == true && !broken) {
          Camera(
            onText = { text ->
              try {
                val link = PairingLink.read(text)
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                onFound(link)
                true
              } catch (_: AccountProblem) {
                foreign = true
                false
              }
            },
            onFailure = { broken = true },
          )
        }
        Column(
          Modifier.align(Alignment.BottomCenter)
            .fillMaxWidth()
            .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.8f))))
            .navigationBarsPadding()
            .padding(start = 24.dp, end = 24.dp, top = 64.dp, bottom = 24.dp),
          Arrangement.spacedBy(16.dp),
          Alignment.CenterHorizontally,
        ) {
          val message =
            when {
              allowed == false -> "Allow the camera in Settings to scan a code."
              broken -> "The camera is not available. Sign in with your password."
              foreign -> "This is not a Tupa sign-in code."
              else -> "On a signed-in computer, open Tupa and choose Show the code."
            }
          Crossfade(message, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, label = "says") {
            Text(
              words(it),
              Modifier.widthIn(max = 420.dp).fillMaxWidth(),
              textAlign = TextAlign.Center,
              style = tupaText(17, 500, Color.White),
            )
          }
          if (allowed == false) {
            SoftButton(words("Open Settings")) {
              val page = Uri.fromParts("package", context.packageName, null)
              context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, page))
            }
          }
          QuietButton(words("Cancel"), onClick = onClosed)
        }
      }
    }
  }
}

/** [onText] returns whether the text was the code, which ends the scan. */
@Composable
private fun Camera(onText: (String) -> Boolean, onFailure: () -> Unit) {
  val context = LocalContext.current
  val owner = LocalLifecycleOwner.current
  val heard by rememberUpdatedState(onText)
  var surface by remember { mutableStateOf<SurfaceRequest?>(null) }
  LaunchedEffect(owner) {
    val main = context.mainExecutor
    val worker = Executors.newSingleThreadExecutor()
    var finished = false
    val preview = Preview.Builder().build().apply { setSurfaceProvider { surface = it } }
    // A code can be small in the picture. Only the newest one is read, so nothing piles up.
    val analysis = ImageAnalysis.Builder().build()
    val reader = CodeReader()
    analysis.setAnalyzer(worker) { image ->
      val text = image.use(reader::read) ?: return@setAnalyzer
      main.execute { if (!finished) finished = heard(text) }
    }
    try {
      val cameras = ProcessCameraProvider.awaitInstance(context)
      try {
        val back = CameraSelector.DEFAULT_BACK_CAMERA
        val side = if (cameras.hasCamera(back)) back else CameraSelector.DEFAULT_FRONT_CAMERA
        cameras.bindToLifecycle(owner, side, preview, analysis)
        awaitCancellation()
      } finally {
        cameras.unbind(preview, analysis)
      }
    } catch (stop: CancellationException) {
      throw stop
    } catch (_: Exception) {
      onFailure()
    } finally {
      worker.shutdown()
    }
  }
  surface?.let { CameraXViewfinder(it, Modifier.fillMaxSize()) }
}

/** Reads QR codes on the phone itself, also the wrong way round, such as light on dark. */
internal class CodeReader {
  private val reader =
    MultiFormatReader().apply {
      setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE)))
    }

  fun read(image: ImageProxy): String? {
    val light = image.planes[0]
    val bytes = ByteArray(light.buffer.remaining()).also(light.buffer::get)
    return read(
      // The last row can be shorter than the others.
      PlanarYUVLuminanceSource(
        bytes.copyOf(light.rowStride * image.height),
        light.rowStride,
        image.height,
        0,
        0,
        image.width,
        image.height,
        false,
      )
    )
  }

  fun read(source: LuminanceSource): String? {
    for (picture in listOf(source, source.invert())) {
      try {
        return reader.decodeWithState(BinaryBitmap(HybridBinarizer(picture))).text
      } catch (_: NotFoundException) {
        // Nothing there, or not yet sharp.
      } finally {
        reader.reset()
      }
    }
    return null
  }
}
