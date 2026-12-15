//! Reading a 2D `transform` list into one matrix.
//!
//! CSS composes the functions of a `transform` list from right to left, so the
//! product of the list is `M1 * M2 * ... * Mn`. A percentage of `translate`
//! resolves against the border box, which is why this reader needs the final
//! size of the box: layout calls it once the box knows its width and height.
//!
//! Only 2D forms are read: `matrix`, `translate`, `translateX`, `translateY`,
//! `scale`, `scaleX`, `scaleY`, `rotate`, `skewX`, `skewY` and `skew`. A list
//! with a function this reader does not know gives no transform at all, never a
//! partial matrix, because a wrong matrix paints a wrong page.

use crate::types::Transform;
use crate::{ROOT_FONT, font_size_px};
use zip_style::{ComputedStyle, PropertyId};

/// The sizes a percentage and a font-relative unit resolve against.
#[derive(Clone, Copy, Debug)]
struct Basis {
    /// Width of the border box, for `%`, `em` and `ch`.
    width: f32,
    /// Height of the border box, for a vertical percentage.
    height: f32,
    /// Font size of the element.
    font: f32,
}

/// Reads `transform` and `transform-origin` of a box of `width` by `height`.
///
/// Returns `None` for `none`, for an empty list and for a form this reader does
/// not know. The matrix already includes the origin, so the painter applies it
/// to a point in viewport pixels.
pub(crate) fn of(style: Option<&ComputedStyle<'_>>, width: f32, height: f32) -> Option<Transform> {
    let style = style?;
    let basis = Basis {
        width,
        height,
        font: font_size_px(style),
    };
    let transform_text = style.get(PropertyId::Transform).trim();
    let base = if transform_text.is_empty() || transform_text.eq_ignore_ascii_case("none") {
        None
    } else {
        Some(list(transform_text, basis)?)
    };
    let translate = individual(style, PropertyId::Translate, basis)?;
    let rotate = individual(style, PropertyId::Rotate, basis)?;
    let scale = individual(style, PropertyId::Scale, basis)?;
    let mut matrix = base.unwrap_or(Matrix::IDENTITY);
    let mut found = base.is_some();
    for part in [scale, rotate, translate].into_iter().flatten() {
        matrix = part.multiply(matrix);
        found = true;
    }
    if !found {
        return None;
    }
    let origin = origin(style.get(PropertyId::TransformOrigin), basis);
    Some(matrix.pivot(origin))
}

/// Reads one individual transform property: `translate`, `rotate` or `scale`.
///
/// `Ok`-like `None` means the property is `none` or empty, so it adds no matrix.
fn individual(
    style: &ComputedStyle<'_>,
    property: PropertyId,
    basis: Basis,
) -> Option<Option<Matrix>> {
    let text = style.get(property).trim();
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return Some(None);
    }
    let words: Vec<&str> = text.split_whitespace().collect();
    let matrix = if property == PropertyId::Translate {
        let x = length(words.first()?, basis, true)?;
        let y = match words.get(1) {
            Some(word) => length(word, basis, false)?,
            None => 0.0,
        };
        Matrix {
            e: x,
            f: y,
            ..Matrix::IDENTITY
        }
    } else if property == PropertyId::Scale {
        let x = factor(words.first()?)?;
        let y = match words.get(1) {
            Some(word) => factor(word)?,
            None => x,
        };
        Matrix {
            a: x,
            d: y,
            ..Matrix::IDENTITY
        }
    } else if property == PropertyId::Rotate && words.len() == 1 {
        let (sin, cos) = angle(words[0])?.sin_cos();
        Matrix {
            a: cos,
            b: sin,
            c: -sin,
            d: cos,
            ..Matrix::IDENTITY
        }
    } else {
        return None;
    };
    Some(Some(matrix))
}

/// One 2D matrix: `x' = a*x + c*y + e`, `y' = b*x + d*y + f`.
#[derive(Clone, Copy, Debug)]
struct Matrix {
    a: f32,
    b: f32,
    c: f32,
    d: f32,
    e: f32,
    f: f32,
}

impl Matrix {
    /// The identity, which paints the box where it already is.
    const IDENTITY: Self = Self {
        a: 1.0,
        b: 0.0,
        c: 0.0,
        d: 1.0,
        e: 0.0,
        f: 0.0,
    };

    /// Returns `self * other`, the product CSS writes from left to right.
    fn multiply(self, other: Self) -> Self {
        Self {
            a: self.a * other.a + self.c * other.b,
            b: self.b * other.a + self.d * other.b,
            c: self.a * other.c + self.c * other.d,
            d: self.b * other.c + self.d * other.d,
            e: self.a * other.e + self.c * other.f + self.e,
            f: self.b * other.e + self.d * other.f + self.f,
        }
    }

    /// Moves the matrix around a point, as `transform-origin` asks.
    fn pivot(self, origin: [f32; 2]) -> Transform {
        let (x, y) = (origin[0], origin[1]);
        Transform {
            a: self.a,
            b: self.b,
            c: self.c,
            d: self.d,
            e: self.e + x - (self.a * x + self.c * y),
            f: self.f + y - (self.b * x + self.d * y),
            origin,
        }
    }
}

/// Returns the matrix of a `transform` list, or `None` for a form it does not
/// know.
fn list(text: &str, basis: Basis) -> Option<Matrix> {
    if text.is_empty() || text.eq_ignore_ascii_case("none") {
        return None;
    }
    let mut result = Matrix::IDENTITY;
    let mut found = false;
    for (name, arguments) in functions(text) {
        let step = step(name, arguments, basis)?;
        result = result.multiply(step);
        found = true;
    }
    found.then_some(result)
}

/// Splits a `transform` list into its functions and their arguments.
///
/// A word without a parenthesis, or a parenthesis that does not close, gives an
/// empty list, which reads as no transform.
fn functions(text: &str) -> Vec<(&str, &str)> {
    let mut result = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find('(') {
        let name = rest[..start].trim();
        let after = &rest[start + 1..];
        let Some(end) = after.find(')') else {
            return Vec::new();
        };
        let arguments = &after[..end];
        result.push((name, arguments));
        rest = after[end + 1..].trim();
        if rest.is_empty() {
            break;
        }
        if !rest.starts_with(|character: char| character.is_ascii_alphabetic()) {
            return Vec::new();
        }
    }
    if result.is_empty() {
        return Vec::new();
    }
    result
}

/// Returns the matrix of one transform function.
fn step(name: &str, arguments: &str, basis: Basis) -> Option<Matrix> {
    let name = name.trim();
    if name.eq_ignore_ascii_case("matrix") {
        let values = numbers(arguments)?;
        if values.len() != 6 {
            return None;
        }
        return Some(Matrix {
            a: values[0],
            b: values[1],
            c: values[2],
            d: values[3],
            e: values[4],
            f: values[5],
        });
    }
    let words = arguments.split(',').map(str::trim).collect::<Vec<_>>();
    if name.eq_ignore_ascii_case("translate") {
        let x = length(words.first()?, basis, true)?;
        let y = match words.get(1) {
            Some(word) if !word.is_empty() => length(word, basis, false)?,
            _ => 0.0,
        };
        return Some(Matrix {
            e: x,
            f: y,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("translatex") {
        return Some(Matrix {
            e: length(words.first()?, basis, true)?,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("translatey") {
        return Some(Matrix {
            f: length(words.first()?, basis, false)?,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("scale") {
        let x = factor(words.first()?)?;
        let y = match words.get(1) {
            Some(word) if !word.is_empty() => factor(word)?,
            _ => x,
        };
        return Some(Matrix {
            a: x,
            d: y,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("scalex") {
        return Some(Matrix {
            a: factor(words.first()?)?,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("scaley") {
        return Some(Matrix {
            d: factor(words.first()?)?,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("rotate") {
        let (sin, cos) = angle(words.first()?)?.sin_cos();
        return Some(Matrix {
            a: cos,
            b: sin,
            c: -sin,
            d: cos,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("skewx") {
        let (sin, cos) = angle(words.first()?)?.sin_cos();
        return Some(Matrix {
            c: sin / cos,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("skewy") {
        let (sin, cos) = angle(words.first()?)?.sin_cos();
        return Some(Matrix {
            b: sin / cos,
            ..Matrix::IDENTITY
        });
    }
    if name.eq_ignore_ascii_case("skew") {
        let (sin, cos) = angle(words.first()?)?.sin_cos();
        let (down_sin, down_cos) = match words.get(1) {
            Some(word) if !word.is_empty() => angle(word)?.sin_cos(),
            _ => (0.0, 1.0),
        };
        return Some(Matrix {
            b: down_sin / down_cos,
            c: sin / cos,
            ..Matrix::IDENTITY
        });
    }
    None
}

/// Reads one length of a transform, against the width for a horizontal axis.
fn length(word: &str, basis: Basis, horizontal: bool) -> Option<f32> {
    let word = word.trim();
    let axis = if horizontal {
        basis.width
    } else {
        basis.height
    };
    if let Some(percent) = word.strip_suffix('%') {
        let value = percent.trim().parse::<f32>().ok()?;
        let resolved = value / 100.0 * axis;
        return resolved.is_finite().then_some(resolved);
    }
    if let Some(pixels) = crate::pixel(word) {
        return Some(pixels);
    }
    for (suffix, unit) in [("rem", ROOT_FONT), ("em", basis.font), ("ch", basis.font)] {
        if let Some(number) = word.strip_suffix(suffix) {
            let value = number.trim().parse::<f32>().ok()?;
            return Some(value * unit);
        }
    }
    None
}

/// Reads one scale factor: a number, or a percentage of one.
///
/// `scale(50%)` is legal CSS and means half, which CSS writes as a percentage
/// of the natural size.
fn factor(word: &str) -> Option<f32> {
    let word = word.trim();
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .filter(|value| value.is_finite())
            .map(|value| value / 100.0);
    }
    number(word)
}

/// Reads one number of `matrix`, `scale` and `skew`.
fn number(word: &str) -> Option<f32> {
    word.trim()
        .parse::<f32>()
        .ok()
        .filter(|value| value.is_finite())
}

/// Reads a list of numbers separated by commas or spaces.
fn numbers(text: &str) -> Option<Vec<f32>> {
    let words = text
        .split(|character: char| character == ',' || character.is_ascii_whitespace())
        .filter(|word| !word.is_empty())
        .map(number)
        .collect::<Option<Vec<f32>>>()?;
    (!words.is_empty()).then_some(words)
}

/// Reads an angle in radians: `deg`, `rad`, `grad` or `turn`.
fn angle(word: &str) -> Option<f32> {
    let word = word.trim();
    for (suffix, factor) in [
        ("deg", std::f32::consts::PI / 180.0),
        ("grad", std::f32::consts::PI / 200.0),
        ("turn", std::f32::consts::TAU),
        ("rad", 1.0),
    ] {
        if let Some(value) = word.strip_suffix(suffix) {
            return value.trim().parse::<f32>().ok().map(|value| value * factor);
        }
    }
    None
}

/// Reads `transform-origin`, in CSS pixels from the top left of the box.
///
/// The form holds one or two values; the keywords `left`, `center`, `right`,
/// `top` and `bottom` mix with lengths and percentages. A form this reader does
/// not know gives the centre, which is the initial value of CSS.
fn origin(text: &str, basis: Basis) -> [f32; 2] {
    let centre = [basis.width / 2.0, basis.height / 2.0];
    let mut words = text.split_whitespace();
    let first = words.next().unwrap_or("50%");
    let second = words.next();
    let vertical = first.eq_ignore_ascii_case("top") || first.eq_ignore_ascii_case("bottom");
    let across = match second {
        Some(second) if vertical => place(second, basis.width),
        Some(second) => place(first, basis.width).or_else(|| place(second, basis.width)),
        None if vertical => Some(basis.width / 2.0),
        None => place(first, basis.width),
    };
    let down = match second {
        Some(_) if vertical => place(first, basis.height),
        Some(second) => place(second, basis.height),
        None if vertical => place(first, basis.height),
        None => Some(basis.height / 2.0),
    };
    [
        across
            .filter(|value| value.is_finite())
            .unwrap_or(centre[0]),
        down.filter(|value| value.is_finite()).unwrap_or(centre[1]),
    ]
}

/// Returns one coordinate of the origin.
fn place(word: &str, extent: f32) -> Option<f32> {
    if word.eq_ignore_ascii_case("left") || word.eq_ignore_ascii_case("top") {
        return Some(0.0);
    }
    if word.eq_ignore_ascii_case("center") {
        return Some(extent / 2.0);
    }
    if word.eq_ignore_ascii_case("right") || word.eq_ignore_ascii_case("bottom") {
        return Some(extent);
    }
    if let Some(percent) = word.strip_suffix('%') {
        return percent
            .trim()
            .parse::<f32>()
            .ok()
            .map(|value| extent * value / 100.0);
    }
    crate::pixel(word)
}
