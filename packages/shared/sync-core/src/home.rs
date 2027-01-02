//! Private answers, storage measurements and allowance controls.

// Only a live login can accept an answer. Zero means waiting or offline, a negative
// status an invalid response. A denial also invalidates the previously saved answer.
// 0 discard, 1 read cached, 2 accept fresh, 3 forget.
export!(tupa_answer, Java_one_tupa_records_RustCore_answer,
    (current: i32, status: i32) -> i32 {
        if current != 1 { return 0; }
        match status {
            // Rate limits retain their existing explicit refusal, even though sync
            // may try again later. Never substitute a cache for a permission denial.
            429 => 0,
            _ if crate::tupa_failure(status) == 2 => 1,
            200..=299 => 2,
            401 | 403 => 3,
            _ => 0,
        }
    }
);

// Optional byte counts cross all three boundaries as -1. A measured zero is meaningful.
export!(tupa_room, Java_one_tupa_records_RustCore_room,
    (quota: i64, used: i64, free: i64) -> i64 {
        let remaining = quota.saturating_sub(used).max(0);
        if free < 0 { remaining } else { remaining.min(free) }
    }
);

// Unknown, covered, own disk, AWS. Compare by subtraction to avoid adding two large byte counts.
export!(tupa_cost, Java_one_tupa_records_RustCore_cost,
    (aws: i32, free: i64, room: i64, files: i64, file_limit: i64, records: i64, record_limit: i64) -> i32 {
        if aws != 0 { return 3; }
        if file_limit < 0 { return if free >= 0 { 2 } else { 0 }; }
        (room >= 0 && files >= 0 && records >= 0 && records <= record_limit &&
            room <= file_limit - files) as i32
    }
);

// Smallest 1, 2 or 5 times a power of ten that spans the range in at most 200 steps.
export!(tupa_step, Java_one_tupa_records_RustCore_step, (most: i64) -> i64 {
    let mut base = 1_i64;
    loop {
        for multiple in [1, 2, 5] {
            let step = base * multiple;
            if step.saturating_mul(200) >= most { return step; }
        }
        base *= 10;
    }
});

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cached_answers_belong_to_a_live_login() {
        for (status, decision) in [
            (-1, 0), (0, 1), (200, 2), (400, 0), (401, 3), (403, 3), (404, 0),
            (408, 1), (429, 0), (500, 1), (503, 1), (600, 0),
        ] {
            assert_eq!(tupa_answer(1, status), decision);
            assert_eq!(tupa_answer(0, status), 0);
        }
    }

    #[test]
    fn storage_requires_both_measurements_and_handles_large_limits() {
        assert_eq!(tupa_room(9, 1, -1), 8);
        assert_eq!(tupa_room(9, 1, 5), 5);
        assert_eq!(tupa_room(0, 1, -1), 0);
        assert_eq!(tupa_cost(0, -1, 8, 1, 9, 0, 0), 1);
        assert_eq!(tupa_cost(0, -1, 8, 1, 9, -1, 0), 0);
        assert_eq!(tupa_cost(0, -1, 8, 1, 9, 0, -1), 0);
        assert_eq!(tupa_cost(0, -1, 1, i64::MAX, i64::MAX, 0, 0), 0);
        assert_eq!(tupa_cost(0, 0, 0, 1, -1, -1, -1), 2);
        assert_eq!(tupa_cost(1, 0, 0, 1, -1, -1, -1), 3);
        assert_eq!(tupa_step(0), 1);
        assert_eq!(tupa_step(400), 2);
        assert_eq!(tupa_step(401), 5);
        assert_eq!(tupa_step(i64::MAX), 50_000_000_000_000_000);
    }
}
