//! The visible offline record and the types that need history replay.

// Check the shape before persisting a batch. Hosts compare keys where they
// already live, so the patch and the list of removals never cross the ABI.
export!(tupa_patch, Java_one_tupa_records_RustCore_patch,
    (fields: i32, removals: i32, overlap: i32) -> i32 {
        i32::from((0..=256).contains(&fields) && (0..=128).contains(&removals) && overlap == 0)
    }
);

// Values and clocks stay in the host. A pending delete or restore is visible
// even when its clock lost to a confirmed field. Revision and author always
// travel together, including when a response was lost and clocks tie.
const DELETED: i32 = 1;
const STAMP_DELETION: i32 = 2;
const ADVANCE_REVISION: i32 = 4;
export!(tupa_overlay, Java_one_tupa_records_RustCore_overlay,
    (deleted: i32, intent: i32, order: i32) -> i32 {
        let state = match intent {
            0 => STAMP_DELETION,
            1 => STAMP_DELETION | DELETED,
            _ => deleted & DELETED,
        };
        if order == 1 { state | ADVANCE_REVISION } else { state }
    }
);

// Called once per selected type when the selection changes. An unfiltered
// store already has the historical records. A narrowed store may retain an
// unfinished scan, including a type reselected during an earlier backfill.
export!(tupa_backfill, Java_one_tupa_records_RustCore_backfill,
    (cursor: i64, prior: i32, unfinished: i32) -> i32 {
        i32::from(cursor > 0 && (prior == 0 || unfinished == 1))
    }
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invalid_patches_cannot_block_following_writes() {
        assert_eq!(tupa_patch(0, 0, 0), 1);
        assert_eq!(tupa_patch(256, 128, 0), 1);
        for (fields, removals, overlap) in [(257, 0, 0), (0, 129, 0), (1, 1, 1), (-1, 0, 0)] {
            assert_eq!(tupa_patch(fields, removals, overlap), 0);
        }
    }

    #[test]
    fn deletion_intent_is_independent_of_revision_ownership() {
        for deleted in [0, 1] {
            for order in -1..=1 {
                let revision = if order > 0 { ADVANCE_REVISION } else { 0 };
                assert_eq!(tupa_overlay(deleted, -1, order), revision | deleted);
                assert_eq!(tupa_overlay(deleted, 0, order), revision | STAMP_DELETION);
                assert_eq!(
                    tupa_overlay(deleted, 1, order),
                    revision | STAMP_DELETION | DELETED
                );
            }
        }
    }

    #[test]
    fn only_missing_or_unfinished_types_need_history() {
        for cursor in [0, 1, i64::MAX] {
            let scan = i32::from(cursor > 0);
            assert_eq!(tupa_backfill(cursor, -1, 0), 0);
            assert_eq!(tupa_backfill(cursor, 0, 0), scan);
            assert_eq!(tupa_backfill(cursor, 1, 0), 0);
            assert_eq!(tupa_backfill(cursor, 1, 1), scan);
        }
    }
}
