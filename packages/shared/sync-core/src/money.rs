//! Participation, exact allocation and amount input.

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
}
