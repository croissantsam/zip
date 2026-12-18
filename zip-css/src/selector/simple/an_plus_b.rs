/// The `An+B` microsyntax of `:nth-child()` and `:nth-of-type()`.
///
/// `a` is the step and `b` the offset, so `2n+1` is `a = 2, b = 1`, `odd` is
/// `a = 2, b = 1` and `3` is `a = 0, b = 3`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AnPlusB {
    a: i64,
    b: i64,
}

impl AnPlusB {
    /// Parses an `An+B` value, or returns `None` when it is invalid.
    ///
    /// It accepts `odd`, `even`, an integer, `n`, `2n`, `2n+1`, `-n+3` and
    /// `-2n-1`, with whitespace around the sign between the two parts.
    pub fn parse(input: &str) -> Option<Self> {
        let text = input.trim().to_ascii_lowercase();
        if text.is_empty() {
            return None;
        }
        match text.as_str() {
            "odd" => return Some(Self { a: 2, b: 1 }),
            "even" => return Some(Self { a: 2, b: 0 }),
            _ => {}
        }
        let Some(at) = text.find('n') else {
            return Some(Self {
                a: 0,
                b: parse_integer(&text)?,
            });
        };
        let a = parse_coefficient(&text[..at])?;
        let rest = text[at + 1..].trim_start();
        if rest.is_empty() {
            return Some(Self { a, b: 0 });
        }
        let sign = rest.as_bytes()[0];
        if sign != b'+' && sign != b'-' {
            return None;
        }
        let value = parse_integer(rest[1..].trim_start())?;
        Some(Self {
            a,
            b: if sign == b'-' { -value } else { value },
        })
    }

    /// Returns the step and the offset.
    pub fn coefficients(self) -> (i64, i64) {
        (self.a, self.b)
    }

    /// Returns true when the one-based `index` satisfies `An+B`.
    ///
    /// The step must divide the distance from the offset, and the result must
    /// be a non-negative `n`.
    pub fn matches(self, index: u32) -> bool {
        let index = i64::from(index);
        if self.a == 0 {
            return index == self.b;
        }
        let distance = index - self.b;
        distance % self.a == 0 && distance / self.a >= 0
    }
}

/// Parses an optionally signed run of ASCII digits.
fn parse_integer(text: &str) -> Option<i64> {
    let digits = text
        .strip_prefix('+')
        .or_else(|| text.strip_prefix('-'))
        .unwrap_or(text);
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    text.parse().ok()
}

/// Parses the `A` of `An`, where an empty text means 1.
fn parse_coefficient(text: &str) -> Option<i64> {
    match text {
        "" | "+" => Some(1),
        "-" => Some(-1),
        _ => parse_integer(text),
    }
}
