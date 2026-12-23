package one.tupa.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.annotation.RequiresApi
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.util.Locale
import one.tupa.account.Memory
import one.tupa.design.Icon
import one.tupa.design.Tupa
import one.tupa.design.TupaIcon
import one.tupa.design.TupaTokens
import one.tupa.design.pressable
import one.tupa.understanding.spokenTags

/**
 * Turns speech into text on this device, or not at all, and lets the device find out which language
 * someone speaks. Where it knows no language of theirs without sending the voice away, [able] is
 * false and there is no button. The keyboard has its own.
 *
 * It needs Android 13, which can say what it recognizes by itself. Android 14 changes the language
 * while someone speaks. Before that it listens for the likeliest one.
 */
class Dictation
internal constructor(
  private val context: Context,
  private val memory: Memory,
  private val usual: List<Locale>,
) {
  enum class Phase {
    Idle,
    /** The system asks whether the app may listen. */
    Asking,
    Listening,
    Failed,
    Refused,
  }

  var phase by mutableStateOf(Phase.Idle)
    private set

  /** Everything heard since it started. The last words may still change after it stopped. */
  var text by mutableStateOf("")
    private set

  private var languages by mutableStateOf(emptyList<String>())
  val able
    get() = languages.isNotEmpty()

  val listening
    get() = phase == Phase.Asking || phase == Phase.Listening

  private var recognizer: SpeechRecognizer? = null
  internal var ask: () -> Unit = {}

  /** Finds out what the device can recognize. It takes a moment. */
  internal fun open() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_MICROPHONE)) return
    if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) return
    val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
    this.recognizer = recognizer
    recognizer.checkRecognitionSupport(request(emptyList()), context.mainExecutor, Support())
  }

  internal fun close() {
    recognizer?.destroy()
    recognizer = null
  }

  fun start() {
    if (!able || listening) return
    cancel()
    if (context.mayListen()) listen()
    else {
      phase = Phase.Asking
      ask()
    }
  }

  internal fun answer(allowed: Boolean) {
    // Someone may have stopped it while the system asked.
    if (phase != Phase.Asking) return
    if (allowed) listen() else phase = Phase.Refused
  }

  /** Someone can come back from the settings with the permission. */
  internal fun look() {
    if (phase == Phase.Refused && context.mayListen()) phase = Phase.Idle
  }

  /** Keeps what was heard. */
  fun stop() {
    if (phase == Phase.Listening) recognizer?.stopListening()
    if (listening) phase = Phase.Idle
  }

  /** Forgets what was heard. */
  fun cancel() {
    // Without a listener no late words arrive.
    recognizer?.setRecognitionListener(Deaf)
    recognizer?.cancel()
    text = ""
    phase = Phase.Idle
  }

  private fun listen() {
    phase = Phase.Listening
    recognizer?.setRecognitionListener(Listener())
    recognizer?.startListening(request(languages))
  }

  private fun request(languages: List<String>) =
    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      val first = languages.firstOrNull() ?: return@apply
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, first)
      if (languages.size == 1 || Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        return@apply
      }
      val all = ArrayList(languages)
      putExtra(
        RecognizerIntent.EXTRA_ENABLE_LANGUAGE_SWITCH,
        RecognizerIntent.LANGUAGE_SWITCH_QUICK_RESPONSE,
      )
      putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES, all)
      putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES, all)
    }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private inner class Support : RecognitionSupportCallback {
    override fun onSupportResult(support: RecognitionSupport) {
      languages = spokenTags(support.installedOnDeviceLanguages, usual, memory.read(SPOKEN))
    }

    override fun onError(error: Int) = Unit
  }

  private object Deaf : Ear()

  private inner class Listener : Ear() {
    override fun onPartialResults(partialResults: Bundle?) = hear(partialResults)

    override fun onResults(results: Bundle?) {
      hear(results)
      end()
    }

    override fun onError(error: Int) {
      if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) phase = Phase.Refused
      else end()
    }

    override fun onLanguageDetection(results: Bundle) {
      val tag = results.getString(SpeechRecognizer.DETECTED_LANGUAGE) ?: return
      if (tag !in languages) return
      languages = listOf(tag) + (languages - tag)
      memory.write(SPOKEN, tag)
    }

    private fun hear(results: Bundle?) {
      val best = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
      if (!best.isNullOrBlank()) text = best
    }

    private fun end() {
      if (phase == Phase.Listening) phase = if (text.isEmpty()) Phase.Failed else Phase.Idle
    }
  }

  private companion object {
    const val SPOKEN = "tupa.spoken"
  }
}

private fun Context.mayListen() =
  checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

private open class Ear : RecognitionListener {
  override fun onReadyForSpeech(params: Bundle?) = Unit

  override fun onBeginningOfSpeech() = Unit

  override fun onRmsChanged(rmsdB: Float) = Unit

  override fun onBufferReceived(buffer: ByteArray?) = Unit

  override fun onEndOfSpeech() = Unit

  override fun onError(error: Int) = Unit

  override fun onResults(results: Bundle?) = Unit

  override fun onPartialResults(partialResults: Bundle?) = Unit

  override fun onEvent(eventType: Int, params: Bundle?) = Unit
}

/** Speech for one screen. It ends with it, and when the app goes to the back. */
@Composable
fun rememberDictation(): Dictation {
  val context = LocalContext.current
  val memory = LocalSession.current.memory
  val locales = LocalConfiguration.current.locales
  val language = LocalSpeech.current.days.locale
  val dictation =
    remember(locales, language) {
      // The language of the app comes from the first of the device that Tupa speaks.
      val own = (0 until locales.size()).map { locales[it] }
      Dictation(context, memory, own.filter { it.language == language.language } + own)
    }
  val ask = rememberLauncherForActivityResult(RequestPermission()) { dictation.answer(it) }
  dictation.ask = { ask.launch(Manifest.permission.RECORD_AUDIO) }
  DisposableEffect(dictation) {
    dictation.open()
    onDispose { dictation.close() }
  }
  LifecycleResumeEffect(dictation) {
    dictation.look()
    // The question of the system also takes the front.
    onPauseOrDispose { if (dictation.phase == Dictation.Phase.Listening) dictation.stop() }
  }
  return dictation
}

/** The microphone becomes a square while it listens. */
@Composable
fun MicrophoneButton(listening: Boolean, label: String, onClick: () -> Unit) {
  val colors = Tupa.colors
  val on by
    animateFloatAsState(if (listening) 1f else 0f, TupaTokens.Motion.lift(), label = "listening")
  val fill by animateColorAsState(if (listening) colors.ink else colors.field, label = "fill")
  val shown = if (Tupa.reduceMotion) if (listening) 1f else 0f else on
  Box(
    Modifier.size(TupaTokens.Size.Touch + 4.dp)
      .pressable(depth = 0.92f, onClick = onClick)
      .background(fill, CircleShape)
      .semantics { contentDescription = label },
    Alignment.Center,
  ) {
    Icon(TupaIcon.Mic, Modifier.grows(1 - shown), color = colors.ink)
    Box(
      Modifier.grows(shown).size(14.dp).background(colors.onInk, RoundedCornerShape(4.dp))
    )
  }
}

private fun Modifier.grows(share: Float) = graphicsLayer {
  alpha = share.coerceIn(0f, 1f)
  scaleX = 0.3f + 0.7f * share
  scaleY = scaleX
}
