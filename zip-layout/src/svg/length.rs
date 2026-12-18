//! Length, number-list and transform readers for SVG layout.
//!
//! A length may carry `px`, `em`, `%` or any absolute unit, or be a `calc()`
//! expression over such terms. Percentages resolve against the basis the caller
//! gives: the viewport width, the viewport height or the normalized diagonal.
//! Every reader returns `None` for a form it does not understand, so a shape
//! paints nothing rather than a wrong box.

/// A 2D affine matrix in SVG order: `[a b c d e f]`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Matrix {
    /// Horizontal scale and skew part of the first column.
    pub(crate) a: f32,
    /// Vertical shear part of the first column.
    pub(crate) b: f32,
    /// Horizontal shear part of the second column.
    pub(crate) c: f32,
    /// Vertical scale and skew part of the second column.
    pub(crate) d: f32,
    /// Horizontal translation.
    pub(crate) e: f32,
    /// Vertical translation.
    pub(crate) f: f32,
}

impl Matrix {
    /// The identity matrix.
    pub(crate) fn identity() -> Self {
        Self {
            a: 1.0,
            b: 0.0,
            c: 0.0,
            d: 1.0,
            e: 0.0,
            f: 0.0,
        }
    }

    /// A translation matrix.
    pub(crate) fn translate(x: f32, y: f32) -> Self {
        Self {
            e: x,
            f: y,
            ..Self::identity()
        }
    }

    /// A scale matrix.
    pub(crate) fn scale(x: f32, y: f32) -> Self {
        Self {
            a: x,
            d: y,
            ..Self::identity()
        }
    }

    /// A rotation matrix in degrees around a centre.
    pub(crate) fn rotate(degrees: f32, x: f32, y: f32) -> Self {
        let radians = degrees.to_radians();
        let cos = radians.cos();
        let sin = radians.sin();
        let rotation = Self {
            a: cos,
            b: sin,
            c: -sin,
            d: cos,
            e: 0.0,
            f: 0.0,
        };
        Self::translate(x, y)
            .multiply(&rotation)
            .multiply(&Self::translate(-x, -y))
    }

    /// A horizontal skew matrix in degrees.
    fn skew_x(degrees: f32) -> Self {
        Self {
            c: degrees.to_radians().tan(),
            ..Self::identity()
        }
    }

    /// A vertical skew matrix in degrees.
    fn skew_y(degrees: f32) -> Self {
        Self {
            b: degrees.to_radians().tan(),
            ..Self::identity()
        }
    }

    /// Composes `self` with `other`: a point is mapped by `other`, then by `self`.
    pub(crate) fn multiply(&self, other: &Self) -> Self {
        Self {
            a: self.a * other.a + self.c * other.b,
            b: self.b * other.a + self.d * other.b,
            c: self.a * other.c + self.c * other.d,
            d: self.b * other.c + self.d * other.d,
            e: self.a * other.e + self.c * other.f + self.e,
            f: self.b * other.e + self.d * other.f + self.f,
        }
    }

    /// Maps one point through the matrix.
    pub(crate) fn apply(&self, point: [f32; 2]) -> [f32; 2] {
        [
            self.a * point[0] + self.c * point[1] + self.e,
            self.b * point[0] + self.d * point[1] + self.f,
        ]
    }

    /// Returns the scale factor of the matrix, for stroke widths.
    pub(crate) fn scale_factor(&self) -> f32 {
        (self.a * self.d - self.b * self.c).abs().sqrt()
    }

    /// Returns the determinant of the linear part of the matrix.
    pub(crate) fn determinant(&self) -> f32 {
        self.a * self.d - self.b * self.c
    }

    /// Returns the inverse matrix, when the linear part is invertible.
    pub(crate) fn inverse(&self) -> Option<Self> {
        let determinant = self.determinant();
        if determinant.abs() <= 1.0e-12 {
            return None;
        }
        Some(Self {
            a: self.d / determinant,
            b: -self.b / determinant,
            c: -self.c / determinant,
            d: self.a / determinant,
            e: (self.c * self.f - self.d * self.e) / determinant,
            f: (self.b * self.e - self.a * self.f) / determinant,
        })
    }
}

/// Parses a transform list, ignoring case in the function names.
///
/// An empty or unreadable list gives the identity matrix.
pub(crate) fn parse_transform(text: &str) -> Matrix {
    let mut matrix = Matrix::identity();
    let mut rest = text;
    while let Some(open) = rest.find('(') {
        let name = rest[..open].trim().to_ascii_lowercase();
        let Some(close) = rest[open + 1..].find(')') else {
            break;
        };
        let arguments = parse_numbers(&rest[open + 1..open + 1 + close]);
        let part = match name.as_str() {
            "matrix" if arguments.len() == 6 => Matrix {
                a: arguments[0],
                b: arguments[1],
                c: arguments[2],
                d: arguments[3],
                e: arguments[4],
                f: arguments[5],
            },
            "translate" if !arguments.is_empty() => {
                let y = arguments.get(1).copied().unwrap_or(0.0);
                Matrix::translate(arguments[0], y)
            }
            "scale" if !arguments.is_empty() => {
                let y = arguments.get(1).copied().unwrap_or(arguments[0]);
                Matrix::scale(arguments[0], y)
            }
            "rotate" if !arguments.is_empty() => {
                let x = arguments.get(1).copied().unwrap_or(0.0);
                let y = arguments.get(2).copied().unwrap_or(0.0);
                Matrix::rotate(arguments[0], x, y)
            }
            "skewx" if !arguments.is_empty() => Matrix::skew_x(arguments[0]),
            "skewy" if !arguments.is_empty() => Matrix::skew_y(arguments[0]),
            _ => Matrix::identity(),
        };
        matrix = matrix.multiply(&part);
        rest = &rest[open + 1 + close + 1..];
    }
    matrix
}

/// Parses a list of numbers separated by whitespace and commas.
pub(crate) fn parse_numbers(text: &str) -> Vec<f32> {
    let mut numbers = Vec::new();
    let bytes = text.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        while index < bytes.len() && (bytes[index].is_ascii_whitespace() || bytes[index] == b',') {
            index += 1;
        }
        if index >= bytes.len() {
            break;
        }
        let start = index;
        if bytes[index] == b'+' || bytes[index] == b'-' {
            index += 1;
        }
        while index < bytes.len() && (bytes[index].is_ascii_digit() || bytes[index] == b'.') {
            index += 1;
        }
        if index < bytes.len() && (bytes[index] == b'e' || bytes[index] == b'E') {
            let exponent = index;
            index += 1;
            if index < bytes.len() && (bytes[index] == b'+' || bytes[index] == b'-') {
                index += 1;
            }
            let digits = index;
            while index < bytes.len() && bytes[index].is_ascii_digit() {
                index += 1;
            }
            if digits == index {
                index = exponent;
            }
        }
        if index == start {
            index += 1;
            continue;
        }
        if let Ok(value) = text[start..index].parse::<f32>() {
            numbers.push(value);
        }
    }
    numbers
}

/// Parses one length in the basis and font size given.
pub(crate) fn parse_length(text: &str, basis: f32, font: f32) -> Option<f32> {
    let text = text.trim();
    if text.is_empty() {
        return None;
    }
    if let Some(inner) = strip_calc(text) {
        let mut parser = CalcParser {
            bytes: inner.as_bytes(),
            pos: 0,
            basis,
            font,
        };
        let value = parser.expression()?;
        parser.skip_spaces();
        if parser.pos != parser.bytes.len() {
            return None;
        }
        return value.is_finite().then_some(value);
    }
    parse_dimension(text, basis, font)
}

/// Returns the inside of a `calc(...)` wrapper.
fn strip_calc(text: &str) -> Option<&str> {
    let open = text.find('(')?;
    if !text[..open].trim().eq_ignore_ascii_case("calc") || !text.ends_with(')') {
        return None;
    }
    Some(&text[open + 1..text.len() - 1])
}

/// Parses one number with a unit, such as `12px` or `50%`.
fn parse_dimension(text: &str, basis: f32, font: f32) -> Option<f32> {
    let text = text.trim();
    let bytes = text.as_bytes();
    let mut index = 0;
    if index < bytes.len() && (bytes[index] == b'+' || bytes[index] == b'-') {
        index += 1;
    }
    while index < bytes.len() && (bytes[index].is_ascii_digit() || bytes[index] == b'.') {
        index += 1;
    }
    if index < bytes.len() && (bytes[index] == b'e' || bytes[index] == b'E') {
        let exponent = index;
        index += 1;
        if index < bytes.len() && (bytes[index] == b'+' || bytes[index] == b'-') {
            index += 1;
        }
        let digits = index;
        while index < bytes.len() && bytes[index].is_ascii_digit() {
            index += 1;
        }
        if digits == index {
            index = exponent;
        }
    }
    if index == 0 {
        return None;
    }
    let number = text[..index].parse::<f32>().ok()?;
    let unit = text[index..].trim().to_ascii_lowercase();
    let value = match unit.as_str() {
        "" | "px" => number,
        "%" | "vw" | "vh" => number / 100.0 * basis,
        "em" => number * font,
        "ex" | "ch" => number * font * 0.5,
        "rem" => number * 16.0,
        "cm" => number * 96.0 / 2.54,
        "mm" => number * 96.0 / 25.4,
        "q" => number * 96.0 / 101.6,
        "in" => number * 96.0,
        "pt" => number * 96.0 / 72.0,
        "pc" => number * 16.0,
        _ => return None,
    };
    value.is_finite().then_some(value)
}

/// A recursive-descent reader for `calc()` arithmetic.
struct CalcParser<'a> {
    bytes: &'a [u8],
    pos: usize,
    basis: f32,
    font: f32,
}

impl CalcParser<'_> {
    fn skip_spaces(&mut self) {
        while self.pos < self.bytes.len() && self.bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
    }

    fn expression(&mut self) -> Option<f32> {
        let mut value = self.term()?;
        loop {
            self.skip_spaces();
            match self.bytes.get(self.pos) {
                Some(b'+') => {
                    self.pos += 1;
                    value += self.term()?;
                }
                Some(b'-') => {
                    self.pos += 1;
                    value -= self.term()?;
                }
                _ => return Some(value),
            }
        }
    }

    fn term(&mut self) -> Option<f32> {
        let mut value = self.factor()?;
        loop {
            self.skip_spaces();
            match self.bytes.get(self.pos) {
                Some(b'*') => {
                    self.pos += 1;
                    value *= self.factor()?;
                }
                Some(b'/') => {
                    self.pos += 1;
                    let divisor = self.factor()?;
                    if divisor == 0.0 {
                        return None;
                    }
                    value /= divisor;
                }
                _ => return Some(value),
            }
        }
    }

    fn factor(&mut self) -> Option<f32> {
        self.skip_spaces();
        if self.bytes.get(self.pos) == Some(&b'(') {
            self.pos += 1;
            let value = self.expression()?;
            self.skip_spaces();
            if self.bytes.get(self.pos) != Some(&b')') {
                return None;
            }
            self.pos += 1;
            return Some(value);
        }
        let start = self.pos;
        if matches!(self.bytes.get(self.pos), Some(b'+' | b'-')) {
            self.pos += 1;
        }
        while let Some(&byte) = self.bytes.get(self.pos) {
            if byte.is_ascii_whitespace() || matches!(byte, b'+' | b'-' | b'*' | b'/' | b'(' | b')')
            {
                break;
            }
            self.pos += 1;
        }
        if self.pos == start {
            return None;
        }
        let token = std::str::from_utf8(&self.bytes[start..self.pos]).ok()?;
        parse_dimension(token, self.basis, self.font)
    }
}
