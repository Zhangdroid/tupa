//! Civil dates, recurrences and inclusive ranges.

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

#[cfg(test)]
mod tests {
    use super::*;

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
    fn inclusive_civil_days() {
        assert_eq!(tupa_span(20240228, 20240301, 20240229), (2 << 32) + 3);
        assert_eq!(tupa_span(20260307, 20260309, 20260309), (3 << 32) + 3);
        assert_eq!(tupa_span(20270101, 0, 20261230), -2);
        assert_eq!(tupa_span(20270101, 0, 20270101), (1 << 32) + 1);
        assert_eq!(tupa_span(20270101, 0, 20270102), 1);
        assert_eq!(tupa_span(20260229, 0, 20260228), 0);
        assert_eq!(tupa_span(20270102, 20270101, 20270101), 0);
        assert_eq!(tupa_span(0, 0, 20270101), 0);
    }
}
