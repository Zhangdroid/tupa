import TupaCore

/// Policy for a private read. Status zero means the service has not answered.
public enum AnswerPolicy: Int32, Sendable {
  case discard, cached, fresh, forget

  public static func decide(current: Bool, status: Int) -> Self {
    Self(rawValue: tupa_answer(current ? 1 : 0, Int32(clamping: status))) ?? .discard
  }
}
