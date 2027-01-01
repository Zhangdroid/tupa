package one.tupa.records

import kotlin.test.Test
import kotlin.test.assertEquals

class AnswerTest {
  @Test fun neverAcceptAnAnswerAfterSignOut() {
    assertEquals(0, RustCore.answer(0, 200))
    assertEquals(0, RustCore.answer(0, 503))
    assertEquals(1, RustCore.answer(1, 503))
    assertEquals(2, RustCore.answer(1, 200))
    assertEquals(3, RustCore.answer(1, 403))
  }
}
