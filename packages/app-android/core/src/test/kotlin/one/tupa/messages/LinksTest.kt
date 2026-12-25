package one.tupa.messages

import kotlin.test.Test
import kotlin.test.assertEquals

class LinksTest {
  @Test
  fun findsAddressesInsideAText() {
    assertEquals(
      listOf(
        LinkedText("Menu: "),
        LinkedText("example.com/…", "https://www.example.com/menu?day=2"),
        LinkedText(". Map "),
        LinkedText("example.org", "http://example.org/"),
        LinkedText("）"),
      ),
      linked("Menu: https://www.example.com/menu?day=2. Map http://example.org/）"),
    )
    assertEquals(listOf(LinkedText("Bring https:// cash")), linked("Bring https:// cash"))
  }
}
