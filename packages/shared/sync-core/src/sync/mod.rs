//! Directory decisions, permissions, retry classification and hybrid clocks.

mod conflict;
mod feed;
mod outbox;

pub use conflict::*;
pub use feed::*;
pub use outbox::*;

#[repr(i32)]
enum Plan {
    Revoke = 0,
    Behind = 1,
    Idle = 2,
    Unverified = 3,
    ViewOnly = 4,
    Pull = 5,
    Reconcile = 6,
}

// A missing role map cannot renew access. A deleted header can disappear
// from a complete directory even though its zone still has a visible cursor.
export!(tupa_plan, Java_one_tupa_records_RustCore_plan,
    (flags: i32, cursor: i64, remote: i64) -> i32 {
        let shared = flags & 1 != 0;
        let listed = flags & 2 != 0;
        let complete = flags & 4 != 0;
        let viewer = flags & 8 != 0;
        let pending = flags & 16 != 0;
        let retry = flags & 32 != 0;
        let checkpoint_changed = flags & 64 != 0;
        let plan = if shared && !listed && complete && remote < 0 {
            Plan::Revoke
        } else if remote >= 0 && (remote < cursor || (remote == cursor && checkpoint_changed)) {
            Plan::Behind
        } else if !pending && !retry && remote == cursor {
            Plan::Idle
        } else if shared && !listed && pending {
            Plan::Unverified
        } else if viewer && pending {
            Plan::ViewOnly
        } else if viewer || !pending {
            Plan::Pull
        } else {
            Plan::Reconcile
        };
        plan as i32
    }
);

// An ID in a directory is not proof that a locked local replica can reopen.
// The provider must have returned a current membership for this zone.
export!(tupa_admit, Java_one_tupa_records_RustCore_admit,
    (held: i32, member: i32) -> i32 {
        // A restored active file beside a held queue is ambiguous. A fresh
        // membership can release a single queue but cannot choose between two.
        i32::from(held == 0 || (held == 1 && member == 1))
    }
);

// Network errors are zero, missing or corrupt sources -1 and invalid responses -2.
export!(tupa_failure, Java_one_tupa_records_RustCore_failure,
    (status: i32) -> i32 {
        match status {
            401 => 1, // signed out
            0 | 408 | 429 | 500..=599 => 2, // retry later
            _ => 3, // needs attention
        }
    }
);

// Presentation for the record list and its settings. An unsuccessful first
// read cannot confirm an empty library. Local content always takes precedence.
// States on the wire: synced, syncing, offline, blocked, signed out, samples.
// Bits: empty allowed, show notice, offer retry, allow manual sync, first wait.
export!(tupa_sync_display, Java_one_tupa_records_RustCore_syncDisplay,
    (state: i32, has_history: i32) -> i32 {
        const EMPTY: i32 = 1;
        const NOTICE: i32 = 2;
        const RETRY: i32 = 4;
        const MANUAL: i32 = 8;
        const WAIT: i32 = 16;
        let known = if has_history != 0 { EMPTY } else { 0 };
        match state {
            0 => EMPTY | MANUAL,
            1 if known == 0 => WAIT,
            1 => known,
            2 => known | NOTICE | RETRY | MANUAL,
            3 => known | NOTICE | MANUAL,
            4 => known | NOTICE,
            5 => EMPTY | NOTICE,
            _ => 0,
        }
    }
);

// Seconds until the next foreground record sync. Zero returns to normal polling.
// Never accelerate a server refusal. Only an interrupted connection with unsent
// work gets an early attempt. A manual sync does not wait for this timer.
export!(tupa_retry_delay, Java_one_tupa_records_RustCore_retryDelay,
    (status: i32, pending: i32, previous: i32) -> i32 {
        if tupa_failure(status) != 2 { return 0; }
        match previous {
            0 if pending > 0 && matches!(status, 0 | 408) => 10,
            ..=10 => 30,
            11..=30 => 60,
            _ => 120,
        }
    }
);

// App projections can only narrow the locally writable set. Server grants are independent.
export!(tupa_writable, Java_one_tupa_records_RustCore_writable,
    (viewer: i32, selected: i32, home: i32, explicit_write: i32) -> i32 {
        i32::from(viewer == 0 && selected == 1 && (home == 1 || explicit_write == 1))
    }
);

// 44 bits hold a 13-digit Unix millisecond stamp. The low 20 hold
// the six-digit logical counter. The wire format remains unchanged.
export!(tupa_tick, Java_one_tupa_records_RustCore_tick,
    (last: i64, counter: i32, now: i64) -> i64 {
        if now > last {
            now << 20
        } else if counter >= 999_999 {
            (last + 1) << 20
        } else {
            (last << 20) | i64::from(counter + 1)
        }
    }
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_read_cannot_claim_an_empty_library_after_failure() {
        for (state, first, cached) in [
            (0, 9, 9), (1, 16, 1), (2, 14, 15), (3, 10, 11), (4, 2, 3), (5, 3, 3),
        ] {
            assert_eq!(tupa_sync_display(state, 0), first);
            assert_eq!(tupa_sync_display(state, 1), cached);
        }
    }

    #[test]
    fn uploads_require_an_editor_and_current_authority() {
        for flags in 0..64 {
            for remote in [-1, 0, 1, 2] {
                if tupa_plan(flags, 1, remote) == Plan::Reconcile as i32 {
                    assert_ne!(flags & 16, 0);
                    assert_eq!(flags & 8, 0);
                    assert_ne!(flags & 3, 1);
                    assert_ne!(remote, 0);
                }
            }
        }
    }

    #[test]
    fn clock_survives_rollback_and_counter_overflow() {
        assert_eq!(tupa_tick(2, 7, 1), (2 << 20) + 8);
        assert_eq!(tupa_tick(2, 7, 3), 3 << 20);
        assert_eq!(
            tupa_tick(9_999_999_999_998, 999_999, 0) as u64 >> 20,
            9_999_999_999_999
        );
    }

    #[test]
    fn opening_and_retrying() {
        assert_eq!(tupa_admit(2, 1), 0);
        assert_eq!(tupa_admit(2, 0), 0);
        assert_eq!(tupa_admit(1, 0), 0);
        assert_eq!(tupa_admit(1, 1), 1);
        assert_eq!(tupa_admit(0, 0), 1);
        assert_eq!(tupa_failure(401), 1);
        for status in [0, 408, 429, 500, 503, 599] {
            assert_eq!(tupa_failure(status), 2);
        }
        for status in [-2, -1, 403, 409, 600] {
            assert_eq!(tupa_failure(status), 3);
        }
    }

    #[test]
    fn foreground_retry_slows_down_and_resets() {
        let mut delay = 0;
        for expected in [10, 30, 60, 120, 120] {
            delay = tupa_retry_delay(408, 1, delay);
            assert_eq!(delay, expected);
        }
        for status in [-2, -1, 200, 401, 403, 409, 413] {
            assert_eq!(tupa_retry_delay(status, 1, delay), 0);
        }
        assert_eq!(tupa_retry_delay(0, 0, 0), 30);
        assert_eq!(tupa_retry_delay(0, 1, 0), 10);
        for status in [429, 503] {
            assert_eq!(tupa_retry_delay(status, 1, 0), 30);
        }
    }

    #[test]
    fn a_reused_cursor_cannot_retire_a_pending_edit() {
        assert_eq!(tupa_plan(64 | 16, 7, 7), Plan::Behind as i32);
        assert_eq!(tupa_plan(64, 7, 7), Plan::Behind as i32);
        assert_eq!(tupa_plan(64 | 1 | 4, 7, -1), Plan::Revoke as i32);
        assert_eq!(tupa_plan(64, 7, 9), Plan::Pull as i32);
    }

    #[test]
    fn projections_never_override_read_only_access() {
        assert_eq!(tupa_writable(1, 1, 1, 1), 0);
        assert_eq!(tupa_writable(0, 0, 1, 1), 0);
        assert_eq!(tupa_writable(0, 1, 0, 0), 0);
        assert_eq!(tupa_writable(0, 1, 0, 1), 1);
        assert_eq!(tupa_writable(0, 1, 1, 0), 1);
    }
}
