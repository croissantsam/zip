//! Relative color syntax: `rgb(from <color> r g b)` and its family.
//!
//! A relative color names a source color, converts it to the space of the
//! function, reads three channels as keywords (`r`, `g`, `b`, `h`, `s`, `l`,
//! `a`, `c`, `w`, `x`, `y`, `z`, `none`) or as numbers and percentages, and
//! converts the result back to 8-bit sRGB. The source color is read by the
//! parent module, so `currentcolor`, `color-mix()` and the named colors all
//! work as sources. The spaces are the ones CSS Color 4 names; a space or a
//! channel form the reader does not know gives `None`, and the box paints
//! nothing.

use super::parse_with;

/// One 3 by 3 matrix of f64 constants.
type Matrix = [[f64; 3]; 3];

/// Reads one relative color function: `<fn>(from <color> <channels> [/ <alpha>])`.
pub(super) fn parse(function: &str, args: &str, current: Option<[u8; 4]>) -> Option<[u8; 4]> {
    if !starts_from(args) {
        if function.eq_ignore_ascii_case("color") {
            return parse_color(args);
        }
        return parse_absolute(function, args);
    }
    let rest = strip_from(args.trim())?;
    let (source_text, channels) = split_source(rest)?;
    let source = parse_with(source_text, current)?;
    let (main, alpha_text) = match channels.split_once('/') {
        Some((main, alpha)) => (main.trim(), Some(alpha.trim())),
        None => (channels.trim(), None),
    };
    let alpha = match alpha_text {
        Some(text) => read_alpha(text)?,
        None => source[3],
    };
    let words: Vec<&str> = main.split_whitespace().collect();
    let (space, values) = if function.eq_ignore_ascii_case("color") {
        let (name, values) = words.split_first()?;
        (Space::read(name)?, values)
    } else {
        (Space::read(function)?, words.as_slice())
    };
    if values.len() != 3 {
        return None;
    }
    let from = space.channels(source);
    let keys = space.keywords();
    let scales = space.scales();
    let mut out = [0.0_f64; 3];
    for (index, slot) in out.iter_mut().enumerate() {
        let token = values.get(index)?.trim();
        if token.eq_ignore_ascii_case("none") {
            continue;
        }
        // A keyword names a source channel, so `rgb(from C g r b)` swaps red
        // and green: the order of the tokens is the order of the result.
        if token.len() == 1 {
            let byte = token.as_bytes()[0];
            if let Some(position) = keys
                .iter()
                .position(|key| key.as_bytes()[0].eq_ignore_ascii_case(&byte))
            {
                *slot = from[position];
                continue;
            }
        }
        let (percent_base, number_base) = scales[index];
        let value: f64 = match token.strip_suffix('%') {
            Some(number) => number.trim().parse::<f64>().ok()? / 100.0 * percent_base,
            None => token.parse::<f64>().ok()? * number_base,
        };
        if !value.is_finite() {
            return None;
        }
        *slot = value;
    }
    let rgb = space.to_srgb(out);
    Some([
        channel_byte(rgb[0]),
        channel_byte(rgb[1]),
        channel_byte(rgb[2]),
        alpha,
    ])
}

/// Reports whether an argument list opens with `from `.
fn starts_from(args: &str) -> bool {
    let args = args.trim_start();
    args.len() > 5
        && args
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("from "))
}

/// Reads one absolute color function such as `hwb()`, `lab()` or `oklch()`.
fn parse_absolute(function: &str, args: &str) -> Option<[u8; 4]> {
    let space = Space::read(function)?;
    let (main, alpha_text) = match args.split_once('/') {
        Some((main, alpha)) => (main.trim(), Some(alpha.trim())),
        None => (args.trim(), None),
    };
    let values: Vec<&str> = main.split_whitespace().collect();
    if values.len() != 3 {
        return None;
    }
    let scales = space.scales();
    let mut channels = [0.0_f64; 3];
    for (index, token) in values.iter().enumerate() {
        channels[index] = absolute_value(token, scales[index])?;
    }
    let alpha = match alpha_text {
        Some(text) => read_alpha(text)?,
        None => 255,
    };
    let rgb = space.to_srgb(channels);
    Some([
        channel_byte(rgb[0]),
        channel_byte(rgb[1]),
        channel_byte(rgb[2]),
        alpha,
    ])
}

/// Reads one channel of an absolute color function.
///
/// The percentage base and the number factor come from the space. A `none`
/// component resolves to zero, and an angle unit converts to degrees.
fn absolute_value(token: &str, (percent_base, number_base): (f64, f64)) -> Option<f64> {
    let token = token.trim();
    if token.eq_ignore_ascii_case("none") {
        return Some(0.0);
    }
    let value = if let Some(number) = token.strip_suffix('%') {
        number.trim().parse::<f64>().ok()? / 100.0 * percent_base
    } else if let Some(number) = token.strip_suffix("deg") {
        number.trim().parse::<f64>().ok()?
    } else if let Some(number) = token.strip_suffix("rad") {
        number.trim().parse::<f64>().ok()?.to_degrees()
    } else if let Some(number) = token.strip_suffix("grad") {
        number.trim().parse::<f64>().ok()? * 0.9
    } else if let Some(number) = token.strip_suffix("turn") {
        number.trim().parse::<f64>().ok()? * 360.0
    } else {
        token.parse::<f64>().ok()? * number_base
    };
    value.is_finite().then_some(value)
}

/// Reads the absolute form `color(<space> <c> <c> <c> [/ <alpha>])`.
fn parse_color(args: &str) -> Option<[u8; 4]> {
    let (main, alpha_text) = match args.split_once('/') {
        Some((main, alpha)) => (main.trim(), Some(alpha.trim())),
        None => (args.trim(), None),
    };
    let words: Vec<&str> = main.split_whitespace().collect();
    let (name, values) = words.split_first()?;
    if values.len() != 3 {
        return None;
    }
    let space = Space::read(name)?;
    let mut channels = [0.0_f64; 3];
    for (slot, token) in channels.iter_mut().zip(values) {
        let token = token.trim();
        if token.eq_ignore_ascii_case("none") {
            // A missing component resolves to zero when the color stands alone.
            *slot = 0.0;
            continue;
        }
        let value: f64 = match token.strip_suffix('%') {
            Some(number) => number.trim().parse::<f64>().ok()? / 100.0,
            None => token.parse::<f64>().ok()?,
        };
        if !value.is_finite() {
            return None;
        }
        *slot = value;
    }
    let alpha = match alpha_text {
        Some(text) => read_alpha(text)?,
        None => 255,
    };
    let rgb = space.to_srgb(channels);
    Some([
        channel_byte(rgb[0]),
        channel_byte(rgb[1]),
        channel_byte(rgb[2]),
        alpha,
    ])
}

/// Drops the `from ` keyword that opens the arguments.
fn strip_from(args: &str) -> Option<&str> {
    let rest = args.trim_start();
    if rest.len() > 5 && rest.get(..5)?.eq_ignore_ascii_case("from ") {
        Some(rest.get(5..)?.trim_start())
    } else {
        None
    }
}

/// Splits the source color from the channels after it.
///
/// A source is a function call up to its closing parenthesis, or one word such
/// as `red` or `currentColor`.
fn split_source(text: &str) -> Option<(&str, &str)> {
    let first_space = text.find(char::is_whitespace).unwrap_or(text.len());
    if let Some(open) = text.find('(')
        && open < first_space
    {
        let mut depth = 0_usize;
        for (index, character) in text.char_indices() {
            if index < open {
                continue;
            }
            match character {
                '(' => depth += 1,
                ')' => {
                    depth = depth.saturating_sub(1);
                    if depth == 0 {
                        let end = index + 1;
                        return Some((text.get(..end)?, text.get(end..)?.trim()));
                    }
                }
                _ => {}
            }
        }
        return None;
    }
    if first_space == 0 || first_space == text.len() {
        return None;
    }
    Some((text.get(..first_space)?, text.get(first_space..)?.trim()))
}

/// Reads an alpha value: a number from 0 to 1 or a percentage.
fn read_alpha(text: &str) -> Option<u8> {
    let text = text.trim();
    let value: f64 = match text.strip_suffix('%') {
        Some(number) => number.trim().parse::<f64>().ok()? / 100.0,
        None => text.parse::<f64>().ok()?,
    };
    value
        .is_finite()
        .then(|| channel_byte(value.clamp(0.0, 1.0)))
}

/// Rounds a fraction from 0 to 1 into 8 bits, clamping an out-of-gamut value.
fn channel_byte(value: f64) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// The color space a relative color function works in.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Space {
    /// `rgb()`: sRGB channels in 0 to 255.
    Rgb,
    /// `hsl()`: hue in degrees, saturation and lightness in 0 to 100.
    Hsl,
    /// `hwb()`: hue in degrees, whiteness and blackness in 0 to 100.
    Hwb,
    /// `lab()`: lightness 0 to 100, two axes in about -125 to 125.
    Lab,
    /// `lch()`: lightness 0 to 100, chroma about 0 to 150, hue in degrees.
    Lch,
    /// `oklab()`: lightness 0 to 1, two axes in about -0.4 to 0.4.
    Oklab,
    /// `oklch()`: lightness 0 to 1, chroma about 0 to 0.4, hue in degrees.
    Oklch,
    /// `color(srgb ...)`: sRGB channels as fractions.
    Srgb,
    /// `color(srgb-linear ...)`: linear sRGB channels.
    SrgbLinear,
    /// `color(display-p3 ...)`.
    DisplayP3,
    /// `color(a98-rgb ...)`.
    A98Rgb,
    /// `color(prophoto-rgb ...)`.
    ProphotoRgb,
    /// `color(rec2020 ...)`.
    Rec2020,
    /// `color(xyz-d50 ...)`.
    XyzD50,
    /// `color(xyz-d65 ...)`.
    XyzD65,
}

impl Space {
    /// Reads the name of a space, as a function name or after `color(`.
    fn read(name: &str) -> Option<Self> {
        let spaces = [
            ("rgb", Self::Rgb),
            ("hsl", Self::Hsl),
            ("hwb", Self::Hwb),
            ("lab", Self::Lab),
            ("lch", Self::Lch),
            ("oklab", Self::Oklab),
            ("oklch", Self::Oklch),
            ("srgb", Self::Srgb),
            ("srgb-linear", Self::SrgbLinear),
            ("display-p3", Self::DisplayP3),
            ("a98-rgb", Self::A98Rgb),
            ("prophoto-rgb", Self::ProphotoRgb),
            ("rec2020", Self::Rec2020),
            ("xyz-d50", Self::XyzD50),
            ("xyz-d65", Self::XyzD65),
            ("xyz", Self::XyzD65),
        ];
        spaces
            .iter()
            .find(|(known, _)| known.eq_ignore_ascii_case(name))
            .map(|(_, space)| *space)
    }

    /// Returns the channel keywords of the space, in result order.
    fn keywords(self) -> [&'static str; 3] {
        match self {
            Self::Rgb | Self::Srgb | Self::SrgbLinear | Self::DisplayP3 | Self::A98Rgb => {
                ["r", "g", "b"]
            }
            Self::ProphotoRgb | Self::Rec2020 => ["r", "g", "b"],
            Self::Hsl => ["h", "s", "l"],
            Self::Hwb => ["h", "w", "b"],
            Self::Lab | Self::Oklab => ["l", "a", "b"],
            Self::Lch | Self::Oklch => ["l", "c", "h"],
            Self::XyzD50 | Self::XyzD65 => ["x", "y", "z"],
        }
    }

    /// Returns, for each channel, the value a percentage of 100% means and the
    /// factor a bare number takes.
    fn scales(self) -> [(f64, f64); 3] {
        match self {
            Self::Rgb => [(255.0, 1.0); 3],
            Self::Hsl => [(360.0, 1.0), (100.0, 1.0), (100.0, 1.0)],
            Self::Hwb => [(360.0, 1.0), (100.0, 1.0), (100.0, 1.0)],
            Self::Lab => [(100.0, 1.0), (125.0, 1.0), (125.0, 1.0)],
            Self::Lch => [(100.0, 1.0), (150.0, 1.0), (360.0, 1.0)],
            Self::Oklab => [(1.0, 1.0), (0.4, 1.0), (0.4, 1.0)],
            Self::Oklch => [(1.0, 1.0), (0.4, 1.0), (360.0, 1.0)],
            Self::Srgb
            | Self::SrgbLinear
            | Self::DisplayP3
            | Self::A98Rgb
            | Self::ProphotoRgb
            | Self::Rec2020
            | Self::XyzD50
            | Self::XyzD65 => [(1.0, 1.0); 3],
        }
    }

    /// Returns the channels of an 8-bit sRGB source in this space.
    fn channels(self, source: [u8; 4]) -> [f64; 3] {
        let red = f64::from(source[0]) / 255.0;
        let green = f64::from(source[1]) / 255.0;
        let blue = f64::from(source[2]) / 255.0;
        let encoded = [red, green, blue];
        match self {
            Self::Rgb => [
                f64::from(source[0]),
                f64::from(source[1]),
                f64::from(source[2]),
            ],
            Self::Hsl => rgb_to_hsl(encoded),
            Self::Hwb => rgb_to_hwb(encoded),
            Self::Srgb => encoded,
            _ => {
                let linear = encoded.map(decode_srgb);
                let xyz = mul(SRGB_TO_XYZ, linear);
                match self {
                    Self::SrgbLinear => linear,
                    Self::DisplayP3 => encode_space(inv(P3_TO_XYZ), xyz, encode_srgb),
                    Self::A98Rgb => encode_space(inv(A98_TO_XYZ), xyz, encode_a98),
                    Self::Rec2020 => encode_space(inv(REC2020_TO_XYZ), xyz, encode_rec2020),
                    Self::ProphotoRgb => {
                        let xyz50 = mul(D65_TO_D50, xyz);
                        encode_space(inv(PROPHOTO_TO_XYZ_D50), xyz50, encode_prophoto)
                    }
                    Self::XyzD65 => xyz,
                    Self::XyzD50 => mul(D65_TO_D50, xyz),
                    Self::Lab => xyz50_to_lab(mul(D65_TO_D50, xyz)),
                    Self::Lch => lab_to_lch(xyz50_to_lab(mul(D65_TO_D50, xyz))),
                    Self::Oklab => xyz_to_oklab(xyz),
                    Self::Oklch => {
                        let lab = xyz_to_oklab(xyz);
                        [
                            lab[0],
                            lab[1].hypot(lab[2]),
                            lab[2].atan2(lab[1]).to_degrees().rem_euclid(360.0),
                        ]
                    }
                    _ => encoded,
                }
            }
        }
    }

    /// Converts the channels of this space back into sRGB from 0 to 1.
    fn to_srgb(self, values: [f64; 3]) -> [f64; 3] {
        match self {
            Self::Rgb => values.map(|value| value / 255.0),
            Self::Hsl => hsl_to_rgb(values),
            Self::Hwb => hwb_to_rgb(values),
            Self::Srgb => values,
            Self::SrgbLinear => values.map(encode_srgb),
            Self::DisplayP3 => xyz_to_srgb(mul(P3_TO_XYZ, values.map(decode_srgb))),
            Self::A98Rgb => xyz_to_srgb(mul(A98_TO_XYZ, values.map(decode_a98))),
            Self::Rec2020 => xyz_to_srgb(mul(REC2020_TO_XYZ, values.map(decode_rec2020))),
            Self::ProphotoRgb => {
                let xyz50 = mul(PROPHOTO_TO_XYZ_D50, values.map(decode_prophoto));
                xyz_to_srgb(mul(D50_TO_D65, xyz50))
            }
            Self::XyzD65 => xyz_to_srgb(values),
            Self::XyzD50 => xyz_to_srgb(mul(D50_TO_D65, values)),
            Self::Lab => xyz_to_srgb(mul(D50_TO_D65, lab_to_xyz50(values))),
            Self::Lch => xyz_to_srgb(mul(D50_TO_D65, lab_to_xyz50(lch_to_lab(values)))),
            Self::Oklab => xyz_to_srgb(oklab_to_xyz(values)),
            Self::Oklch => xyz_to_srgb(oklab_to_xyz(lch_to_lab(values))),
        }
    }
}

/// Applies a linear-to-encoded conversion to a vector in a space, given the
/// inverse of its matrix to XYZ.
fn encode_space(linear_matrix: Matrix, xyz: [f64; 3], encode: fn(f64) -> f64) -> [f64; 3] {
    mul(linear_matrix, xyz).map(encode)
}

/// Converts XYZ relative to D65 into encoded sRGB from 0 to 1.
fn xyz_to_srgb(xyz: [f64; 3]) -> [f64; 3] {
    mul(inv(SRGB_TO_XYZ), xyz).map(encode_srgb)
}

/// Multiplies a 3 by 3 matrix by a column vector.
fn mul(matrix: Matrix, vector: [f64; 3]) -> [f64; 3] {
    [
        matrix[0][0] * vector[0] + matrix[0][1] * vector[1] + matrix[0][2] * vector[2],
        matrix[1][0] * vector[0] + matrix[1][1] * vector[1] + matrix[1][2] * vector[2],
        matrix[2][0] * vector[0] + matrix[2][1] * vector[1] + matrix[2][2] * vector[2],
    ]
}

/// Inverts a 3 by 3 matrix; a singular matrix gives zeroes, never a panic.
fn inv(m: Matrix) -> Matrix {
    let a = m[0][0];
    let b = m[0][1];
    let c = m[0][2];
    let d = m[1][0];
    let e = m[1][1];
    let f = m[1][2];
    let g = m[2][0];
    let h = m[2][1];
    let i = m[2][2];
    let det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if det.abs() < f64::MIN_POSITIVE {
        return [[0.0; 3]; 3];
    }
    let scale = 1.0 / det;
    [
        [
            (e * i - f * h) * scale,
            (c * h - b * i) * scale,
            (b * f - c * e) * scale,
        ],
        [
            (f * g - d * i) * scale,
            (a * i - c * g) * scale,
            (c * d - a * f) * scale,
        ],
        [
            (d * h - e * g) * scale,
            (b * g - a * h) * scale,
            (a * e - b * d) * scale,
        ],
    ]
}

/// Linear sRGB to XYZ relative to D65.
const SRGB_TO_XYZ: Matrix = [
    [0.4123907992659595, 0.357584339383878, 0.1804807884018343],
    [0.21263900587151036, 0.715168678767756, 0.07219231536073371],
    [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];
/// Linear display-p3 to XYZ relative to D65.
const P3_TO_XYZ: Matrix = [
    [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
    [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
    [0.0, 0.04511338185890264, 1.043944368900976],
];
/// Linear a98-rgb to XYZ relative to D65.
const A98_TO_XYZ: Matrix = [
    [0.5766690429101305, 0.1855582379065463, 0.1882286462349947],
    [0.29734497525053605, 0.6273635662554661, 0.07529145849399788],
    [0.02703136138641234, 0.07068885253582723, 0.9913375368376388],
];
/// Linear rec2020 to XYZ relative to D65.
const REC2020_TO_XYZ: Matrix = [
    [0.6369580483012914, 0.14461690358620832, 0.1688809751641721],
    [0.2627002120112671, 0.6779980715188708, 0.05930171646986196],
    [0.0, 0.028072693049087428, 1.060985057710791],
];
/// Linear ProPhoto RGB to XYZ relative to D50.
const PROPHOTO_TO_XYZ_D50: Matrix = [
    [0.7977604896723027, 0.13518583717574031, 0.0313493495815248],
    [
        0.2880711282292934,
        0.7118432178101014,
        0.00008565396060525902,
    ],
    [0.0, 0.0, 0.8251046025104601],
];
/// Bradford adaptation from XYZ relative to D65 to XYZ relative to D50.
const D65_TO_D50: Matrix = [
    [
        1.0479298208405488,
        0.022946793341019088,
        -0.05019222954313557,
    ],
    [
        0.029627815688159344,
        0.990434484573249,
        -0.01707382502938514,
    ],
    [
        -0.009243058152591178,
        0.015055144896577895,
        0.7518742899580008,
    ],
];
/// Bradford adaptation from XYZ relative to D50 back to XYZ relative to D65.
const D50_TO_D65: Matrix = [
    [
        0.9554734527042182,
        -0.023098536874261423,
        0.0632593086610217,
    ],
    [
        -0.028369706963208136,
        1.0099954580058226,
        0.021041398966943008,
    ],
    [
        0.012314001688319899,
        -0.020507696433477912,
        1.3303659366080753,
    ],
];
/// The whitepoint of D50, as CSS Color 4 states it.
const WHITE_D50: [f64; 3] = [0.9642956764295677, 1.0, 0.8251046025104602];

/// The linear part of the sRGB transfer, decoding an encoded channel.
fn decode_srgb(value: f64) -> f64 {
    if value.abs() <= 0.04045 {
        value / 12.92
    } else {
        value.signum() * ((value.abs() + 0.055) / 1.055).powf(2.4)
    }
}

/// Encodes a linear sRGB channel with the sRGB transfer.
fn encode_srgb(value: f64) -> f64 {
    if value.abs() <= 0.0031308 {
        12.92 * value
    } else {
        value.signum() * (1.055 * value.abs().powf(1.0 / 2.4) - 0.055)
    }
}

/// Decodes an a98-rgb channel, whose transfer is a pure power.
fn decode_a98(value: f64) -> f64 {
    value.signum() * value.abs().powf(563.0 / 256.0)
}

/// Encodes a linear a98-rgb channel.
fn encode_a98(value: f64) -> f64 {
    value.signum() * value.abs().powf(256.0 / 563.0)
}

/// Decodes a rec2020 channel.
fn decode_rec2020(value: f64) -> f64 {
    const ALPHA: f64 = 1.099_296_826_809_44;
    const BETA: f64 = 0.018_053_968_510_807;
    if value.abs() < BETA * 4.5 {
        value / 4.5
    } else {
        value.signum() * ((value.abs() + ALPHA - 1.0) / ALPHA).powf(1.0 / 0.45)
    }
}

/// Encodes a linear rec2020 channel.
fn encode_rec2020(value: f64) -> f64 {
    const ALPHA: f64 = 1.099_296_826_809_44;
    const BETA: f64 = 0.018_053_968_510_807;
    if value.abs() > BETA {
        value.signum() * (ALPHA * value.abs().powf(0.45) - (ALPHA - 1.0))
    } else {
        4.5 * value
    }
}

/// Decodes a ProPhoto RGB channel.
fn decode_prophoto(value: f64) -> f64 {
    if value.abs() <= 16.0 / 512.0 {
        value / 16.0
    } else {
        value.signum() * value.abs().powf(1.8)
    }
}

/// Encodes a linear ProPhoto RGB channel.
fn encode_prophoto(value: f64) -> f64 {
    if value.abs() >= 1.0 / 512.0 {
        value.signum() * value.abs().powf(1.0 / 1.8)
    } else {
        16.0 * value
    }
}

/// Converts XYZ relative to D50 into CIELAB with the D50 whitepoint.
fn xyz50_to_lab(xyz: [f64; 3]) -> [f64; 3] {
    const EPSILON: f64 = 216.0 / 24389.0;
    const KAPPA: f64 = 24389.0 / 27.0;
    let scaled = [
        xyz[0] / WHITE_D50[0],
        xyz[1] / WHITE_D50[1],
        xyz[2] / WHITE_D50[2],
    ];
    let f = scaled.map(|value| {
        if value > EPSILON {
            value.cbrt()
        } else {
            (KAPPA * value + 16.0) / 116.0
        }
    });
    [
        116.0 * f[1] - 16.0,
        500.0 * (f[0] - f[1]),
        200.0 * (f[1] - f[2]),
    ]
}

/// Converts CIELAB with the D50 whitepoint into XYZ relative to D50.
fn lab_to_xyz50(lab: [f64; 3]) -> [f64; 3] {
    const EPSILON: f64 = 216.0 / 24389.0;
    const KAPPA: f64 = 24389.0 / 27.0;
    let f1 = (lab[0] + 16.0) / 116.0;
    let f0 = f1 + lab[1] / 500.0;
    let f2 = f1 - lab[2] / 200.0;
    let x = if f0.powi(3) > EPSILON {
        f0.powi(3)
    } else {
        (116.0 * f0 - 16.0) / KAPPA
    };
    let y = if lab[0] > KAPPA * EPSILON {
        f1.powi(3)
    } else {
        lab[0] / KAPPA
    };
    let z = if f2.powi(3) > EPSILON {
        f2.powi(3)
    } else {
        (116.0 * f2 - 16.0) / KAPPA
    };
    [x * WHITE_D50[0], y * WHITE_D50[1], z * WHITE_D50[2]]
}

/// Converts CIELAB into CIELCH.
fn lab_to_lch(lab: [f64; 3]) -> [f64; 3] {
    let chroma = lab[1].hypot(lab[2]);
    let hue = if chroma == 0.0 {
        0.0
    } else {
        lab[2].atan2(lab[1]).to_degrees().rem_euclid(360.0)
    };
    [lab[0], chroma, hue]
}

/// Converts CIELCH into CIELAB.
fn lch_to_lab(lch: [f64; 3]) -> [f64; 3] {
    let radians = lch[2].to_radians();
    [lch[0], lch[1] * radians.cos(), lch[1] * radians.sin()]
}

/// Converts XYZ relative to D65 into OKLab.
fn xyz_to_oklab(xyz: [f64; 3]) -> [f64; 3] {
    const XYZ_TO_LMS: Matrix = [
        [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
        [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
        [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
    ];
    const LMS_TO_OKLAB: Matrix = [
        [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
        [1.9779985324311684, -2.42859224204858, 0.450593709617411],
        [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
    ];
    let lms = mul(XYZ_TO_LMS, xyz).map(f64::cbrt);
    mul(LMS_TO_OKLAB, lms)
}

/// Converts OKLab into XYZ relative to D65.
fn oklab_to_xyz(lab: [f64; 3]) -> [f64; 3] {
    const OKLAB_TO_LMS: Matrix = [
        [1.0, 0.3963377773761749, 0.2158037573099136],
        [1.0, -0.1055613458156586, -0.0638541728258133],
        [1.0, -0.0894841775298119, -1.2914855480194092],
    ];
    const LMS_TO_XYZ: Matrix = [
        [1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
        [-0.0405757452148008, 1.112286803280317, -0.0717110580655164],
        [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
    ];
    let lms = mul(OKLAB_TO_LMS, lab).map(|value| value.powi(3));
    mul(LMS_TO_XYZ, lms)
}

/// Converts sRGB from 0 to 1 into HSL, with saturation and lightness in 0 to 100.
fn rgb_to_hsl(rgb: [f64; 3]) -> [f64; 3] {
    let [red, green, blue] = rgb;
    let high = red.max(green).max(blue);
    let low = red.min(green).min(blue);
    let delta = high - low;
    let lightness = (high + low) / 2.0;
    let hue = if delta == 0.0 {
        0.0
    } else if high == red {
        ((green - blue) / delta).rem_euclid(6.0) * 60.0
    } else if high == green {
        ((blue - red) / delta + 2.0) * 60.0
    } else {
        ((red - green) / delta + 4.0) * 60.0
    };
    let saturation = if delta == 0.0 {
        0.0
    } else {
        delta / (1.0 - (2.0 * lightness - 1.0).abs())
    };
    [hue, saturation * 100.0, lightness * 100.0]
}

/// Converts HSL, with hue in degrees and saturation and lightness in 0 to 100,
/// into sRGB from 0 to 1.
fn hsl_to_rgb(hsl: [f64; 3]) -> [f64; 3] {
    let hue = hsl[0].rem_euclid(360.0);
    let saturation = hsl[1].clamp(0.0, 100.0) / 100.0;
    let lightness = hsl[2].clamp(0.0, 100.0) / 100.0;
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let sector = hue / 60.0;
    let second = chroma * (1.0 - (sector.rem_euclid(2.0) - 1.0).abs());
    let (red, green, blue) = match sector as u32 {
        0 => (chroma, second, 0.0),
        1 => (second, chroma, 0.0),
        2 => (0.0, chroma, second),
        3 => (0.0, second, chroma),
        4 => (second, 0.0, chroma),
        _ => (chroma, 0.0, second),
    };
    let base = lightness - chroma / 2.0;
    [red + base, green + base, blue + base]
}

/// Converts sRGB from 0 to 1 into HWB, with hue in degrees and whiteness and
/// blackness in 0 to 100.
fn rgb_to_hwb(rgb: [f64; 3]) -> [f64; 3] {
    let [red, green, blue] = rgb;
    let high = red.max(green).max(blue);
    let low = red.min(green).min(blue);
    let delta = high - low;
    let hue = if delta == 0.0 {
        0.0
    } else if high == red {
        ((green - blue) / delta).rem_euclid(6.0) * 60.0
    } else if high == green {
        ((blue - red) / delta + 2.0) * 60.0
    } else {
        ((red - green) / delta + 4.0) * 60.0
    };
    [hue, low * 100.0, (1.0 - high) * 100.0]
}

/// Converts HWB into sRGB from 0 to 1.
fn hwb_to_rgb(hwb: [f64; 3]) -> [f64; 3] {
    let hue = hwb[0].rem_euclid(360.0);
    let white = hwb[1].max(0.0) / 100.0;
    let black = hwb[2].max(0.0) / 100.0;
    if white + black >= 1.0 {
        let grey = white / (white + black);
        return [grey, grey, grey];
    }
    let pure = hsl_to_rgb([hue, 100.0, 50.0]);
    let factor = 1.0 - white - black;
    pure.map(|channel| channel * factor + white)
}
