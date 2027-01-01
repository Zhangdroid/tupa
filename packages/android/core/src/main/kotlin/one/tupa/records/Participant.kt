package one.tupa.records

/** Resolve identity within already authorized records, sorted by creation. */
fun <Person> ownParticipant(
  people: List<Person>,
  account: String?,
  joined: Boolean,
  member: (Person) -> String?,
): Person? {
  val linked = account?.let { id -> people.indexOfFirst { member(it) == id } } ?: -1
  val first = people.firstOrNull()?.let(member)
  return people.getOrNull(RustCore.participant(linked, if (joined) 1 else 0, if (first == null) 0 else 1))
}
