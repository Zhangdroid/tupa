//! Legacy import, profile generations and SQLite transaction effects.

mod projection;
pub use projection::*;

// A completed migration leaves an independent directory marker. Never open
// stale legacy data if the current database disappears or has a newer format.
export!(tupa_migrate, Java_one_tupa_records_RustCore_migrate,
    (version: i32, marker: i32, empty: i32) -> i32 {
        match (version, marker, empty) {
            (0, 0, 1) => 1, // import, including a retry after transaction rollback
            (1, _, 0) => 2, // current, possibly interrupted before archiving
            _ => 0,
        }
    }
);

// The source may be retired only when it is unique, its digest still
// matches the committed import, and the archive slot is unoccupied.
// Never silently pick a winner between an active and a held history.
export!(tupa_legacy, Java_one_tupa_records_RustCore_legacy,
    (copies: i32, archived: i32, matches: i32) -> i32 {
        match (copies, archived, matches) {
            (1, 0, -1) => 1, // stage
            (1, 0, 1) => 2,  // archive
            _ => 0,          // retain and hide
        }
    }
);

// Both opaque Web generations and native integer revisions are compared
// under the SQLite transaction. One decision for the whole operation, never
// one boundary crossing per row. Missing, active, held, ambiguous, cleaning.
const WRITE: i32 = 1;
const CLEAR_BASE: i32 = 2;
const HOLD: i32 = 4;
const RELEASE: i32 = 8;
const READ: i32 = 16;
const REPLACE_QUEUE: i32 = 32;
const APPEND_QUEUE: i32 = 64;
const REPLACE_UPLOADS: i32 = 128;

// Native queues are ordered snapshots. The live store passes the previous
// snapshot from the same generation. A hold, refresh or metadata change has
// no queue cost. After settlement the survivors may be non-contiguous.
export!(tupa_delta, Java_one_tupa_records_RustCore_delta,
    (previous: i64, next: i64, prefix: i32, same_uploads: i32) -> i32 {
        let queue = if previous < 0 || prefix != 1 || next < previous {
            REPLACE_QUEUE
        } else if next > previous {
            APPEND_QUEUE
        } else {
            0
        };
        if previous < 0 || same_uploads != 1 { queue | REPLACE_UPLOADS } else { queue }
    }
);

export!(tupa_storage, Java_one_tupa_records_RustCore_storage,
    (request: i32, state: i32, current: i32, approved: i32) -> i32 {
        if current != 1 { return 0; }
        match (request, state) {
            (0, -1 | 0) => WRITE,
            (1, -1 | 0) => WRITE | CLEAR_BASE,
            (2, -1 | 0 | 1 | 3) => HOLD | CLEAR_BASE,
            (3, 1) if approved == 1 => RELEASE,
            (4, -1 | 0) => READ,
            _ => 0,
        }
    }
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_only_the_changed_queue_and_sources() {
        assert_eq!(tupa_delta(-1, 0, 1, 1), REPLACE_QUEUE | REPLACE_UPLOADS);
        assert_eq!(tupa_delta(0, 3, 1, 0), APPEND_QUEUE | REPLACE_UPLOADS);
        assert_eq!(tupa_delta(2, 3, 1, 1), APPEND_QUEUE);
        assert_eq!(tupa_delta(3, 3, 1, 1), 0);
        assert_eq!(tupa_delta(3, 3, 1, 0), REPLACE_UPLOADS);
        assert_eq!(tupa_delta(3, 3, 0, 1), REPLACE_QUEUE);
        assert_eq!(tupa_delta(3, 2, 1, 1), REPLACE_QUEUE);
        assert_eq!(tupa_delta(3, 0, 0, 0), REPLACE_QUEUE | REPLACE_UPLOADS);
    }

    #[test]
    fn storage_never_reimports_after_cutover_or_releases_a_hold_on_save() {
        assert_eq!(tupa_migrate(0, 0, 1), 1);
        assert_eq!(tupa_migrate(0, 1, 1), 0);
        assert_eq!(tupa_migrate(0, 0, 0), 0);
        assert_eq!(tupa_migrate(1, 0, 0), 2);
        assert_eq!(tupa_migrate(2, 1, 0), 0);
        assert_eq!(tupa_legacy(1, 0, -1), 1);
        assert_eq!(tupa_legacy(1, 0, 1), 2);
        for (copies, archived, matches) in [(1, 0, 0), (2, 0, -1), (2, 0, 1), (1, 1, 1)] {
            assert_eq!(tupa_legacy(copies, archived, matches), 0);
        }
        for request in 0..5 {
            for state in -1..=3 {
                assert_eq!(tupa_storage(request, state, 0, 1), 0);
                let allowed = match request {
                    0 | 1 | 4 => state == -1 || state == 0,
                    2 => state != 2,
                    _ => state == 1,
                };
                assert_eq!(tupa_storage(request, state, 1, 1) != 0, allowed);
            }
        }
        assert_eq!(tupa_storage(3, 1, 1, 0), 0);
        assert_eq!(tupa_storage(2, 0, 1, 0), HOLD | CLEAR_BASE);
        assert_eq!(tupa_storage(0, 0, 1, 0), WRITE);
        assert_eq!(tupa_storage(1, 0, 1, 0), WRITE | CLEAR_BASE);
    }
}
