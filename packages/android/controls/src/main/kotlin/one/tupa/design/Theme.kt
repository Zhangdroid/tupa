package one.tupa.design

import android.content.res.AssetManager
import android.provider.Settings
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/** The colors of the design, between light, 0, and dark, 1. */
@Immutable
class TupaColors(val darkness: Float) {
  private fun mix(pair: TupaTokens.Pair) = lerp(pair.light, pair.dark, darkness)

  val ink = mix(TupaTokens.ColorValue.Ink)
  val onInk = mix(TupaTokens.ColorValue.OnInk)
  val muted = mix(TupaTokens.ColorValue.Muted)
  val page = mix(TupaTokens.ColorValue.Page)
  val danger = mix(TupaTokens.ColorValue.Danger)
  val dangerFill = mix(TupaTokens.ColorValue.DangerFill)
  val line = mix(TupaTokens.ColorValue.Line)
  val surface = mix(TupaTokens.ColorValue.Surface)
  /** What a field and a quiet button lie in. */
  val field = mix(TupaTokens.ColorValue.SurfaceSoft)
  val raised = mix(TupaTokens.ColorValue.Raised)
  /** What floats over the page, such as a menu. Nothing below shows through its words. */
  val floating = raised.compositeOver(page)
  val lit = mix(TupaTokens.ColorValue.Lit)
  val stone = mix(TupaTokens.ColorValue.Stone)
  val cool = mix(TupaTokens.ColorValue.Cool)
  val warm = mix(TupaTokens.ColorValue.Warm)
  val shade = mix(TupaTokens.ColorValue.Shade)
  val onPhoto = mix(TupaTokens.ColorValue.OnPhoto)
  val outline = mix(TupaTokens.ColorValue.Outline)
  val mapPaper = mix(TupaTokens.ColorValue.MapPaper)
  val mapPanel = mix(TupaTokens.ColorValue.MapPanel)
  val mapSign = mix(TupaTokens.ColorValue.MapSign)
  val onMapSign = mix(TupaTokens.ColorValue.OnMapSign)
  val mapQuiet = mix(TupaTokens.ColorValue.MapQuiet)

  val isDark
    get() = darkness > 0.5f

  companion object {
    val Light = TupaColors(0f)
    val Dark = TupaColors(1f)
  }
}

private val LocalColors = compositionLocalOf { TupaColors.Light }
/** Those of the phone, also below something that lies on a photo. */
private val LocalPageColors = staticCompositionLocalOf { TupaColors.Light }
private val LocalFont = staticCompositionLocalOf<FontFamily> { FontFamily.Default }
private val LocalCalm = staticCompositionLocalOf { false }
private val LocalPhotoBehind = staticCompositionLocalOf { false }

object Tupa {
  val colors: TupaColors
    @Composable @ReadOnlyComposable get() = LocalColors.current

  /** The person asked their phone for less motion. */
  val reduceMotion: Boolean
    @Composable @ReadOnlyComposable get() = LocalCalm.current

  /** A photo fills the page behind. */
  val standsOnPhoto: Boolean
    @Composable @ReadOnlyComposable get() = LocalPhotoBehind.current

  /** Very large text needs the whole width, so what usually stands beside it goes below. */
  val largeText: Boolean
    @Composable @ReadOnlyComposable get() = LocalDensity.current.fontScale >= 1.5f

  val font: FontFamily
    @Composable @ReadOnlyComposable get() = LocalFont.current
}

@OptIn(ExperimentalTextApi::class)
private fun family(file: String, assets: AssetManager) =
  FontFamily(
    listOf(400, 500, 600, 700, 800).map {
      Font(
        path = "tupa/$file.ttf",
        assetManager = assets,
        weight = FontWeight(it),
        variationSettings = FontVariation.Settings(FontVariation.weight(it)),
      )
    }
  )

/** Our font lacks many characters of these languages. Two fonts in one word would look broken. */
private val latinOnly = setOf("zh-Hant", "ja", "ko")

/**
 * The page color, the font and the words of a Tupa app. [dark] is null to follow the device.
 * [language] is that of the messages.
 */
@Composable
fun TupaTheme(language: String, dark: Boolean? = null, content: @Composable () -> Unit) {
  val context = LocalContext.current
  val calm = remember {
    Settings.Global.getFloat(
      context.contentResolver,
      Settings.Global.ANIMATOR_DURATION_SCALE,
      1f,
    ) == 0f
  }
  val font =
    remember(language) {
      family(if (language in latinOnly) "TupaRoundedLatin" else "TupaRounded", context.assets)
    }
  // Light and dark melt into each other.
  val darkness by
    animateFloatAsState(if (dark ?: isSystemInDarkTheme()) 1f else 0f, tween(450), label = "dark")
  val colors = remember(darkness) { TupaColors(darkness) }
  CompositionLocalProvider(
    LocalFont provides font,
    LocalWholeWords provides (language == "ko"),
    LocalCalm provides calm,
    LocalPageColors provides colors,
  ) {
    WithColors(colors, content)
  }
}

@Composable
private fun WithColors(colors: TupaColors, content: @Composable () -> Unit) {
  MaterialTheme(
    colorScheme =
      lightColorScheme(
        primary = colors.ink,
        onPrimary = colors.onInk,
        background = colors.page,
        onBackground = colors.ink,
        surface = colors.page,
        onSurface = colors.ink,
        onSurfaceVariant = colors.muted,
        error = colors.danger,
      )
  ) {
    CompositionLocalProvider(
      LocalColors provides colors,
      LocalContentColor provides colors.ink,
      LocalTextStyle provides tupaText(17),
      LocalTextSelectionColors provides TextSelectionColors(colors.ink, colors.lit.copy(alpha = 0.4f)),
      // Controls answer to a finger in their own way.
      LocalIndication provides Dimming,
      content = content,
    )
  }
}

/** Light words, because what is inside lies on a photo or on one of our pictures. */
@Composable
fun OnPhoto(content: @Composable () -> Unit) {
  CompositionLocalProvider(LocalPhotoBehind provides true) { WithColors(TupaColors.Dark, content) }
}

/** The colors of the phone again, for a piece of paper such as a map that lies between dark cards. */
@Composable
fun OffPhoto(content: @Composable () -> Unit) {
  CompositionLocalProvider(LocalPhotoBehind provides false, LocalOnGlass provides false) {
    WithColors(LocalPageColors.current, content)
  }
}

private val LocalWholeWords = staticCompositionLocalOf { false }
private val wholeWords = LineBreak(LineBreak.Strategy.HighQuality, LineBreak.Strictness.Normal, LineBreak.WordBreak.Phrase)

/** The style of words of this size. [tight] is for large titles. */
@Composable
@ReadOnlyComposable
fun tupaText(
  size: Int,
  weight: Int = TupaTokens.Weight.Body,
  color: Color = Color.Unspecified,
  tight: Boolean = false,
  digits: Boolean = false,
  leading: Float = if (tight) 1.12f else 1.32f,
) =
  TextStyle(
    color = color,
    fontFamily = LocalFont.current,
    fontSize = size.sp,
    fontWeight = FontWeight(weight),
    letterSpacing = if (tight) (-0.02).em else 0.em,
    lineHeight = leading.em,
    // Digits of one width keep a clock or a column from moving.
    fontFeatureSettings = if (digits) "tnum" else null,
    platformStyle = PlatformTextStyle(includeFontPadding = false),
    lineHeightStyle =
      LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
    // Android breaks Korean between any two syllables, unless it goes by words.
    lineBreak = if (LocalWholeWords.current) wholeWords else LineBreak.Unspecified,
  )
