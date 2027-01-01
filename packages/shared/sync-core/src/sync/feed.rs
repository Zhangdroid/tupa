//! Feed ordering, projection replay and history checkpoints.

// A continuation is the last (zone, record) pair, ordered as in SQLite.
// An incomplete role map stays incomplete through every subsequent page.
// -1 abort before publication, 0 cannot infer removal, 1 complete so far.
export!(tupa_directory, Java_one_tupa_records_RustCore_directory,
    (count: i32, limit: i32, more: i32, advances: i32, matches: i32, complete: i32, roles: i32) -> i32 {
        if limit < 1 || count < 0 || count > limit || !(0..=1).contains(&more)
            || (more == 1 && (count == 0 || advances != 1 || matches != 1)) {
            return -1;
        }
        i32::from(complete == 1 && roles == 1)
    }
);

// Sequence numbers can have gaps. A skipped record still advances the scan and clock.
// During a projection expansion only newly selected types may replace historical rows.
export!(tupa_entry, Java_one_tupa_records_RustCore_entry,
    (previous: i64, seq: i64, watermark: i64, clocks_valid: i32, selected: i32, added: i32) -> i32 {
        if seq <= previous || previous < 0 || clocks_valid != 1 {
            -1
        } else {
            i32::from(selected == 1 && (seq > watermark || added == 1))
        }
    }
);

// A projection replay cannot move the saved history identity backwards.
// Never silently downgrade a marked replica to a provider without marks.
export!(tupa_checkpoint, Java_one_tupa_records_RustCore_checkpoint,
    (watermark: i64, next: i64, saved: i32, received: i32, same: i32) -> i32 {
        if saved == 1 && (received != 1 || (next <= watermark && same != 1)) {
            -1
        } else if next < watermark {
            0 // Hold the checkpoint through a projection backfill.
        } else {
            i32::from(received == 1 && next > 0)
        }
    }
);

// A replay may start below the committed cursor. Never accept an early end as a new base.
export!(tupa_page, Java_one_tupa_records_RustCore_page,
    (last: i64, cursor: i64, watermark: i64, count: i32, limit: i32, more: i32) -> i32 {
        i32::from(last == cursor && count >= 0 && count <= limit &&
            if more == 1 { count > 0 } else { cursor >= watermark })
    }
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn directory_cursors_must_progress_and_missing_roles_stay_unknown() {
        assert_eq!(tupa_directory(30, 30, 1, 1, 1, 1, 1), 1);
        assert_eq!(tupa_directory(0, 30, 0, 0, 0, 1, 1), 1);
        let partial = tupa_directory(3, 30, 1, 1, 1, 1, 0);
        assert_eq!(partial, 0);
        assert_eq!(tupa_directory(1, 30, 0, 0, 0, partial, 1), 0);
        assert_eq!(tupa_directory(0, 30, 1, 1, 1, 1, 1), -1);
        assert_eq!(tupa_directory(31, 30, 0, 0, 0, 1, 1), -1);
        assert_eq!(tupa_directory(30, 30, 1, 0, 1, 1, 1), -1);
        assert_eq!(tupa_directory(30, 30, 1, 1, 0, 1, 1), -1);
    }

    #[test]
    fn filtered_feeds_preserve_the_watermark() {
        assert_eq!(tupa_entry(3, 3, 3, 1, 1, 1), -1);
        assert_eq!(tupa_entry(3, 9, 3, 0, 0, 0), -1);
        assert_eq!(tupa_entry(3, 9, 3, 1, 0, 0), 0);
        assert_eq!(tupa_entry(3, 9, 12, 1, 1, 0), 0);
        assert_eq!(tupa_entry(3, 9, 12, 1, 1, 1), 1);
        assert_eq!(tupa_entry(3, 9, 3, 1, 1, 0), 1);
        assert_eq!(tupa_page(9, 9, 12, 3, 30, 1), 1);
        assert_eq!(tupa_page(9, 9, 12, 3, 30, 0), 0);
        assert_eq!(tupa_page(9, 10, 9, 3, 30, 0), 0);
        assert_eq!(tupa_page(9, 9, 9, 0, 30, 1), 0);
        assert_eq!(tupa_page(9, 9, 9, 31, 30, 1), 0);
        assert_eq!(tupa_page(9, 9, 9, 0, 30, 0), 1);
    }

    #[test]
    fn replay_checks_the_committed_history() {
        assert_eq!(tupa_checkpoint(7, 7, 1, 1, 0), -1);
        assert_eq!(tupa_checkpoint(7, 9, 1, 0, 0), -1);
        assert_eq!(tupa_checkpoint(7, 9, 1, 1, 0), 1);
        assert_eq!(tupa_checkpoint(7, 2, 1, 1, 0), -1);
        assert_eq!(tupa_checkpoint(7, 2, 1, 0, 0), -1);
        assert_eq!(tupa_checkpoint(7, 2, 1, 1, 1), 0);
        assert_eq!(tupa_checkpoint(7, 9, 0, 0, 0), 0);
    }
}
