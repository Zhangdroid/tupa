package one.tupa.trip.app

import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.provider.Settings
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import androidx.core.net.toUri
import androidx.core.view.WindowCompat
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import one.tupa.messages.AccountTexts
import one.tupa.messages.Messages
import one.tupa.testing.WordsFit
import one.tupa.trip.Checked
import one.tupa.trip.Phase
import one.tupa.trip.Price
import one.tupa.trip.StopDetails
import one.tupa.trip.StopInput
import one.tupa.trip.StopKind
import one.tupa.trip.StopValues
import one.tupa.trip.Trip
import one.tupa.trip.TripPlan
import one.tupa.trip.addPeople
import one.tupa.trip.input
import one.tupa.trip.of
import one.tupa.trip.saveStop
import one.tupa.trip.shelve
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Opens every page with the samples and keeps a picture of each in `build/screens`, so that the
 * pages can be looked at without an emulator.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [36], application = TripApp::class)
class ScreensTest(private val name: String, private val device: String) {
  companion object {
    private const val PHONE = "w411dp-h891dp-xhdpi"

    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun looks() =
      listOf(
        arrayOf("en-light", "en-rUS-$PHONE"),
        arrayOf("zh-dark", "b+zh+Hans+CN-w411dp-h891dp-night-xhdpi"),
        arrayOf("de-small", "de-rDE-w360dp-h640dp-xhdpi"),
        // Only every page, to see that the words fit.
        arrayOf("en-words", "en-rUS-w360dp-h800dp-xhdpi"),
        arrayOf("fr-words", "fr-rFR-w360dp-h800dp-xhdpi"),
        arrayOf("es-words", "es-rES-w360dp-h800dp-xhdpi"),
        arrayOf("ja-words", "ja-rJP-w360dp-h800dp-xhdpi"),
        arrayOf("ko-words", "ko-rKR-w360dp-h800dp-xhdpi"),
        arrayOf("zh-Hant-words", "b+zh+Hant+TW-w360dp-h800dp-xhdpi"),
      )
  }

  @get:Rule val rule = createAndroidComposeRule<MainActivity>()
  @get:Rule val words = WordsFit(rule)

  init {
    warmUpGraphics()
    RuntimeEnvironment.setQualifiers(device)
    val phone = shadowOf(RuntimeEnvironment.getApplication().packageManager)
    phone.setSystemFeature(PackageManager.FEATURE_CAMERA_ANY, true)
  }

  private val onlyWords = name.endsWith("-words")

  private fun pass(milliseconds: Long) {
    // Photos come from another thread, and time stands still for them.
    repeat(6) {
      deliverChanges()
      rule.mainClock.advanceTimeBy(milliseconds / 6)
      org.robolectric.shadows.ShadowLooper.idleMainLooper()
      Thread.sleep(if (onlyWords) 20 else 120)
    }
  }

  private fun keep(page: String) {
    val session = (rule.activity.application as TripApp).session
    val written = session.open.value.store?.content?.value?.records.toString()
    words.look(page, written)
    if (onlyWords) return
    val picture = rule.screen()
    val file = File(System.getProperty("screens")!!, "$name-$page.png")
    file.parentFile!!.mkdirs()
    file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 90, it) }
  }

  /** The clock and the three buttons of the phone have to be readable on what lies behind them. */
  private fun barsFit(isDark: Boolean) {
    val window = rule.activity.window
    val bars = WindowCompat.getInsetsController(window, window.decorView)
    assertEquals(!isDark, bars.isAppearanceLightStatusBars)
    assertEquals(!isDark, bars.isAppearanceLightNavigationBars)
    assertFalse(window.isNavigationBarContrastEnforced)
  }

  @Test
  fun everyPage() {
    rule.mainClock.autoAdvance = false
    pass(2400)
    keep("0-intro")
    val session = (rule.activity.application as TripApp).session
    val t = Messages(
      Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!,
      "trip/messages",
    )
    rule.onNode(hasText(t("front.next"))).performClick()
    pass(1500)
    keep("0b-days")
    rule.onNode(hasText(t("front.next"))).performClick()
    pass(1500)
    rule.onAllNodes(hasText(t("intro.example.money"))).onLast().performClick()
    pass(900)
    keep("0c-example")
    rule.onNode(hasText(t("front.next"))).performClick()
    pass(1500)
    keep("0d-own")
    rule.onNode(hasText(t("front.connect"))).performClick()
    pass(1500)
    keep("1-sign-in")
    rule.onNode(hasText(AccountTexts(t.language)("Scan a code"))).performClick()
    pass(1500)
    keep("1b-scan")
    rule.onNode(hasText(AccountTexts(t.language)("Cancel"))).performClick()
    pass(900)
    rule.runOnUiThread { session.openSamples(t.language) }
    pass(3000)
    keep("2-home")
    barsFit(isDark = name == "zh-dark")
    rule.onNode(hasContentDescription(t("nav.add"))).performClick()
    pass(1200)
    keep("2b-add-at-home")
    rule.onNode(hasText(t("nav.trip"))).performClick()
    pass(1800)
    keep("2c-new-trip")
    val name =
      mapOf(
        "de" to "Lissabon", "es" to "Lisboa", "fr" to "Lisbonne", "ja" to "リスボン", "ko" to "리스본",
        "zh" to "里斯本",
      )[t.language.take(2)] ?: "Lisbon"
    rule.onNode(hasContentDescription(t("form.destination"))).performTextInput(name.take(if (name[0] < 'z') 3 else 2))
    val lisbon = rule.onAllNodes(hasText(name))
    // Reading the list of cities takes real time, more on a busy computer.
    for (turn in 1..20) if (lisbon.fetchSemanticsNodes().isEmpty()) pass(600)
    pass(900)
    keep("2d-places")
    lisbon.onFirst().performClick()
    pass(900)
    rule.onNode(hasText(t("form.arrive"))).performClick()
    pass(900)
    // The top of the calendar is in sight, and a finger pulls the rest up.
    rule.onNode(hasText(t("form.dates"))).performTouchInput { swipeUp(endY = -600f) }
    pass(900)
    keep("2e-dates")
    val last = java.time.YearMonth.now().atEndOfMonth()
    val written = one.tupa.time.Days(t, one.tupa.app.AndroidPatterns, false).long(last)
    rule.onNode(hasContentDescription(written)).performClick()
    pass(400)
    keep("2e2-chosen")
    rule.onNode(hasContentDescription(t("common.save"))).performClick()
    pass(3000)
    keep("2f-new-trip-page")
    // No forecast reaches Lisbon, so its days say what is usual, and the end of the page explains it.
    val page = rule.onAllNodes(hasScrollAction()).onFirst()
    page.performTouchInput { swipeUp() }
    pass(1800)
    keep("2f2-usual")
    repeat(3) { page.performTouchInput { swipeDown() } }
    pass(1800)
    rule.onNode(hasContentDescription(t("trip.edit"))).performClick()
    pass(1800)
    keep("2g-edit-trip")
    rule.onNode(hasContentDescription(t("common.close"))).performClick()
    pass(1200)
    rule.onNode(hasContentDescription(t("trip.back"))).performClick()
    pass(1800)
    rule.onNode(hasContentDescription(t("settings.title"))).performClick()
    pass(1200)
    keep("3-settings")
    rule.onNode(hasContentDescription(t("common.close"))).performClick()
    pass(1200)
    val trip = Trip.all(session.open.value.store!!.content.value.records).first()
    rule.onAllNodes(hasText(trip.title)).onFirst().performClick()
    pass(3600)
    keep("4-trip")
    // This page is always dark, also after the phone went from night to day.
    barsFit(isDark = true)
    rule.runOnUiThread {
      val activity = rule.activity
      activity.window.decorView.dispatchConfigurationChanged(activity.resources.configuration)
    }
    pass(300)
    barsFit(isDark = true)
    val plan = TripPlan.of(trip.id, session.open.value.store!!.content.value.records)!!
    // Its card stands in today. On a small phone it begins below the edge.
    val next = rule.onAllNodes(hasText(plan.next!!.title)).onFirst()
    val edge = rule.onRoot().fetchSemanticsNode().size.height * 0.7f
    for (turn in 1..4) {
      if (next.fetchSemanticsNode().positionInRoot.y < edge) break
      rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp(startY = 1000f, endY = 700f) }
      pass(700)
    }
    next.performClick()
    pass(1200)
    keep("5-plan")
    rule.onNode(hasContentDescription(t("common.edit"))).performClick()
    pass(1600)
    keep("5b-edit")
    // The form is the last thing on the screen that scrolls.
    val form = rule.onAllNodes(hasScrollAction()).onLast()
    form.performTouchInput { swipeUp() }
    pass(900)
    // What is next depends on the hour. The details of a booked plan, such as the dinner, are open.
    if (plan.next!!.details.status == null) rule.onNode(hasText(t("form.details"))).performClick()
    else rule.onNode(hasText(t("form.details"))).assertDoesNotExist()
    pass(900)
    form.performTouchInput { swipeUp() }
    pass(900)
    val provider = rule.onNode(hasContentDescription(t("form.provider")))
    provider.assertExists()
    keep("5c-edit-details")
    // A tap on its name begins to write, and goes on after what is there, not in front of it.
    val typed = provider.fetchSemanticsNode().config[SemanticsProperties.EditableText].text
    provider.performTouchInput { click(centerLeft + Offset(12f, 0f)) }
    pass(600)
    provider.assertIsFocused()
    provider.performTextInput("Abc")
    pass(600)
    provider.performTouchInput { click(centerLeft + Offset(12f, 0f)) }
    pass(600)
    provider.performTextInput("d")
    pass(600)
    assertEquals("${typed}Abcd", provider.fetchSemanticsNode().config[SemanticsProperties.EditableText].text)
    rule.onNode(hasText(t("common.delete"))).performClick()
    pass(1500)
    keep("5d-deleted")
    rule.onNode(hasText(t("common.undo"))).performClick()
    pass(900)
    keep("5e-back")
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp() }
    pass(1800)
    keep("6-days")
    val map = rule.onNode(hasContentDescription(t("trip.map")))
    for (turn in 1..14) {
      val top = map.fetchSemanticsNode().positionInRoot.y
      val height = rule.onRoot().fetchSemanticsNode().size.height
      if (top in height * 0.1f..height * 0.5f) break
      val isBelow = top > height * 0.5f
      rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput {
        if (isBelow) swipeUp(startY = 1000f, endY = 700f) else swipeDown(startY = 700f, endY = 1000f)
      }
      pass(700)
    }
    pass(1800)
    keep("6b-map-card")
    map.performClick()
    pass(2400)
    keep("6c-map")
    val far = TripPlan.of(trip.id, session.open.value.store!!.content.value.records)!!
    val days = one.tupa.time.Days(t, one.tupa.app.AndroidPatterns, false)
    rule.onNode(hasContentDescription(days.long(far.days[1].day))).performClick()
    pass(1200)
    rule.onAllNodes(hasText(far.days[1].stops.first { it.details.latitude != null }.title)).onFirst().performClick()
    pass(1600)
    keep("6d-map-day")
    rule.onNode(hasContentDescription(t("trip.backToPlan"))).performClick()
    pass(1200)
    rule.onNode(hasContentDescription(t("nav.add"))).performClick()
    pass(1200)
    keep("7-add")
    val line = rule.onNode(hasContentDescription(t("say.label")))
    line.performTextInput(if (t.language.startsWith("zh")) "明天晚上7点和小林吃饭" else "Dinner tomorrow at 7:30 PM")
    pass(2600)
    keep("8-add-plan")
    rule.onAllNodes(hasText(t("nav.expense"))).onLast().performClick()
    pass(1200)
    keep("9-add-expense")
    rule.onNode(hasText(t("kind.meal"))).performClick()
    pass(600)
    rule.onAllNodes(hasContentDescription(t("common.add"))).onLast().performClick()
    pass(1200)
    keep("10-added")
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeDown(endY = 9000f) }
    pass(1800)
    keep("11-tiles")
    val back = hasContentDescription(t("trip.backToPlan"))
    rule.onAllNodes(hasText(t("trip.money"))).onFirst().performClick()
    pass(2400)
    keep("12-money")
    val paid = rule.onAllNodes(hasText(t("money.settle"))).onFirst().fetchSemanticsNode().boundsInRoot
    val owed = rule.onAllNodes(hasText("44", substring = true)).fetchSemanticsNodes().map { it.boundsInRoot }
    assertTrue("The button stands beside the amount", owed.any { paid.top < it.bottom && paid.bottom > it.top })
    rule.onAllNodes(hasText(t("money.settle"))).onFirst().performClick()
    pass(900)
    keep("13-settled")
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp(startY = 1000f, endY = 700f) }
    pass(1200)
    rule.onNode(hasText(t("money.converter"))).performClick()
    pass(1500)
    rule.onNode(hasText(t("settle.one"))).performClick()
    pass(1200)
    keep("13b-rates")
    rule.onNode(hasContentDescription(t("common.close"))).performClick()
    pass(1200)
    rule.onNode(back).performClick()
    pass(1200)
    rule.onAllNodes(hasText(t("trip.ideas"))).onFirst().performClick()
    pass(2400)
    rule.onAllNodes(hasText(plan.ideas.first().name)).onFirst().performClick()
    pass(1200)
    keep("14-ideas")
    rule.onNode(back).performClick()
    pass(1200)
    rule.onAllNodes(hasText(t("trip.list"))).onFirst().performClick()
    pass(2400)
    keep("15-list")
  }
  /** Opens the trip of the examples that is under way. */
  private fun openSamples(): Pair<Messages, () -> TripPlan> {
    assumeFalse("Only every page", onlyWords)
    rule.mainClock.autoAdvance = false
    pass(2400)
    val session = (rule.activity.application as TripApp).session
    val language = Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!
    rule.runOnUiThread { session.openSamples(language) }
    pass(3000)
    val trip = Trip.all(session.open.value.store!!.content.value.records).first()
    rule.onAllNodes(hasText(trip.title)).onFirst().performClick()
    pass(3600)
    return Messages(language, "trip/messages") to
      { TripPlan.of(trip.id, session.open.value.store!!.content.value.records)!! }
  }

  private fun showsPart(name: String) {
    rule.onAllNodes(hasText(name)).onFirst().shown().performClick()
    pass(2400)
  }

  /** An idea says what it kept, also before it has a day, and one tap takes its new day back. */
  @Test
  fun anIdeaGetsADayInItsForm() {
    val (t, plan) = openSamples()
    val store = (rule.activity.application as TripApp).session.open.value.store!!
    val dinner = plan().stops.first { it.kind == StopKind.Meal && !it.anytime }
    rule.runOnUiThread {
      val form = StopValues.of(plan(), "USD", stop = dinner).copy(day = null)
      val _ = store.shelve(plan().trip, dinner, (form.input(dinner.title, plan(), dinner) as Checked.Ready).input)
    }
    pass(1200)
    showsPart(t("trip.ideas"))
    rule.onAllNodes(hasText(dinner.title)).onLast().performClick()
    pass(2400)
    keep("30-idea-in-view")
    val edit = rule.onNode(hasText(t("common.edit")))
    val plus = rule.onNode(hasContentDescription(t("ideas.add"))).fetchSemanticsNode().boundsInRoot
    assertTrue(edit.fetchSemanticsNode().boundsInRoot.bottom <= plus.top)
    edit.performClick()
    pass(1600)
    rule.onNode(hasText(t("form.time"))).assertExists()
    keep("31-idea-keeps")
    val days = one.tupa.time.Days(t, one.tupa.app.AndroidPatterns, false)
    val day = plan().days.last().day
    rule.onNode(hasText(t("form.when"))).performClick()
    pass(900)
    rule.onAllNodes(hasText(days.short(day), substring = true)).onLast().performClick()
    pass(900)
    rule.onNode(hasContentDescription(t("common.save"))).performClick()
    pass(1500)
    rule.onNode(hasText(t("ideas.scheduled", "title" to dinner.title, "day" to days.short(day)))).assertExists()
    keep("32-idea-on-a-day")
    assertEquals(day, plan().stops.first { it.title == dinner.title }.day)
    rule.onNode(hasText(t("common.undo"))).performClick()
    pass(1200)
    assertTrue(plan().ideas.any { it.name == dinner.title })
  }

  /** The page goes to a new plan, on a day further down and on one further up. */
  @Test
  fun aDebtShowsItsExpenses() {
    val (t, plan) = openSamples()
    showsPart(t("trip.money"))
    val from = plan().owed.first { it.to == plan().trip.me?.id }.from
    rule.onAllNodes(hasText(t("money.owesYou", "from" to plan().trip.name(from)), substring = true)).onFirst().performScrollTo().performClick()
    pass(2400)
    keep("34-debt")
    rule.onAllNodes(hasText("Haruka", substring = true)).onLast().performClick()
    pass(2400)
    rule.onNode(hasText(t("form.editExpense"))).assertIsDisplayed()
  }

  @Test
  fun aNewPlanIsInSight() {
    val (t, _) = openSamples()
    val height = rule.onAllNodes(isRoot()).onFirst().fetchSemanticsNode().size.height
    for ((title, line) in listOf("Massage" to "Massage in 4 days at 3 pm", "Karaoke" to "Karaoke tomorrow at 1 pm")) {
      rule.onNode(hasContentDescription(t("nav.add"))).performClick()
      pass(1500)
      rule.onNode(hasContentDescription(t("say.label"))).performTextInput(line)
      pass(2400)
      rule.onAllNodes(hasContentDescription(t("common.add"))).onLast().performClick()
      pass(2400)
      keep("33-$title")
      val box = rule.onAllNodes(hasText(title, substring = true)).onFirst().fetchSemanticsNode().boundsInRoot
      assertTrue("$title is at $box of $height", box.top > height * 0.15f && box.bottom < height * 0.85f)
    }
  }

  /** The largest text of the phone. Nothing is wider than the screen, and no amount breaks. */
  @Test
  @Config(fontScale = 2f)
  fun largeText() {
    val (t, _) = openSamples()
    keep("40-large-trip")
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp() }
    pass(1800)
    keep("41-large-days")
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeDown(endY = 9000f) }
    pass(1800)
    for (part in listOf("trip.money", "trip.ideas", "trip.list")) {
      showsPart(t(part))
      keep("42-large-" + part.substringAfter("."))
      rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp() }
      pass(1500)
      keep("43-large-" + part.substringAfter("."))
      rule.onNode(hasContentDescription(t("trip.backToPlan"))).performClick()
      pass(1500)
    }
  }

  /** Hours of twelve, whatever the language usually has. AM and PM stand on the line of the time. */
  @Test
  fun halfDays() {
    Settings.System.putString(
      RuntimeEnvironment.getApplication().contentResolver,
      Settings.System.TIME_12_24,
      "12",
    )
    rule.activityRule.scenario.recreate()
    openSamples()
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp() }
    pass(1800)
    keep("44-half-days")
  }

  /** In the bar the name of the trip ends before the buttons, also with many people beside them. */
  @Test
  fun nameInTheBar() {
    val (t, plan) = openSamples()
    val session = (rule.activity.application as TripApp).session
    rule.runOnUiThread { session.open.value.store!!.addPeople(plan().trip, listOf("Noor")) }
    pass(900)
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp() }
    pass(1800)
    keep("45-name-in-the-bar")
    val name = rule.onNode(hasText(plan().trip.title) and SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading))
    val button = rule.onNode(hasContentDescription(t("trip.edit")))
    val end = name.fetchSemanticsNode().boundsInRoot.right
    val begin = button.fetchSemanticsNode().boundsInRoot.left
    assertTrue("The name ends at $end, and the button begins at $begin", end <= begin)
  }

  /** The name in the picture of the form never slides under the close button. */
  @Test
  fun nameInTheForm() {
    val (t) = openSamples()
    rule.onNode(hasContentDescription(t("trip.edit"))).performClick()
    pass(1800)
    val form = rule.onAllNodes(hasScrollAction()).onLast()
    for (step in 1..2) {
      // It stops where the finger does.
      form.performTouchInput {
        down(Offset(centerX, 1000f))
        repeat(10) { moveBy(Offset(0f, -16f)) }
        advanceEventTime(300)
        up()
      }
      pass(900)
      keep("46-name-in-the-form-$step")
    }
  }

  /** Nobody pays in pesetas any more. */
  @Test
  fun moneyInUse() {
    assumeFalse("Only every page", onlyWords)
    val codes = allCurrencies(java.util.Locale.US).map { it.first }
    assertTrue(codes.containsAll(listOf("USD", "EUR", "JPY", "CNY", "TWD", "CHF", "MAD", "ISK")))
    assertEquals(emptyList<String>(), codes.filter { it in listOf("ADP", "AFA", "ALK", "DEM", "ESP", "TRL") })
    assertTrue("${codes.size}", codes.size in 140..175)
  }

  /** A pale sky under the name of a finished trip. */
  @Test
  fun paleSky() {
    val (t, _) = openSamples()
    rule.onNode(hasContentDescription(t("trip.back"))).performClick()
    pass(2400)
    rule.onAllNodes(hasScrollAction()).onFirst().performTouchInput { swipeUp() }
    pass(1500)
    val records = (rule.activity.application as TripApp).session.open.value.store!!.content.value.records
    val finished = Trip.all(records).last { it.phase == Phase.Past }
    if (rule.onAllNodes(hasText(finished.title)).fetchSemanticsNodes().isEmpty()) {
      rule.onAllNodes(hasText(t("home.past"))).onLast().performClick()
      pass(1500)
    }
    rule.onAllNodes(hasText(finished.title)).onLast().shown().performClick()
    pass(3600)
    keep("46-pale-sky")
  }

  /** Pulls the page up until this is well in sight. */
  private fun SemanticsNodeInteraction.shown(): SemanticsNodeInteraction {
    // Rows of photos scroll as well, but sideways.
    val page = SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)
    val height = rule.onAllNodes(isRoot()).onLast().fetchSemanticsNode().size.height
    for (turn in 1..12) {
      val box = fetchSemanticsNode().boundsInRoot
      if (box.height > 0 && box.bottom < height * 0.8f) break
      rule.onAllNodes(page).onLast().performTouchInput { swipeUp(centerY, centerY - 300f) }
      pass(700)
      // The end of the page, or a sheet that shows all of itself. Out of sight, nothing has a size.
      if (box.height > 0 && fetchSemanticsNode().boundsInRoot == box) break
    }
    return this
  }

  /** A booking outlives what happens to its plan: a cost, new dates and a day that opens again. */
  @Test
  fun aBookingStays() {
    rule.mainClock.autoAdvance = false
    pass(1200)
    val session = (rule.activity.application as TripApp).session
    val t = Messages(
      Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!,
      "trip/messages",
    )
    rule.runOnUiThread { session.openSamples(t.language) }
    pass(1800)
    val store = session.open.value.store!!
    // The same trip all the way. With new dates it may be over, and another one stands first.
    val trip = Trip.all(store.content.value.records).first().id
    fun plan() = TripPlan.of(trip, store.content.value.records)!!
    val title = t("example.activity")
    val today = java.time.Instant.now().atZone(plan().trip.timeZone).toLocalDate()
    val details = StopDetails(confirmation = "KX-88", price = Price(3_000, "JPY"))
    // The last minute of the day, as what is over folds away.
    val ride = StopInput(title, StopKind.Activity, today, java.time.LocalTime.of(23, 59), details = details)
    rule.runOnUiThread { val _ = store.saveStop(plan().trip, ride) }
    rule.onAllNodes(hasText(plan().trip.title)).onFirst().performClick()
    pass(3000)
    fun open() {
      rule.onAllNodes(hasContentDescription(title, substring = true) or hasText(title)).onFirst().shown().performClick()
      pass(1500)
    }
    fun press(text: String, wait: Long = 1500) {
      rule.onAllNodes(hasText(t(text)) or hasContentDescription(t(text))).onLast().performClick()
      pass(wait)
    }
    open()
    keep("20-price")
    press("stop.addPrice")
    press("common.save")
    open()
    keep("20b-expense")
    press("stop.seeExpense")
    rule.onNode(hasText(t("form.editExpense"))).assertExists()
    press("common.close")
    assertEquals(1, plan().expenses.count { it.purchase.title == title })

    val before = plan().trip.details
    val last = before.startDay!!.plusDays(1).takeIf { it.month == before.startDay!!.month } ?: before.startDay!!
    rule.onNode(hasContentDescription(t("trip.edit"))).performClick()
    pass(1800)
    rule.onNode(hasText(t("form.goHome"))).shown().performClick()
    pass(1200)
    val written = one.tupa.time.Days(t, one.tupa.app.AndroidPatterns, false).long(last)
    rule.onAllNodes(hasContentDescription(written)).onLast().shown().performClick()
    pass(1200)
    rule.onNode(hasText(t("form.stayed"))).shown()
    pass(600)
    keep("21-dates")
    press("common.save")
    keep("21b-changed")
    assertEquals(last, plan().trip.details.endDay)
    press("common.undo")
    assertEquals(before.startDay to before.endDay, plan().trip.details.run { startDay to endDay })

    open()
    press("common.edit")
    rule.onNode(hasText(t("form.when"))).shown().performClick()
    pass(900)
    press("form.someday")
    press("common.save")
    keep("22-idea")
    val idea = plan().ideas.single { it.name == title }
    assertEquals(details, idea.planned?.details)
    press("common.undo")
    assertEquals(today, plan().stops.single { it.title == title }.day)
  }

  /** Someone sends a copy, and someone else looks at it before it is theirs. */
  @Test
  fun aCopyTravels() {
    rule.mainClock.autoAdvance = false
    pass(1200)
    val session = (rule.activity.application as TripApp).session
    val language = Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!
    val t = Messages(language, "trip/messages")
    rule.runOnUiThread { session.openSamples(t.language) }
    pass(1800)
    val store = session.open.value.store!!
    fun trips() = Trip.all(store.content.value.records)
    fun plan(trip: Trip) = TripPlan.of(trip.id, store.content.value.records)!!
    fun press(text: String) {
      rule.onAllNodes(hasText(t(text)) or hasContentDescription(t(text))).onLast().shown().performClick()
      pass(1500)
    }
    val first = trips().first()
    rule.onAllNodes(hasText(first.title)).onFirst().performClick()
    pass(3000)
    rule.onNode(hasContentDescription(t("trip.people", "count" to first.people.size))).performClick()
    pass(1500)
    press("people.invite")
    keep("23-copy")
    press("copy.send")
    val chooser = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
    val sent = chooser.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)!!
    val link = sent.getStringExtra(Intent.EXTRA_TEXT)!!
    press("common.close")
    val before = trips().size

    fun open(link: String) {
      val intent = Intent(Intent.ACTION_VIEW, link.toUri())
      rule.runOnUiThread { InstrumentationRegistry.getInstrumentation().callActivityOnNewIntent(rule.activity, intent) }
      pass(1800)
    }
    open("https://tupa.one/i#9.abcdefghij")
    keep("23b-newer")
    press("import.close")
    open(link)
    keep("24-import")
    assertEquals(before, trips().size)
    press("import.addTrip")
    keep("24b-added")
    assertEquals(before + 1, trips().size)
    val made = trips().single { it.title == first.title && it.id != first.id }
    assertEquals(first.destinations, made.destinations)
    assertEquals(plan(first).stops.map { it.title }, plan(made).stops.map { it.title })
    assertEquals(0, plan(made).expenses.size)

    // An assistant made this one: {"type":"expenses","expenses":[{"title":"Lunch","amount":3000,"currency":"JPY"}]}
    val spent = trips().sumOf { plan(it).expenses.size }
    rule.onNode(hasContentDescription(t("nav.add"))).performClick()
    pass(1500)
    rule.onNode(hasContentDescription(t("say.label"))).performTextInput(LUNCH)
    pass(2400)
    keep("25-paste")
    press("common.add")
    keep("25b-money")
    assertEquals(spent + 1, trips().sumOf { plan(it).expenses.size })
  }

  /** What was paid back stands at the end of the money, and can be taken back. */
  @Test
  fun paidBack() {
    rule.mainClock.autoAdvance = false
    pass(1200)
    val session = (rule.activity.application as TripApp).session
    val t = Messages(
      Messages.closest(rule.activity.resources.configuration.locales[0].toLanguageTag())!!,
      "trip/messages",
    )
    rule.runOnUiThread { session.openSamples(t.language) }
    pass(1800)
    val trip = Trip.all(session.open.value.store!!.content.value.records).first()
    rule.onAllNodes(hasText(trip.title)).onFirst().performClick()
    pass(3000)
    rule.onAllNodes(hasText(t("trip.money"))).onFirst().shown().performClick()
    pass(2400)
    rule.onAllNodes(hasText(t("money.settle"))).onFirst().shown().performClick()
    pass(1200)
    rule.onNode(hasText(t("money.repaid"))).shown()
    pass(1200)
    keep("26-paid-back")
    rule.onNode(hasText(t("money.repaid"))).assertIsDisplayed()
  }
}

private const val LUNCH =
  "https://tupa.one/i#3.RYy7CsMgFIZfRf7ZQejmIyQZAp1K6RDMgQjpUfRYIuK7N5kyf5cGqZFgQUckzpShIclH2Abxsl_oST9itS41K89qrEECur4L-77dqbDbzsfyDYUF9mGM0XAlJWJXT2GYX-if_gc"
