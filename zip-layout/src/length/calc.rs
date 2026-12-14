//! The reader of a `calc()` expression in a length.
//!
//! A length becomes a pixel part plus a percentage part, so `calc(100% - 20px)`
//! is one value that resolves against the base of its caller. A product of two
//! lengths and a division by a length give nothing, and a bare number is not a
//! length here.

use super::ROOT_FONT;

/// A length as a pixel part and a percentage part, which `calc()` can sum.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Sum {
    /// The pixel part of the sum.
    pub(super) px: f32,
    /// The percentage part, as a fraction of the base.
    pub(super) percent: f32,
}

impl Sum {
    /// Adds two sums, term by term.
    fn add(self, other: Self) -> Self {
        Self {
            px: self.px + other.px,
            percent: self.percent + other.percent,
        }
    }

    /// Multiplies both parts by one number.
    fn scale(self, factor: f32) -> Self {
        Self {
            px: self.px * factor,
            percent: self.percent * factor,
        }
    }
}

/// Returns the text inside `calc(...)`.
pub(super) fn calc_inside(value: &str) -> Option<&str> {
    let head = value.get(..5)?;
    head.eq_ignore_ascii_case("calc(").then_some(())?;
    value.get(5..)?.strip_suffix(')')
}

/// Reads a `calc()` expression into a sum.
///
/// A sum or a difference of lengths, parentheses, a length times a number and
/// a length divided by a number are read. A product of two lengths and a
/// division by a length give nothing, as CSS says, and so does a bare number
/// where a length is expected.
pub(super) fn expression(text: &str, font_size: f32) -> Option<Sum> {
    let mut calc = Calc {
        text: text.as_bytes(),
        at: 0,
        font_size,
    };
    let sum = calc.sum()?;
    calc.spaces();
    (calc.at == calc.text.len()).then_some(sum)
}

/// A reader for the inside of one `calc()`.
struct Calc<'a> {
    /// The bytes of the expression.
    text: &'a [u8],
    /// The byte being read.
    at: usize,
    /// Font size of the element, for `em` and `ch`.
    font_size: f32,
}

impl Calc<'_> {
    /// Skips spaces.
    fn spaces(&mut self) {
        while self.text.get(self.at) == Some(&b' ') {
            self.at += 1;
        }
    }

    /// Returns the byte at the cursor, when there is one.
    fn peek(&self) -> Option<u8> {
        self.text.get(self.at).copied()
    }

    /// Reads a sum or a difference of terms.
    fn sum(&mut self) -> Option<Sum> {
        let mut total = self.term()?;
        loop {
            self.spaces();
            match self.peek() {
                Some(b'+') => {
                    self.at += 1;
                    total = total.add(self.term()?);
                }
                Some(b'-') => {
                    self.at += 1;
                    total = total.add(self.term()?.scale(-1.0));
                }
                _ => return Some(total),
            }
        }
    }

    /// Reads a length, with an optional product or division by a number.
    fn term(&mut self) -> Option<Sum> {
        let mut value = self.factor()?;
        loop {
            self.spaces();
            match self.peek() {
                Some(b'*') => {
                    self.at += 1;
                    value = value.scale(self.number()?);
                }
                Some(b'/') => {
                    self.at += 1;
                    let divisor = self.number()?;
                    if divisor == 0.0 {
                        return None;
                    }
                    value = value.scale(1.0 / divisor);
                }
                _ => return Some(value),
            }
        }
    }

    /// Reads a parenthesized sum, or one length with its unit.
    fn factor(&mut self) -> Option<Sum> {
        self.spaces();
        if self.peek() == Some(b'(') {
            self.at += 1;
            let value = self.sum()?;
            self.spaces();
            if self.peek() != Some(b')') {
                return None;
            }
            self.at += 1;
            return Some(value);
        }
        let number = self.number()?;
        self.unit(number)
    }

    /// Reads one signed number.
    fn number(&mut self) -> Option<f32> {
        self.spaces();
        let start = self.at;
        if self.peek() == Some(b'-') || self.peek() == Some(b'+') {
            self.at += 1;
        }
        while matches!(self.peek(), Some(byte) if byte.is_ascii_digit()) {
            self.at += 1;
        }
        if self.peek() == Some(b'.') {
            self.at += 1;
            while matches!(self.peek(), Some(byte) if byte.is_ascii_digit()) {
                self.at += 1;
            }
        }
        let text = std::str::from_utf8(self.text.get(start..self.at)?).ok()?;
        text.parse::<f32>().ok()
    }

    /// Attaches the unit that follows a number to it.
    fn unit(&mut self, number: f32) -> Option<Sum> {
        let rest = std::str::from_utf8(self.text.get(self.at..)?).ok()?;
        let units = [
            ("px", 1.0),
            ("pt", 96.0 / 72.0),
            ("in", 96.0),
            ("cm", 96.0 / 2.54),
            ("mm", 96.0 / 25.4),
            ("rem", ROOT_FONT),
            ("em", self.font_size),
            ("ch", self.font_size),
        ];
        for (name, unit) in units {
            if rest.starts_with(name) {
                self.at += name.len();
                return Some(Sum {
                    px: number * unit,
                    percent: 0.0,
                });
            }
        }
        if rest.starts_with('%') {
            self.at += 1;
            return Some(Sum {
                px: 0.0,
                percent: number / 100.0,
            });
        }
        None
    }
}
