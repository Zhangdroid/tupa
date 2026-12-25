package one.tupa.trip

import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import one.tupa.world.WorldPhoto

class TripDraftTest {
  private val kyoto =
    TripDestination("Kyoto", "Kyoto, Japan", "JP", "Asia/Tokyo", "JPY", 35.0, 135.7)
  private val lisbon = TripDestination("Lisbon", "Portugal", "PT", "Europe/Lisbon", "EUR")
  private val new = TripDraft(home = "USD", here = ZoneId.of("America/New_York"))
  private val day = LocalDate.parse("2027-04-05")

  private fun TripDraft.ready() = assertIs<Checked.Ready<TripInput>>(input()).input

  @Test
  fun aPlaceIsEnough() {
    assertEquals("error.destination", assertIs<Checked.Mistake>(new.input()).text)
    val input = new.adding(kyoto).choosing(day, false).ready()
    assertEquals("Kyoto 2027", input.title)
    assertEquals("Asia/Tokyo" to "JPY", input.details.timeZone to input.details.currency)
    assertEquals(day to day, input.details.startDay to input.details.endDay)
  }

  @Test
  fun textStillInTheFieldsCounts() {
    val draft = new.copy(query = " Porto ", name = "Mia")
    assertEquals(listOf("Porto"), draft.ready().details.destinations?.map { it.name })
    assertEquals(listOf("Mia"), draft.people)
  }

  @Test
  fun anotherFirstPlaceBringsItsOwnTimeAndMoney() {
    val both = new.adding(kyoto).adding(lisbon)
    assertEquals("JPY", both.currency)
    assertEquals("EUR" to "Europe/Lisbon", both.leading(lisbon).run { currency to zone })
    assertEquals("JPY", both.copy(chosenCurrency = "JPY").leading(lisbon).currency)
  }

  @Test
  fun theSecondTapEndsTheTrip() {
    val begun = new.choosing(day, false)
    val long = begun.choosing(day.plusDays(3), true)
    // Another first day keeps the length.
    assertEquals(day.plusDays(5), long.choosing(day.plusDays(2), false).end)
    assertEquals(day.plusDays(3), begun.choosing(day.plusDays(3), true).end)
    // An earlier day begins anew.
    assertEquals(day.minusDays(1), begun.choosing(day.minusDays(1), true).start)
  }

  @Test
  fun aNameMaySayWhereItGoesUntilSomeoneChooses() {
    val guessed = new.copy(title = "Lisbon").guessing(lisbon)
    assertEquals(listOf(lisbon), guessed.places)
    assertEquals(emptyList(), guessed.guessing(null).places)
    val chosen = guessed.adding(kyoto)
    assertEquals(chosen, chosen.guessing(null))
  }

  @Test
  fun thePhotoFollowsThePlaceUntilSomeoneChooses() {
    fun photo(id: String, width: Int) =
      WorldPhoto(id, "https://images.example/$id", width, 900, "#aabbcc", null, "A", "https://a", "S", "https://s")
    val draft = new.adding(kyoto).copy(offered = listOf(photo("tall", 600), photo("wide", 1600)))
    assertEquals("wide", draft.ready().photo?.id)
    val drawn = draft.copy(look = TripDraft.Look.Drawing).ready()
    assertNull(drawn.photo)
    assertEquals(true, drawn.drawn)
    val tall = draft.copy(look = TripDraft.Look.Photo(draft.offered[0]))
    assertEquals("tall", tall.copy(offered = emptyList()).ready().photo?.id)
  }

  @Test
  fun aBudgetHasToBeANumber() =
    assertEquals("error.budget", assertIs<Checked.Mistake>(new.adding(kyoto).copy(budget = "much").input()).text)
}
