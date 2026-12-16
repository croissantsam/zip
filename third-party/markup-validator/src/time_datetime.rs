//! The `time-datetime` microsyntax of the `datetime` attribute of `time`.
//!
//! The accepted forms are those of the reference datatype: month, date,
//! yearless date, time, local date and time, time zone offset, global date and
//! time, week, year and duration. The checks after the shape follow
//! `AbstractDatetime` of the reference checker.

use crate::datetime::is_leap_year;

/// One rejected `time-datetime` value.
pub(crate) struct Failure {
    /// Message after `Bad time-datetime: `.
    pub(crate) message: String,
    /// True when the reference checker reports a warning.
    pub(crate) warning: bool,
}

/// Checks one `time` element `datetime` value.
pub(crate) fn check_time_datetime(value: &str) -> Option<Failure> {
    let trimmed = value.trim_matches(is_whitespace);
    check_shape(trimmed).err()
}

/// Returns true for an HTML whitespace character.
fn is_whitespace(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\x0C' | '\n' | '\r')
}

/// A plain non-warning failure.
fn fail(message: &str) -> Failure {
    Failure {
        message: message.to_owned(),
        warning: false,
    }
}

/// A failure with its warning flag.
fn warn(message: &str, warning: bool) -> Failure {
    Failure {
        message: message.to_owned(),
        warning,
    }
}

/// Checks the shape and the field ranges of one value.
fn check_shape(value: &str) -> Result<(), Failure> {
    if value.is_empty() {
        return Err(format_failure());
    }
    if let Some(rest) = value.strip_prefix('P') {
        if is_p_duration(rest) {
            return check_duration_fractions(rest);
        }
        return Err(format_failure());
    }
    if is_text_duration(value) {
        return check_text_duration(value);
    }
    if value == "Z" || is_timezone(value) {
        return check_timezone(value);
    }
    let bytes = value.as_bytes();
    if digits_len(bytes, 0) >= 4 {
        return check_year_prefix(value);
    }
    if bytes.len() >= 2 && bytes[0].is_ascii_digit() && bytes[1].is_ascii_digit() {
        if bytes.get(2) == Some(&b':') {
            return check_time_value(value);
        }
        if bytes.get(2) == Some(&b'-') && bytes.len() == 5 && is_digits(&bytes[3..]) {
            return check_yearless(&bytes[..2], &bytes[3..]);
        }
    }
    Err(format_failure())
}

/// The format error of the datatype.
fn format_failure() -> Failure {
    fail("The literal did not satisfy the time-datetime format.")
}

/// Returns true when all bytes are ASCII digits.
fn is_digits(bytes: &[u8]) -> bool {
    !bytes.is_empty() && bytes.iter().all(u8::is_ascii_digit)
}

/// Returns the count of ASCII digits that start at `index`.
fn digits_len(bytes: &[u8], index: usize) -> usize {
    bytes[index..]
        .iter()
        .take_while(|b| b.is_ascii_digit())
        .count()
}

/// Parses an ASCII digit slice into a number.
fn number(bytes: &[u8]) -> u32 {
    bytes
        .iter()
        .fold(0u32, |acc, b| acc * 10 + u32::from(b - b'0'))
}

/// Checks a value that starts with a year of at least four digits.
fn check_year_prefix(value: &str) -> Result<(), Failure> {
    let bytes = value.as_bytes();
    let year_len = digits_len(bytes, 0);
    let year = number(&bytes[..year_len]);
    let rest = &value[year_len..];
    if rest.is_empty() {
        return check_year(year);
    }
    let Some(rest) = rest.strip_prefix('-') else {
        return Err(format_failure());
    };
    if let Some(week) = rest.strip_prefix('W') {
        if week.len() != 2 || !is_digits(week.as_bytes()) {
            return Err(format_failure());
        }
        return check_week(year, number(week.as_bytes()));
    }
    let rb = rest.as_bytes();
    if rb.len() < 2 || !is_digits(&rb[..2]) {
        return Err(format_failure());
    }
    let month = number(&rb[..2]);
    if rb.len() == 2 {
        return check_month(year, month);
    }
    if rb.get(2) != Some(&b'-') {
        return Err(format_failure());
    }
    if rb.len() < 5 || !is_digits(&rb[3..5]) {
        return Err(format_failure());
    }
    let day = number(&rb[3..5]);
    let tail = &rest[5..];
    if tail.is_empty() {
        return check_date(year, month, day);
    }
    let sep = tail.as_bytes()[0];
    if sep != b'T' && sep != b' ' {
        return Err(format_failure());
    }
    check_clock_tail(year, month, day, &tail[1..])
}

/// Checks the clock and the optional time zone after a date.
fn check_clock_tail(year: u32, month: u32, day: u32, tail: &str) -> Result<(), Failure> {
    check_date(year, month, day)?;
    let body = tail.strip_suffix('Z').unwrap_or(tail);
    let (clock, zone) = if body == tail {
        split_timezone_tail(body)
    } else {
        (body, None)
    };
    check_clock(clock)?;
    if let Some(zone) = zone {
        check_timezone(zone)?;
    }
    Ok(())
}

/// Splits a trailing numeric time zone from a clock.
fn split_timezone_tail(text: &str) -> (&str, Option<&str>) {
    if let Some(index) = text.rfind(['+', '-']) {
        let candidate = &text[index..];
        if is_timezone(candidate) {
            return (&text[..index], Some(candidate));
        }
    }
    (text, None)
}

/// Checks a time value without a date.
fn check_time_value(value: &str) -> Result<(), Failure> {
    check_clock(value)
}

/// Checks `HH:MM`, `HH:MM:SS` and an optional fraction.
fn check_clock(clock: &str) -> Result<(), Failure> {
    let bytes = clock.as_bytes();
    if bytes.len() < 5 || bytes[2] != b':' {
        return Err(format_failure());
    }
    if !is_digits(&bytes[..2]) || !is_digits(&bytes[3..5]) {
        return Err(format_failure());
    }
    let hour = number(&bytes[..2]);
    let minute = number(&bytes[3..5]);
    if bytes.len() == 5 {
        return check_hour_minute(hour, minute);
    }
    if bytes[5] != b':' || bytes.len() < 8 || !is_digits(&bytes[6..8]) {
        return Err(format_failure());
    }
    let second = number(&bytes[6..8]);
    let rest = &clock[8..];
    let fraction = if rest.is_empty() {
        None
    } else {
        let Some(fraction) = rest.strip_prefix('.') else {
            return Err(format_failure());
        };
        if !is_digits(fraction.as_bytes()) {
            return Err(format_failure());
        }
        Some(fraction)
    };
    check_hour_minute(hour, minute)?;
    if second > 59 {
        return Err(fail("Second cannot be greater than 59."));
    }
    if let Some(fraction) = fraction {
        if fraction.len() > 3 {
            return Err(fail(
                "A fraction of a second must be one, two, or three digits.",
            ));
        }
    }
    Ok(())
}

/// Checks an hour and a minute pair.
fn check_hour_minute(hour: u32, minute: u32) -> Result<(), Failure> {
    if hour > 23 {
        return Err(fail("Hour cannot be greater than 23."));
    }
    if minute > 59 {
        return Err(fail("Minute cannot be greater than 59."));
    }
    Ok(())
}

/// Checks a `YYYY-MM` value.
fn check_month(year: u32, month: u32) -> Result<(), Failure> {
    if month < 1 {
        return Err(fail("Month cannot be less than 1."));
    }
    if month > 12 {
        return Err(fail("Month cannot be greater than 12."));
    }
    check_year(year)
}

/// Checks a `YYYY-MM-DD` value.
fn check_date(year: u32, month: u32, day: u32) -> Result<(), Failure> {
    if month < 1 {
        return Err(fail("Month cannot be less than 1."));
    }
    if month > 12 {
        return Err(fail("Month cannot be greater than 12."));
    }
    if day < 1 {
        return Err(fail("Day cannot be less than 1."));
    }
    const DAYS: [u32; 12] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if day > DAYS[(month - 1) as usize] && !(day == 29 && month == 2 && is_leap_year(year)) {
        return Err(fail("Day out of range."));
    }
    check_year(year)
}

/// Checks a `MM-DD` value.
fn check_yearless(month: &[u8], day: &[u8]) -> Result<(), Failure> {
    let month = number(month);
    let day = number(day);
    if month < 1 {
        return Err(fail("Month cannot be less than 1."));
    }
    if month > 12 {
        return Err(fail("Month cannot be greater than 12."));
    }
    if day < 1 {
        return Err(fail("Day cannot be less than 1."));
    }
    Ok(())
}

/// Checks a `YYYY-Www` value.
fn check_week(year: u32, week: u32) -> Result<(), Failure> {
    if week < 1 {
        return Err(fail("Week cannot be less than 1."));
    }
    if week > 53 {
        return Err(fail("Week cannot be greater than 53."));
    }
    check_year(year)
}

/// Checks a year with the warning rules of the suite runner.
fn check_year(year: u32) -> Result<(), Failure> {
    if year < 1 {
        return Err(fail("Year cannot be less than 1."));
    }
    if !(1000..3000).contains(&year) {
        return Err(warn("Year may be mistyped.", true));
    }
    Ok(())
}

/// Returns true for a numeric time zone designator.
fn is_timezone(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.len() != 5 && bytes.len() != 6 {
        return false;
    }
    if !matches!(bytes[0], b'+' | b'-') || !is_digits(&bytes[1..3]) {
        return false;
    }
    if bytes.len() == 5 {
        is_digits(&bytes[3..5])
    } else {
        bytes[3] == b':' && is_digits(&bytes[4..6])
    }
}

/// Checks a numeric time zone designator.
fn check_timezone(text: &str) -> Result<(), Failure> {
    if text == "Z" {
        return Ok(());
    }
    let bytes = text.as_bytes();
    let negative = bytes[0] == b'-';
    let hours = number(&bytes[1..3]);
    let minute_start = if bytes.len() == 5 { 3 } else { 4 };
    let minutes = number(&bytes[minute_start..]);
    if negative && hours == 0 && minutes == 0 {
        return Err(fail(
            "Minus sign not allowed in time zone designator when offset is zero. Use plus sign instead.",
        ));
    }
    if hours > 23 {
        return Err(fail("Hours out of range in time zone designator."));
    }
    if minutes > 59 {
        return Err(fail("Minutes out of range in time zone designator."));
    }
    if hours > 14 {
        return Err(warn(
            "Hours in time zone designator should be from “-12:00” to ”+14:00”",
            true,
        ));
    }
    if minutes != 0 && minutes != 30 && minutes != 45 {
        return Err(warn(
            "Minutes in time zone designator should be either “00”, “30”, or “45”.",
            true,
        ));
    }
    Ok(())
}

/// Returns true for the body of a `P...` duration.
fn is_p_duration(rest: &str) -> bool {
    if rest.is_empty() {
        return false;
    }
    let bytes = rest.as_bytes();
    let mut index = 0;
    let date_part = take_number(bytes, &mut index);
    if index < bytes.len() && bytes[index] == b'D' {
        index += 1;
        if index == bytes.len() {
            return true;
        }
        if bytes[index] != b'T' {
            return false;
        }
    } else if index < bytes.len() && bytes[index] == b'T' {
    } else {
        return false;
    }
    if index >= bytes.len() || bytes[index] != b'T' {
        return false;
    }
    index += 1;
    let start = index;
    let mut fields = 0;
    while index < bytes.len() {
        if !take_number(bytes, &mut index) {
            if index == start && fields == 0 {
                return false;
            }
            break;
        }
        if index >= bytes.len() {
            return false;
        }
        match bytes[index] {
            b'H' | b'M' => {
                index += 1;
                fields += 1;
            }
            b'S' => {
                index += 1;
                return index == bytes.len();
            }
            b'.' => {
                index += 1;
                let fraction_start = index;
                while index < bytes.len() && bytes[index].is_ascii_digit() {
                    index += 1;
                }
                if index == fraction_start || bytes.get(index) != Some(&b'S') {
                    return false;
                }
                index += 1;
                return index == bytes.len();
            }
            _ => return false,
        }
    }
    let _ = date_part;
    fields > 0 && index == bytes.len()
}

/// Takes a non-empty run of digits.
fn take_number(bytes: &[u8], index: &mut usize) -> bool {
    let start = *index;
    while *index < bytes.len() && bytes[*index].is_ascii_digit() {
        *index += 1;
    }
    *index > start
}

/// Checks the fractions of a `P...` duration.
fn check_duration_fractions(rest: &str) -> Result<(), Failure> {
    if let Some(index) = rest.find('.') {
        let fraction: String = rest[index + 1..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        if fraction.len() > 3 {
            return Err(fail(
                "A fraction of a second must be one, two, or three digits.",
            ));
        }
    }
    Ok(())
}

/// Returns true for a duration with unit words such as `1h 2m`.
fn is_text_duration(value: &str) -> bool {
    let mut rest = value.trim_start_matches(is_whitespace);
    let mut fields = 0;
    loop {
        let start = rest;
        let digits = rest.chars().take_while(char::is_ascii_digit).count();
        if digits == 0 {
            return fields > 0 && start.is_empty();
        }
        rest = &rest[digits..];
        if rest.starts_with('.') {
            let fraction = rest[1..].chars().take_while(char::is_ascii_digit).count();
            if fraction == 0 {
                return false;
            }
            rest = &rest[1 + fraction..];
            rest = rest.trim_start_matches(is_whitespace);
            let Some(after) = rest.strip_prefix(['S', 's']) else {
                return false;
            };
            rest = after;
        } else {
            rest = rest.trim_start_matches(is_whitespace);
            let mut chars = rest.chars();
            let Some(unit) = chars.next() else {
                return false;
            };
            if !matches!(
                unit,
                'W' | 'w' | 'D' | 'd' | 'H' | 'h' | 'M' | 'm' | 'S' | 's'
            ) {
                return false;
            }
            rest = chars.as_str();
            if matches!(unit, 'S' | 's') {
                return rest.is_empty();
            }
            fields += 1;
        }
    }
}

/// Checks the fractions of a text duration.
fn check_text_duration(value: &str) -> Result<(), Failure> {
    for (index, part) in value
        .match_indices('.')
        .map(|(index, _)| (index, &value[index + 1..]))
    {
        let _ = index;
        let fraction = part.chars().take_while(char::is_ascii_digit).count();
        let after = part[fraction..].trim_start_matches(is_whitespace);
        if after.starts_with(['S', 's']) && fraction > 3 {
            return Err(fail(
                "A fraction of a second must be one, two, or three digits.",
            ));
        }
    }
    Ok(())
}
