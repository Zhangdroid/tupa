import TupaCore

/// Byte counts from the installation. An absent measurement differs from a measured zero.
public enum StorageCapacity {
  public enum Cost: String, Sendable { case gratis, own, aws }

  public static func room(quota: Int, used: Int, free: Int?) -> Int {
    Int(tupa_room(Int64(quota), Int64(used), Int64(free ?? -1)))
  }

  public static func cost(
    aws: Bool, free: Int?, room: Int, files: Int, fileLimit: Int?, records: Int?, recordLimit: Int?
  ) -> Cost? {
    switch tupa_cost(
      aws ? 1 : 0, Int64(free ?? -1), Int64(room), Int64(files), Int64(fileLimit ?? -1),
      Int64(records ?? -1), Int64(recordLimit ?? -1))
    {
    case 1: .gratis
    case 2: .own
    case 3: .aws
    default: nil
    }
  }

  public static func step(for most: Int) -> Int { Int(tupa_step(Int64(most))) }
}
