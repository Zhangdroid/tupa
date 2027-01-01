package one.tupa.records

import kotlin.test.Test
import kotlin.test.assertEquals

class StorageCapacityTest {
  @Test fun allowancesRequireMeasuredUsage() {
    val room = RustCore.room(9_000_000_000, 1_000_000_000, -1)
    assertEquals(8_000_000_000, room)
    assertEquals(1, RustCore.cost(0, -1, room, 0, room, 0, 0))
    assertEquals(0, RustCore.cost(0, -1, room, 0, room, -1, 0))
    assertEquals(500L, RustCore.step(60_000))
  }
}
