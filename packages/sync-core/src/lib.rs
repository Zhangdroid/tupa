//! Offline client policy. No I/O, heap, global state, provider or host pointers.
#![cfg_attr(not(test), no_std)]

#[cfg(all(not(test), target_arch = "wasm32"))]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// Each export has identical integer arguments on the C, WASM and JVM boundaries.
// JNI passes two opaque pointers before the arguments. Neither escapes this call.
macro_rules! export {
    ($name:ident, $jni:ident, ($($arg:ident: $ty:ty),*) -> $ret:ty $body:block) => {
        #[no_mangle]
        pub extern "C" fn $name($($arg: $ty),*) -> $ret $body

        #[cfg(not(target_arch = "wasm32"))]
        #[no_mangle]
        pub extern "system" fn $jni(_: *mut u8, _: *mut u8, $($arg: $ty),*) -> $ret {
            $name($($arg),*)
        }
    };
}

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
        let plan = if shared && !listed && complete && remote < 0 {
            Plan::Revoke
        } else if remote >= 0 && remote < cursor {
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
        i32::from(held == 0 || member == 1)
    }
);

// Adapters report network errors as zero and a missing/corrupt source as -1.
export!(tupa_failure, Java_one_tupa_records_RustCore_failure,
    (status: i32) -> i32 {
        match status {
            401 => 1, // signed out
            0 | 429 | 500.. => 2, // retry later
            _ => 3, // needs attention
        }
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

// Leave room under the server's 1 MiB request limit for framing.
export!(tupa_fits, Java_one_tupa_records_RustCore_fits,
    (count: i32, bytes: i32) -> i32 {
        i32::from((1..=10).contains(&count) && (1..=1_000_000).contains(&bytes))
    }
);

// A receipt alone is insufficient. Every changed field (including tombstones)
// must have a winner in the authoritative feed before committing the dequeue.
// Native stores share one file per hash. SQLite tracks a source per operation.
export!(tupa_settle, Java_one_tupa_records_RustCore_settle,
    (sent: i32, confirmed: i32, referenced: i32) -> i32 {
        if sent <= 0 || confirmed != sent {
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
        assert_eq!(tupa_admit(1, 0), 0);
        assert_eq!(tupa_admit(1, 1), 1);
        assert_eq!(tupa_admit(0, 0), 1);
        assert_eq!(tupa_failure(401), 1);
        for status in [0, 429, 503] {
            assert_eq!(tupa_failure(status), 2);
        }
        for status in [-1, 403, 409] {
            assert_eq!(tupa_failure(status), 3);
        }
    }

    #[test]
    fn atomic_release_and_checkpoint() {
        assert_eq!(tupa_fits(10, 1_000_000), 1);
        assert_eq!(tupa_fits(11, 1), 0);
        assert_eq!(tupa_fits(1, 1_000_001), 0);
        assert_eq!(tupa_settle(2, 1, 0), 0);
        assert_eq!(tupa_settle(2, 2, 1), 1);
        assert_eq!(tupa_settle(2, 2, 0), 2);
        assert_eq!(tupa_success(1, 0, 42), 42);
        assert_eq!(tupa_success(1, 1, 42), 0);
        assert_eq!(tupa_success(0, 0, 42), 0);
    }
}
