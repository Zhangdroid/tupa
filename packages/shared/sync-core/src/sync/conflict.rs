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

// Up to fifteen two-bit comparisons per call. The host compares the wire
// strings in the record with the last local write to each touched key.
// Low bits name superseded fields. Bit 15 means the feed is still behind
// on at least one field. OR chunks for confirmation, inspect each for review.
pub(super) const INCOMPLETE: i32 = 1 << 15;
export!(tupa_fields, Java_one_tupa_records_RustCore_fields,
    (orders: i32, count: i32) -> i32 {
        if !(1..=15).contains(&count) || orders >> (2 * count) != 0 {
            return -1;
        }
        let mut result = 0;
        for index in 0..count {
            match (orders >> (2 * index)) & 3 {
                0 => result |= INCOMPLETE, // older or absent
                1 => (),                   // this write
                2 => result |= 1 << index, // newer winner
                _ => return -1,
            }
        }
        result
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
    fn field_order_keeps_newer_winners_distinct_from_missing_evidence() {
        for slot in 0..15 {
            let equal = 0x1555_5555;
            let untouched = equal ^ (1 << (slot * 2));
            assert_eq!(tupa_fields(equal, 15), 0);
            assert_eq!(tupa_fields(untouched, 15), INCOMPLETE);
            assert_eq!(tupa_fields(untouched | (2 << (slot * 2)), 15), 1 << slot);
            assert_eq!(tupa_fields(untouched | (3 << (slot * 2)), 15), -1);
        }
        assert_eq!(tupa_fields(0b10_00_10, 3), INCOMPLETE | 5);
        assert_eq!(tupa_fields(0, 0), -1);
        assert_eq!(tupa_fields(0, 16), -1);
        assert_eq!(tupa_fields(4, 1), -1);
    }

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
