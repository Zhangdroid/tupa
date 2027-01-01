import TupaCore

/// Resolve identity within already authorized records, sorted by creation.
public func ownParticipant<Person>(
  _ people: [Person], account: String?, joined: Bool, member: (Person) -> String?
) -> Person? {
  let linked = account.flatMap { id in people.firstIndex { member($0) == id } }
  let first = people.first.flatMap(member)
  let index = Int(tupa_participant(Int32(linked ?? -1), joined ? 1 : 0, first == nil ? 0 : 1))
  return people.indices.contains(index) ? people[index] : nil
}
