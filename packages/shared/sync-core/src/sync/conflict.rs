//! Revision guards, replay detection and private recovery.

// The bindings assign distinct wire tags to record types, never to permissions.
// A revision guard affects the entire operation, including deletion and restoration.
// 0 field clocks, 1 compare the previous version, 2 immutable.
export!(tupa_revision, Java_one_tupa_records_RustCore_revision,
    (kind: i32, selected: i32) -> i32 {
        const PURCHASE: i32 = 1;
        const REPAYMENT: i32 = 2;
        const REVERSAL: i32 = 3;
        const VISIT: i32 = 4;
        const HIGHLIGHT: i32 = 5;
        match kind {
            REPAYMENT | REVERSAL => 2,
            PURCHASE | VISIT | HIGHLIGHT => 1,
            _ => i32::from(selected != 0),
        }
    }
);

// A lost push response may leave several committed operations in the queue.
// Seeing any of their clocks on the same record is consistent with replay.
// This is only a review hint: never acknowledge writes from a timestamp.
export!(tupa_conflict, Java_one_tupa_records_RustCore_conflict,
    (guarded: i32, expected: i32, replay: i32) -> i32 {
        (guarded == 1 && expected != 1 && replay != 1) as i32
    }
);

// A review is bound to one live queue and the exact operation IDs seen by
// the caller. Never expose edits through a viewer or a narrower projection.
// Action 0 exports the reviewed changes, 1 pauses, 2 resumes for retry.
export!(tupa_recovery, Java_one_tupa_records_RustCore_recovery,
    (action: i32, writable: i32, same: i32, busy: i32) -> i32 {
        if writable != 1 || same != 1 || busy != 0 { return 0; }
        match action {
            0 => 1,
            1 => 2,
            2 => 3,
            _ => 0,
        }
    }
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guarded_operations_do_not_fall_back_to_field_clocks() {
        for selected in [0, 1] {
            assert_eq!(tupa_revision(0, selected), selected);
            for kind in [1, 4, 5] { assert_eq!(tupa_revision(kind, selected), 1); }
            for kind in [2, 3] { assert_eq!(tupa_revision(kind, selected), 2); }
        }
    }

    #[test]
    fn review_distinguishes_replayed_writes_from_another_revision() {
        for expected in 0..=1 {
            for replay in 0..=1 {
                assert_eq!(tupa_conflict(0, expected, replay), 0);
                assert_eq!(tupa_conflict(1, expected, replay), 1 - (expected | replay));
            }
        }
    }

    #[test]
    fn recovery_requires_a_current_writable_review() {
        for action in 0..=2 {
            assert_eq!(tupa_recovery(action, 1, 1, 0), action + 1);
            assert_eq!(tupa_recovery(action, 0, 1, 0), 0);
            assert_eq!(tupa_recovery(action, 1, 0, 0), 0);
            assert_eq!(tupa_recovery(action, 1, 1, 1), 0);
        }
        assert_eq!(tupa_recovery(3, 1, 1, 0), 0);
    }
}
