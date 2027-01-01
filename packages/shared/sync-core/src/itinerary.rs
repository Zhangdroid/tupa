//! Itinerary timing, walking estimates and departure details.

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

#[cfg(test)]
mod tests {
    use super::*;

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
    fn local_clock_boundaries() {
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
}
