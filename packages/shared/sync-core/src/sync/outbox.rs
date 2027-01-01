//! Upload budgets, authoritative confirmation and source retention.

use super::conflict::INCOMPLETE;

// Leave room under the server's 1 MiB request limit for framing.
export!(tupa_fits, Java_one_tupa_records_RustCore_fits,
    (count: i32, bytes: i32) -> i32 {
        i32::from((1..=10).contains(&count) && (1..=1_000_000).contains(&bytes))
    }
);

// Match the receipt at each position to the sent record and zone. A batch
// may legitimately touch the same record more than once.
export!(tupa_receipts, Java_one_tupa_records_RustCore_receipts,
    (sent: i32, received: i32, ids: i32, zones: i32) -> i32 {
        if !(1..=10).contains(&sent) || received != sent { return 0; }
        let all = (1 << sent) - 1;
        i32::from(ids == all && zones == all)
    }
);

// The record and every touched field, including deletion, must have caught
// up. A newer winner can supersede the local value. Never trust a receipt
// alone or retire the same operation twice.
export!(tupa_confirm, Java_one_tupa_records_RustCore_confirm,
    (mask: i32, slot: i32, queued: i32, record: i32, fields: i32) -> i32 {
        if !(0..10).contains(&slot) || mask < 0 || mask & (1 << slot) != 0
            || queued != 1 || !(0..=1).contains(&record) || !(0..INCOMPLETE).contains(&fields) {
            return -1;
        }
        mask | (1 << slot)
    }
);

// A receipt alone is insufficient. Every changed field (including tombstones)
// must have a winner in the authoritative feed before committing the dequeue.
// Native stores share one file per hash. SQLite tracks a source per operation.
export!(tupa_settle, Java_one_tupa_records_RustCore_settle,
    (sent: i32, confirmed: i32, referenced: i32) -> i32 {
        if !(1..=10).contains(&sent) || confirmed != (1 << sent) - 1 {
            0 // Roll back. Keep the edits and sources.
        } else if referenced != 0 {
            1 // Commit edits but keep a source needed by another pending edit.
        } else {
            2 // Commit edits and release the source in the same transaction.
        }
    }
);

// A failed or unfinished pass must leave the previous SQLite row intact.
export!(tupa_success, Java_one_tupa_records_RustCore_success,
    (synced: i32, pending: i32, now: i64) -> i64 {
        if synced == 1 && pending == 0 && now > 0 { now } else { 0 }
    }
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_complete_ordered_receipts_can_start_settlement() {
        for n in 1..=10 {
            let all = (1 << n) - 1;
            assert_eq!(tupa_receipts(n, n, all, all), 1);
            assert_eq!(tupa_receipts(n, n - 1, all, all), 0);
            assert_eq!(tupa_receipts(n, n + 1, all, all), 0);
            for slot in 0..n {
                let mismatch = all ^ (1 << slot);
                assert_eq!(tupa_receipts(n, n, mismatch, all), 0);
                assert_eq!(tupa_receipts(n, n, all, mismatch), 0);
            }
        }
        assert_eq!(tupa_receipts(0, 0, 0, 0), 0);
        assert_eq!(tupa_receipts(11, 11, 2047, 2047), 0);
    }

    #[test]
    fn atomic_release_and_checkpoint() {
        assert_eq!(tupa_fits(10, 1_000_000), 1);
        assert_eq!(tupa_fits(11, 1), 0);
        assert_eq!(tupa_fits(1, 1_000_001), 0);
        assert_eq!(tupa_settle(2, 1, 0), 0);
        let first = tupa_confirm(0, 0, 1, 0, 0);
        let both = tupa_confirm(first, 1, 1, 1, 2);
        assert_eq!(tupa_settle(2, both, 1), 1);
        assert_eq!(tupa_settle(2, both, 0), 2);
        for invalid in [
            tupa_confirm(first, 1, 1, 1, -1),
            tupa_confirm(first, 1, 1, 1, INCOMPLETE | 3),
            tupa_confirm(first, 1, 1, -1, 1),
            tupa_confirm(first, 1, 0, 1, 1),
            tupa_confirm(first, 0, 1, 1, 1),
            tupa_confirm(first, 10, 1, 1, 1),
        ] {
            assert_eq!(tupa_settle(2, invalid, 0), 0);
        }
        assert_eq!(tupa_settle(10, 1023, 0), 2);
        assert_eq!(tupa_settle(11, 2047, 0), 0);
        assert_eq!(tupa_success(1, 0, 42), 42);
        assert_eq!(tupa_success(1, 1, 42), 0);
        assert_eq!(tupa_success(0, 0, 42), 0);
    }
}
