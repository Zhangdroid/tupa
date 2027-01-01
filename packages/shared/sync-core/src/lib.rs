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

// Only a live login can accept an answer. Zero means waiting or offline, a negative
// status an invalid response. A denial also invalidates the previously saved answer.
// 0 discard, 1 read cached, 2 accept fresh, 3 forget.
export!(tupa_answer, Java_one_tupa_records_RustCore_answer,
    (current: i32, status: i32) -> i32 {
        if current != 1 { return 0; }
        match status {
            0 | 500..=599 => 1,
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

// Leave room under the server's 1 MiB request limit for framing.
export!(tupa_fits, Java_one_tupa_records_RustCore_fits,
    (count: i32, bytes: i32) -> i32 {
        i32::from((1..=10).contains(&count) && (1..=1_000_000).contains(&bytes))
    }
);

// The adapter looks up wire strings and passes their order relative to the
// edit's clock (-1, 0, 1). A missing winner sorts before any valid clock.
// 2 means this edit did not touch that class of fields. Only a live outbox
// operation may contribute its slot. Poison duplicate or malformed slots.
export!(tupa_confirm, Java_one_tupa_records_RustCore_confirm,
    (mask: i32, slot: i32, queued: i32, record: i32, fields: i32, deletion: i32) -> i32 {
        if !(0..10).contains(&slot) || mask < 0 || mask & (1 << slot) != 0
            || queued != 1 || !(0..=1).contains(&record)
            || !(0..=2).contains(&fields) || !(0..=2).contains(&deletion) {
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

// A failed or unfinished pass must leave the previous SQLite row intact.
export!(tupa_success, Java_one_tupa_records_RustCore_success,
    (synced: i32, pending: i32, now: i64) -> i64 {
        if synced == 1 && pending == 0 && now > 0 { now } else { 0 }
    }
);

// Gregorian calendar arithmetic on civil dates, independent of locale, time zone and DST.
// Use day 31 for month end. Keep the original day as anchor for every recurrence.
// The result is YYYYMMDD. Zero means malformed input or outside four-digit years.
export!(tupa_date, Java_one_tupa_records_RustCore_date,
    (year: i32, month: i32, day: i32, months: i32) -> i32 {
        if !(0..=9999).contains(&year) || !(1..=12).contains(&month)
            || !(1..=31).contains(&day) || !(-119999..=119999).contains(&months) {
            return 0;
        }
        let index = year * 12 + month - 1 + months;
        if !(0..120000).contains(&index) {
            return 0;
        }
        let year = index / 12;
        let month = index % 12 + 1;
        let last = match month {
            2 if year % 400 == 0 || (year % 4 == 0 && year % 100 != 0) => 29,
            2 => 28,
            4 | 6 | 9 | 11 => 30,
            _ => 31,
        };
        year * 10000 + month * 100 + day.min(last)
    }
);

// Use March as the first month so the extra day always ends the year.
// The epoch is arbitrary. Only differences between civil days are used.
fn ordinal(date: i32) -> Option<i32> {
    let (year, month, day) = (date / 10000, date / 100 % 100, date % 100);
    if date <= 0 || tupa_date(year, month, day, 0) != date {
        return None;
    }
    let year = year + 400 - i32::from(month <= 2);
    let month = if month <= 2 { month + 9 } else { month - 3 };
    Some(365 * year + year / 4 - year / 100 + year / 400 + (153 * month + 2) / 5 + day)
}

// A date range includes the last day. Zero denotes no usable range, one
// denotes past, negative values count down, and positive pairs are day/of.
export!(tupa_span, Java_one_tupa_records_RustCore_span,
    (start: i32, end: i32, today: i32) -> i64 {
        let Some(first) = ordinal(start) else { return 0 };
        let Some(last) = ordinal(if end == 0 { start } else { end }) else { return 0 };
        let Some(now) = ordinal(today) else { return 0 };
        if last < first {
            0
        } else if now < first {
            i64::from(now - first)
        } else if now > last {
            1
        } else {
            (i64::from(now - first + 1) << 32) | i64::from(last - first + 1)
        }
    }
);

// The host compares its native instants with now. Two means no end.
// Stay check-in stops being the next event as soon as check-in passes.
export!(tupa_next, Java_one_tupa_records_RustCore_next,
    (anytime: i32, stay: i32, start: i32, end: i32) -> i32 {
        let until = if stay == 1 || end == 2 { start } else { end };
        i32::from(anytime == 0 && (0..=1).contains(&until))
    }
);

// Whole minutes available before the next stop. A partial minute of overlap
// still clashes. The airport buffer alone never makes a clash, nor does a stay.
// Pack the signed minutes above the low clash bit.
export!(tupa_gap, Java_one_tupa_records_RustCore_gap,
    (seconds: i32, flight: i32, stay: i32) -> i32 {
        let free = seconds.div_euclid(60) - if flight == 1 { 120 } else { 0 };
        (free << 1) | i32::from(seconds < 0 && stay == 0)
    }
);

// Negative means there is no reliable destination after a flight or train.
// Add the allowance on the timeline before consulting the local time zone.
export!(tupa_allowance, Java_one_tupa_records_RustCore_allowance,
    (transit: i32, stay: i32, has_end: i32) -> i32 {
        if transit == 1 { -1 } else if stay == 1 || has_end == 1 { 0 } else { 120 }
    }
);

// Local wall minutes. Do not suggest an evening before a plan ends. Round on
// the local clock, including in a time zone offset by a quarter hour.
export!(tupa_evening, Java_one_tupa_records_RustCore_evening,
    (end: i32, now: i32) -> i32 {
        if !(0..=1110).contains(&end) || !(0..1200).contains(&now) {
            return -1;
        }
        let first = end.max(now).max(1080);
        (first + 29) / 30 * 30
    }
);

// 1.3 times straight-line distance at 4.8 km/h, in five-minute steps.
// Centimeters keep the same cutoffs on all three clients without floats.
export!(tupa_walk, Java_one_tupa_records_RustCore_walk,
    (centimeters: i32) -> i32 {
        if !(0..=300_000).contains(&centimeters) { return -1; }
        let scaled = centimeters * 13;
        if scaled < 2 * 80_000 { 0 }
        else if scaled > 45 * 80_000 { -1 }
        else { (scaled + 399_999) / 400_000 * 5 }
    }
);

export!(tupa_greeting, Java_one_tupa_records_RustCore_greeting,
    (hour: i32) -> i32 {
        match hour {
            5..=11 => 1,
            12..=16 => 2,
            17..=21 => 3,
            _ => 0,
        }
    }
);

// Pick one optional detail. Messages, temperatures and clocks stay local.
export!(tupa_preview, Java_one_tupa_records_RustCore_preview,
    (days: i32, flight: i32, weather: i32, offset: i32, stay: i32) -> i32 {
        if flight == 1 && (1..=2).contains(&days) { 1 }
        else if weather == 1 { 2 }
        else if offset != 0 { 3 }
        else if stay == 1 { 4 }
        else { 0 }
    }
);

// The freestanding 32-bit Android build has no 64-bit division runtime.
// Divide by a positive participant count using shifts and subtractions.
#[cfg(any(test, all(target_os = "android", target_pointer_width = "32")))]
fn divide_minor(amount: u64, count: u64) -> (u64, u64) {
    let (mut quotient, mut remainder) = (0, 0);
    for bit in (0..64).rev() {
        remainder = (remainder << 1) | ((amount >> bit) & 1);
        if remainder >= count {
            remainder -= count;
            quotient |= 1 << bit;
        }
    }
    (quotient, remainder)
}

// An explicit account link wins in either role. Only the owner may
// infer the legacy first participant, and never one claimed by someone else.
export!(tupa_participant, Java_one_tupa_records_RustCore_participant,
    (linked: i32, joined: i32, first_claimed: i32) -> i32 {
        if linked >= 0 {
            linked
        } else if joined == 0 && first_claimed == 0 {
            0
        } else {
            -1
        }
    }
);

// The adapters supply the sum of explicit shares and the rank in sorted
// participant IDs. A negative rank asks how much the editor still has to assign.
export!(tupa_share, Java_one_tupa_records_RustCore_share,
    (total: i64, fixed: i64, count: i32, rank: i32) -> i64 {
        let available = total.saturating_sub(fixed);
        if rank < 0 {
            return if count > 0 { available.min(0) } else { available };
        }
        if rank >= count || available <= 0 {
            return 0;
        }
        let n = count as u64;
        let amount = available as u64;
        #[cfg(all(target_os = "android", target_pointer_width = "32"))]
        let (each, extra) = divide_minor(amount, n);
        #[cfg(not(all(target_os = "android", target_pointer_width = "32")))]
        let (each, extra) = (amount / n, amount % n);
        (each + u64::from((rank as u64) < extra)) as i64
    }
);

// One weighted share of an imported expense. Keep both the quotient and
// the remainder exact, even when total * weight would overflow 64 bits.
// Each step doubles a partial allocation and adds at most one weight.
// Reducing after each addition bounds the intermediate by 2 * sum - 1.
export!(tupa_portion, Java_one_tupa_records_RustCore_portion,
    (total: i64, weight: i64, sum: i64, remainder: i32) -> i64 {
        if total < 0 || weight < 0 || sum <= 0 || weight > sum {
            return -1;
        }
        let (weight, sum) = (weight as u64, sum as u64);
        let (mut units, mut rest) = (0_i64, 0_u64);
        for bit in (0..63).rev() {
            units *= 2;
            rest *= 2;
            if rest >= sum {
                rest -= sum;
                units += 1;
            }
            if (total >> bit) & 1 == 1 {
                rest += weight;
                if rest >= sum {
                    rest -= sum;
                    units += 1;
                }
            }
        }
        if remainder == 1 { rest as i64 } else { units }
    }
);

export!(tupa_uneven, Java_one_tupa_records_RustCore_uneven,
    (least: i64, most: i64) -> i32 {
        i32::from(most.saturating_sub(least) > 1)
    }
);

// Feed up to eight UTF-16 units at once. A negative scale continues a long
// input. The state holds a 53-bit integer, group length and separator history.
// No platform number parsing or floating point rounding is involved.
export!(tupa_amount, Java_one_tupa_records_RustCore_amount,
    (state: i64, low: i64, high: i64, count: i32, scale: i32, share: i32) -> i64 {
        const MAX: i64 = (1 << 53) - 1;
        if !(1..=8).contains(&count) || !(-1..=4).contains(&scale) || state < 0 {
            return -1;
        }
        let mut value = state & MAX;
        let mut width = (state >> 53) & 7;
        // 0 no separator, 1 grouped or decimal, 2 only decimal is legal.
        let mut mark = state >> 56;
        for index in 0..count {
            let word = if index < 4 { low } else { high };
            let unit = ((word >> (16 * (index & 3))) & 0xffff) as u16;
            match unit {
                0x30..=0x39 => {
                    value = value * 10 + i64::from(unit - 0x30);
                    if value > MAX { return -1; }
                    width = (width + 1).min(5);
                }
                0x2c | 0x2e => {
                    if width == 0 || mark == 2 || (mark == 1 && width != 3) { return -1; }
                    mark = if width > 3 { 2 } else { 1 };
                    width = 0;
                }
                // Spaces, straight and curly apostrophes between digits.
                9..=13 | 32 | 39 | 0x85 | 0xa0 | 0x1680 | 0x2000..=0x200a |
                0x2019 | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff => {}
                _ => return -1,
            }
        }
        if scale == -1 { return value | (width << 53) | (mark << 56); }
        if mark == 0 && width == 0 { return -1; }
        if value == 0 { return if share == 1 { 0 } else { -1 }; }
        // A final group of three digits means thousands except at scale 3.
        let grouped = width == 3 && scale != 3;
        if grouped && mark == 2 { return -1; }
        let fraction = if mark == 0 || grouped { 0 } else { width as i32 };
        if fraction > scale { return -1; }
        for _ in fraction..scale {
            value *= 10;
            if value > MAX { return -1; }
        }
        value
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
    fn cached_answers_belong_to_a_live_login() {
        for (status, decision) in [
            (-1, 0), (0, 1), (200, 2), (400, 0), (401, 3), (403, 3), (404, 0),
            (429, 0), (500, 1), (503, 1), (600, 0),
        ] {
            assert_eq!(tupa_answer(1, status), decision);
            assert_eq!(tupa_answer(0, status), 0);
        }
    }

    #[test]
    fn local_itinerary_gaps() {
        assert_eq!(tupa_gap(-1, 0, 0), -1);
        assert_eq!(tupa_gap(-1, 0, 1), -2);
        assert_eq!(tupa_gap(59, 0, 0), 0);
        assert_eq!(tupa_gap(60, 1, 0), -119 << 1);
        assert_eq!(tupa_gap(7200, 1, 0), 0);
        assert_eq!(tupa_allowance(1, 0, 1), -1);
        assert_eq!(tupa_allowance(0, 1, 0), 0);
        assert_eq!(tupa_allowance(0, 0, 0), 120);
        assert_eq!(tupa_evening(1081, 0), 1110);
        assert_eq!(tupa_evening(1110, 1111), 1140);
        assert_eq!(tupa_evening(1111, 0), -1);
        assert_eq!(tupa_evening(0, 1200), -1);
        assert_eq!(tupa_evening(0, 1199), 1200);
        assert_eq!(tupa_walk(0), 0);
        assert_eq!(tupa_walk(12_307), 0);
        assert_eq!(tupa_walk(12_308), 5);
        assert_eq!(tupa_walk(100_000), 20);
        assert_eq!(tupa_walk(276_923), 45);
        assert_eq!(tupa_walk(276_924), -1);
    }

    #[test]
    fn only_an_unclaimed_first_participant_can_default_to_the_owner() {
        assert_eq!(tupa_participant(-1, 0, 0), 0);
        assert_eq!(tupa_participant(-1, 0, 1), -1);
        assert_eq!(tupa_participant(-1, 1, 0), -1);
        assert_eq!(tupa_participant(0, 1, 1), 0);
        assert_eq!(tupa_participant(2, 0, 1), 2);
    }

    #[test]
    fn shares_conserve_minor_units() {
        for total in [0, 1, 99, 1000, 9_007_199_254_740_991, i64::MAX] {
            for fixed in [0, 5, 1000, 1300] {
                for count in [0, 1, 2, 3, 7, 199] {
                    if count > 0 {
                        let (amount, n) = (total as u64, count as u64);
                        assert_eq!(divide_minor(amount, n), (amount / n, amount % n));
                    }
                    let left = tupa_share(total, fixed, count, -1);
                    let shares: i64 = (0..count)
                        .map(|rank| {
                            let value = tupa_share(total, fixed, count, rank);
                            assert!(value >= 0);
                            value
                        })
                        .sum();
                    assert_eq!(fixed + shares + left, total);
                    assert_eq!(tupa_share(total, fixed, count, count), 0);
                }
            }
        }
        assert_eq!(tupa_share(1000, 201, 2, 0), 400);
        assert_eq!(tupa_share(1000, 201, 2, 1), 399);
        assert_eq!(tupa_uneven(399, 400), 0);
        assert_eq!(tupa_uneven(398, 400), 1);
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
        for status in [0, 429, 503] {
            assert_eq!(tupa_failure(status), 2);
        }
        for status in [-1, 403, 409] {
            assert_eq!(tupa_failure(status), 3);
        }
    }

    #[test]
    fn a_reused_cursor_cannot_retire_a_pending_edit() {
        assert_eq!(tupa_plan(64 | 16, 7, 7), Plan::Behind as i32);
        assert_eq!(tupa_plan(64, 7, 7), Plan::Behind as i32);
        assert_eq!(tupa_plan(64 | 1 | 4, 7, -1), Plan::Revoke as i32);
        assert_eq!(tupa_plan(64, 7, 9), Plan::Pull as i32);
        assert_eq!(tupa_checkpoint(7, 7, 1, 1, 0), -1);
        assert_eq!(tupa_checkpoint(7, 9, 1, 0, 0), -1);
        assert_eq!(tupa_checkpoint(7, 9, 1, 1, 0), 1);
        assert_eq!(tupa_checkpoint(7, 2, 1, 1, 0), -1);
        assert_eq!(tupa_checkpoint(7, 2, 1, 0, 0), -1);
        assert_eq!(tupa_checkpoint(7, 2, 1, 1, 1), 0);
        assert_eq!(tupa_checkpoint(7, 9, 0, 0, 0), 0);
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
    fn projections_never_override_read_only_access() {
        assert_eq!(tupa_writable(1, 1, 1, 1), 0);
        assert_eq!(tupa_writable(0, 0, 1, 1), 0);
        assert_eq!(tupa_writable(0, 1, 0, 0), 0);
        assert_eq!(tupa_writable(0, 1, 0, 1), 1);
        assert_eq!(tupa_writable(0, 1, 1, 0), 1);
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

    #[test]
    fn plans_use_inclusive_civil_days_and_local_clock_boundaries() {
        assert_eq!(tupa_span(20240228, 20240301, 20240229), (2 << 32) + 3);
        assert_eq!(tupa_span(20260307, 20260309, 20260309), (3 << 32) + 3);
        assert_eq!(tupa_span(20270101, 0, 20261230), -2);
        assert_eq!(tupa_span(20270101, 0, 20270101), (1 << 32) + 1);
        assert_eq!(tupa_span(20270101, 0, 20270102), 1);
        assert_eq!(tupa_span(20260229, 0, 20260228), 0);
        assert_eq!(tupa_span(20270102, 20270101, 20270101), 0);
        assert_eq!(tupa_span(0, 0, 20270101), 0);
        assert_eq!(tupa_next(1, 0, 1, 2), 0);
        assert_eq!(tupa_next(0, 1, -1, 1), 0);
        assert_eq!(tupa_next(0, 0, -1, 0), 1);
        assert_eq!(tupa_next(0, 0, -1, 2), 0);
        assert_eq!(tupa_next(0, 0, 0, 2), 1);
        assert_eq!(
            [4, 5, 12, 17, 22].map(|h| tupa_greeting(h)),
            [0, 1, 2, 3, 0]
        );
        assert_eq!(tupa_preview(2, 1, 1, 1, 1), 1);
        assert_eq!(tupa_preview(3, 1, 1, 1, 1), 2);
        assert_eq!(tupa_preview(1, 0, 0, -1, 1), 3);
        assert_eq!(tupa_preview(1, 0, 0, 0, 1), 4);
        assert_eq!(tupa_preview(3, 1, 0, 0, 0), 0);
    }

    #[test]
    fn dates_have_no_time_zone() {
        assert_eq!(tupa_date(2024, 1, 31, 1), 20240229);
        assert_eq!(tupa_date(2024, 1, 31, 2), 20240331);
        assert_eq!(tupa_date(1900, 2, 29, 0), 19000228);
        assert_eq!(tupa_date(2000, 2, 29, 0), 20000229);
        assert_eq!(tupa_date(2026, 1, 1, -1), 20251201);
        assert_eq!(tupa_date(2025, 13, 1, 0), 0);
        assert_eq!(tupa_date(9999, 12, 31, 1), 0);
    }

    #[test]
    fn imported_weights_keep_equal_remainders_and_do_not_overflow() {
        assert_eq!(tupa_portion(2, 3, 14, 1), tupa_portion(2, 10, 14, 1));
        assert_eq!(tupa_portion(2, 1, 0, 0), -1);
        for total in [0, 1, 2, 101, (1_i64 << 53) - 1, i64::MAX] {
            for sum in [1, 14, 1_000_000_000_007, i64::MAX] {
                for weight in [0, 1, sum / 2, sum - 1, sum] {
                    let exact = i128::from(total) * i128::from(weight);
                    assert_eq!(tupa_portion(total, weight, sum, 0), (exact / i128::from(sum)) as i64);
                    assert_eq!(tupa_portion(total, weight, sum, 1), (exact % i128::from(sum)) as i64);
                }
            }
        }
    }

    #[test]
    fn currency_groups_scale_and_safe_integer_limits_ignore_chunk_boundaries() {
        for (text, scale, expected) in [
            ("1,280.5", 2, 128050), ("12,50", 2, 1250), ("1.280", 2, 128000),
            ("12,800", 0, 12800), ("0.009", 3, 9), ("1'234’567,8", 2, 123456780),
            ("1\u{202f}234.56", 2, 123456), ("9.5", 0, -1), ("1.2.3", 2, -1),
            ("1234,567", 2, -1), ("1,234,567.89", 2, 123456789),
            ("9,007,199,254,740,991", 0, 9007199254740991),
            ("90071992547409.92", 2, -1), ("9007199254740991", 2, -1),
            ("0", 2, -1), ("٣", 2, -1), ("1\0", 2, -1), ("1.25x", 2, -1),
        ] {
            let units: Vec<_> = text.encode_utf16().collect();
            for size in 1..=8 {
                let mut state = 0;
                let mut chunks = units.chunks(size).peekable();
                while let Some(chunk) = chunks.next() {
                    let mut words = [0_i64; 2];
                    for (i, &unit) in chunk.iter().enumerate() {
                        words[i / 4] |= i64::from(unit) << (16 * (i % 4));
                    }
                    let places = if chunks.peek().is_none() { scale } else { -1 };
                    state = tupa_amount(state, words[0], words[1], chunk.len() as i32, places, 0);
                    if state < 0 { break; }
                }
                assert_eq!(state, expected, "{text} at {size}");
            }
        }
        assert_eq!(tupa_amount(0, 48, 0, 1, 2, 1), 0);
        assert_eq!(tupa_amount(0, 32, 0, 1, 2, 1), -1);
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

    #[test]
    fn atomic_release_and_checkpoint() {
        assert_eq!(tupa_fits(10, 1_000_000), 1);
        assert_eq!(tupa_fits(11, 1), 0);
        assert_eq!(tupa_fits(1, 1_000_001), 0);
        assert_eq!(tupa_settle(2, 1, 0), 0);
        let first = tupa_confirm(0, 0, 1, 0, 0, 2);
        let both = tupa_confirm(first, 1, 1, 1, 2, 0);
        assert_eq!(tupa_settle(2, both, 1), 1);
        assert_eq!(tupa_settle(2, both, 0), 2);
        for invalid in [
            tupa_confirm(first, 1, 1, 1, -1, 1),
            tupa_confirm(first, 1, 1, 1, 1, -1),
            tupa_confirm(first, 1, 1, -1, 1, 1),
            tupa_confirm(first, 1, 0, 1, 1, 1),
            tupa_confirm(first, 0, 1, 1, 1, 1),
            tupa_confirm(first, 10, 1, 1, 1, 1),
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
