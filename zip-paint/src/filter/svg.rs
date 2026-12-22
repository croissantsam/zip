//! Software rendering of SVG filter primitives for one shape layer.
//!
//! The input layer is painted alone on a transparent canvas, then each
//! primitive runs in order on buffers of the filter region. Colors are
//! straight-alpha floats from 0 to 1, and the result is composited back over
//! the page by the caller.

use crate::RgbaImage;
use zip_layout::{FilterOp, SvgShape};

/// Buffers before the first primitive result.
const INPUTS: usize = 5;

/// A straight-alpha float buffer over the filter region.
#[derive(Clone)]
struct Canvas {
    width: usize,
    height: usize,
    pixels: Vec<[f32; 4]>,
}

impl Canvas {
    fn empty(width: usize, height: usize) -> Self {
        Self {
            width,
            height,
            pixels: vec![[0.0; 4]; width * height],
        }
    }

    fn get(&self, x: i32, y: i32) -> [f32; 4] {
        if x < 0 || y < 0 || x as usize >= self.width || y as usize >= self.height {
            return [0.0; 4];
        }
        self.pixels[y as usize * self.width + x as usize]
    }

    fn set(&mut self, x: i32, y: i32, pixel: [f32; 4]) {
        if x < 0 || y < 0 || x as usize >= self.width || y as usize >= self.height {
            return;
        }
        self.pixels[y as usize * self.width + x as usize] = pixel;
    }
}

/// Applies the filter chain of a shape to its painted layer.
///
/// Returns the filtered layer in page coordinates, or `None` when the filter
/// region is empty.
pub(crate) fn apply(layer: &RgbaImage, shape: &SvgShape) -> Option<RgbaImage> {
    let region = shape.filter_region;
    let left = (region[0].floor() as i64).max(0) as i32;
    let top = (region[1].floor() as i64).max(0) as i32;
    let right = (region[2].ceil() as i64).min(i64::from(layer.width())) as i32;
    let bottom = (region[3].ceil() as i64).min(i64::from(layer.height())) as i32;
    if left >= right || top >= bottom {
        return None;
    }
    let width = (right - left) as usize;
    let height = (bottom - top) as usize;
    let local = |rect: [f32; 4]| -> [i32; 4] {
        let x0 = (rect[0].floor() as i32) - left;
        let y0 = (rect[1].floor() as i32) - top;
        let x1 = (rect[2].ceil() as i32) - left;
        let y1 = (rect[3].ceil() as i32) - top;
        [x0, y0, x1, y1]
    };
    let region_local = [0, 0, width as i32, height as i32];

    let mut source = Canvas::empty(width, height);
    for y in 0..height {
        for x in 0..width {
            if let Some(pixel) = layer.pixel((left + x as i32) as u32, (top + y as i32) as u32) {
                source.pixels[y * width + x] = [
                    f32::from(pixel[0]) / 255.0,
                    f32::from(pixel[1]) / 255.0,
                    f32::from(pixel[2]) / 255.0,
                    f32::from(pixel[3]) / 255.0,
                ];
            }
        }
    }
    let mut alpha_source = Canvas::empty(width, height);
    for (index, pixel) in source.pixels.iter().enumerate() {
        alpha_source.pixels[index] = [0.0, 0.0, 0.0, pixel[3]];
    }
    let fill_paint = solid_shape_color(shape, true);
    let stroke_paint = solid_shape_color(shape, false);
    let mut buffers: Vec<Canvas> = vec![
        source,
        alpha_source,
        Canvas {
            pixels: vec![fill_paint; width * height],
            ..Canvas::empty(width, height)
        },
        Canvas {
            pixels: vec![stroke_paint; width * height],
            ..Canvas::empty(width, height)
        },
        Canvas::empty(width, height),
    ];

    let linear = shape.filter_linear;
    let mut input_regions: Vec<[i32; 4]> = vec![region_local; INPUTS];
    for (index, op) in shape.filter_ops.iter().enumerate() {
        let subregion = shape
            .filter_subregions
            .get(index)
            .map_or(region_local, |rect| local(*rect));
        let output = match op {
            FilterOp::Flood { color } => flood(width, height, subregion, *color),
            FilterOp::Offset { input, dx, dy } => offset(
                &buffers[*input as usize],
                width,
                height,
                subregion,
                *dx,
                *dy,
            ),
            FilterOp::SvgBlur { input, sx, sy } => blur(
                &buffers[*input as usize],
                width,
                height,
                subregion,
                *sx,
                *sy,
            ),
            FilterOp::ColorMatrix { input, index } => {
                let matrix = shape
                    .filter_matrices
                    .get(*index as usize)
                    .copied()
                    .unwrap_or([
                        1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0,
                        0.0, 0.0, 0.0, 1.0, 0.0,
                    ]);
                color_matrix(
                    &buffers[*input as usize],
                    width,
                    height,
                    subregion,
                    &matrix,
                    linear,
                )
            }
            FilterOp::Composite {
                in1,
                in2,
                operator,
                k,
            } => composite(
                &buffers[*in1 as usize],
                &buffers[*in2 as usize],
                width,
                height,
                subregion,
                *operator,
                *k,
            ),
            FilterOp::Merge { inputs, count } => {
                let mut result = Canvas::empty(width, height);
                for slot in &inputs[..(*count as usize).min(8)] {
                    let source = &buffers[*slot as usize];
                    for y in subregion[1].max(0)..subregion[3].min(height as i32) {
                        for x in subregion[0].max(0)..subregion[2].min(width as i32) {
                            let pixel = source.get(x, y);
                            let under = result.get(x, y);
                            result.set(x, y, over(pixel, under));
                        }
                    }
                }
                result
            }
            FilterOp::Blend { in1, in2, mode } => blend(
                &buffers[*in1 as usize],
                &buffers[*in2 as usize],
                width,
                height,
                subregion,
                *mode,
            ),
            FilterOp::Morphology {
                input,
                dilate,
                rx,
                ry,
            } => morphology(
                &buffers[*input as usize],
                width,
                height,
                subregion,
                *dilate,
                *rx,
                *ry,
            ),
            FilterOp::Tile { input } => {
                let input_region = input_regions[*input as usize];
                tile(
                    &buffers[*input as usize],
                    width,
                    height,
                    subregion,
                    input_region,
                )
            }
            FilterOp::SvgDropShadow {
                input,
                dx,
                dy,
                sx,
                sy,
                color,
            } => svg_drop_shadow(
                &buffers[*input as usize],
                width,
                height,
                subregion,
                (*dx, *dy, *sx, *sy),
                *color,
            ),
            FilterOp::DisplacementMap {
                in1,
                in2,
                x_channel,
                y_channel,
                scale,
            } => displacement(
                &buffers[*in1 as usize],
                &buffers[*in2 as usize],
                width,
                height,
                subregion,
                (*x_channel, *y_channel, *scale),
            ),
            _ => Canvas::empty(width, height),
        };
        input_regions.push(subregion);
        buffers.push(output);
    }

    let result = buffers.last()?;
    let mut image = RgbaImage::new(layer.width(), layer.height())?;
    for y in 0..height {
        for x in 0..width {
            let pixel = result.pixels[y * width + x];
            if pixel[3] <= 0.0 && pixel[0] <= 0.0 && pixel[1] <= 0.0 && pixel[2] <= 0.0 {
                continue;
            }
            let byte = [
                (pixel[0].clamp(0.0, 1.0) * 255.0).round() as u8,
                (pixel[1].clamp(0.0, 1.0) * 255.0).round() as u8,
                (pixel[2].clamp(0.0, 1.0) * 255.0).round() as u8,
                (pixel[3].clamp(0.0, 1.0) * 255.0).round() as u8,
            ];
            if byte[3] == 0 {
                continue;
            }
            image.set_pixel((left + x as i32) as u32, (top + y as i32) as u32, byte);
        }
    }
    Some(image)
}

/// Returns the solid paint of one shape, used by `FillPaint` and `StrokePaint`.
fn solid_shape_color(shape: &SvgShape, fill: bool) -> [f32; 4] {
    let color = if fill {
        shape
            .fill
            .or_else(|| {
                shape
                    .fill_gradient
                    .as_ref()
                    .and_then(|g| g.stops.first().map(|s| s.color))
            })
            .or_else(|| {
                shape
                    .fill_pattern
                    .as_ref()
                    .and_then(|p| p.rects.first().map(|r| r.color))
            })
    } else {
        shape.stroke
    };
    color.map_or([0.0; 4], |color| {
        [
            f32::from(color[0]) / 255.0,
            f32::from(color[1]) / 255.0,
            f32::from(color[2]) / 255.0,
            f32::from(color[3]) / 255.0,
        ]
    })
}

/// Clips one primitive rectangle to a canvas.
fn clamp_rect(rect: [i32; 4], width: usize, height: usize) -> [i32; 4] {
    [
        rect[0].max(0),
        rect[1].max(0),
        rect[2].min(width as i32),
        rect[3].min(height as i32),
    ]
}

/// Fills the subregion with one straight-alpha color.
fn flood(width: usize, height: usize, subregion: [i32; 4], color: [u8; 4]) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    let pixel = [
        f32::from(color[0]) / 255.0,
        f32::from(color[1]) / 255.0,
        f32::from(color[2]) / 255.0,
        f32::from(color[3]) / 255.0,
    ];
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            out.set(x, y, pixel);
        }
    }
    out
}

/// Shifts its input by an offset inside the subregion.
fn offset(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    dx: f32,
    dy: f32,
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    let shift_x = dx.round() as i32;
    let shift_y = dy.round() as i32;
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            out.set(x, y, source.get(x - shift_x, y - shift_y));
        }
    }
    out
}

/// Applies one 4x5 color matrix, optionally in linearRGB.
fn color_matrix(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    matrix: &[f32; 20],
    linear: bool,
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let pixel = source.get(x, y);
            if pixel[3] <= 0.0 {
                continue;
            }
            let input = [
                if linear {
                    to_linear(pixel[0])
                } else {
                    pixel[0]
                },
                if linear {
                    to_linear(pixel[1])
                } else {
                    pixel[1]
                },
                if linear {
                    to_linear(pixel[2])
                } else {
                    pixel[2]
                },
                pixel[3],
            ];
            let mut color = [0.0_f32; 4];
            for (row, value) in color.iter_mut().enumerate() {
                let base = row * 5;
                *value = matrix[base] * input[0]
                    + matrix[base + 1] * input[1]
                    + matrix[base + 2] * input[2]
                    + matrix[base + 3] * input[3]
                    + matrix[base + 4];
                *value = value.clamp(0.0, 1.0);
            }
            if linear {
                color[0] = from_linear(color[0]);
                color[1] = from_linear(color[1]);
                color[2] = from_linear(color[2]);
            }
            out.set(x, y, color);
        }
    }
    out
}

fn to_linear(value: f32) -> f32 {
    if value <= 0.04045 {
        value / 12.92
    } else {
        ((value + 0.055) / 1.055).powf(2.4)
    }
}

fn from_linear(value: f32) -> f32 {
    if value <= 0.003_130_8 {
        12.92 * value
    } else {
        1.055 * value.powf(1.0 / 2.4) - 0.055
    }
}

/// Combines two inputs with one `feComposite` operator.
fn composite(
    first: &Canvas,
    second: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    operator: u8,
    k: [f32; 4],
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let a = first.get(x, y);
            let b = second.get(x, y);
            let pixel = if operator == 5 {
                let premult = |p: [f32; 4]| [p[0] * p[3], p[1] * p[3], p[2] * p[3], p[3]];
                let pa = premult(a);
                let pb = premult(b);
                let mut result = [0.0_f32; 4];
                for channel in 0..4 {
                    result[channel] = (k[0] * pa[channel] * pb[channel]
                        + k[1] * pa[channel]
                        + k[2] * pb[channel]
                        + k[3])
                        .clamp(0.0, 1.0);
                }
                unpremultiply(result)
            } else {
                composite_pixel(a, b, operator)
            };
            out.set(x, y, pixel);
        }
    }
    out
}

/// Applies a Porter-Duff `feComposite` operator to two straight pixels.
fn composite_pixel(a: [f32; 4], b: [f32; 4], operator: u8) -> [f32; 4] {
    let pa = [a[0] * a[3], a[1] * a[3], a[2] * a[3], a[3]];
    let pb = [b[0] * b[3], b[1] * b[3], b[2] * b[3], b[3]];
    let (aa, ab) = (pa[3], pb[3]);
    let mut result = [0.0_f32; 4];
    for channel in 0..4 {
        result[channel] = match operator {
            1 => pa[channel] * ab,
            2 => pa[channel] * (1.0 - ab),
            3 => pa[channel] * ab + pb[channel] * (1.0 - aa),
            4 => pa[channel] * (1.0 - ab) + pb[channel] * (1.0 - aa),
            _ => pa[channel] + pb[channel] * (1.0 - aa),
        };
    }
    unpremultiply(result)
}

/// Converts a premultiplied pixel to straight alpha.
fn unpremultiply(pixel: [f32; 4]) -> [f32; 4] {
    if pixel[3] <= 1.0e-6 {
        return [0.0; 4];
    }
    [
        (pixel[0] / pixel[3]).clamp(0.0, 1.0),
        (pixel[1] / pixel[3]).clamp(0.0, 1.0),
        (pixel[2] / pixel[3]).clamp(0.0, 1.0),
        pixel[3].clamp(0.0, 1.0),
    ]
}

/// Composites one straight pixel over another.
fn over(source: [f32; 4], backdrop: [f32; 4]) -> [f32; 4] {
    let sa = source[3].clamp(0.0, 1.0);
    if sa >= 1.0 {
        return source;
    }
    let ba = backdrop[3].clamp(0.0, 1.0);
    let out_alpha = sa + ba * (1.0 - sa);
    if out_alpha <= 1.0e-6 {
        return [0.0; 4];
    }
    let mut result = [0.0_f32; 4];
    for channel in 0..3 {
        result[channel] = ((source[channel] * sa + backdrop[channel] * ba * (1.0 - sa))
            / out_alpha)
            .clamp(0.0, 1.0);
    }
    result[3] = out_alpha;
    result
}

/// Blends two inputs with one `feBlend` mode.
fn blend(
    first: &Canvas,
    second: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    mode: u8,
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let source = first.get(x, y);
            let backdrop = second.get(x, y);
            let blended = blend_pixel(source, backdrop, mode);
            let composite = over(source, backdrop);
            out.set(
                x,
                y,
                [
                    if source[3] > 0.0 && backdrop[3] > 0.0 {
                        blended[0]
                    } else {
                        composite[0]
                    },
                    if source[3] > 0.0 && backdrop[3] > 0.0 {
                        blended[1]
                    } else {
                        composite[1]
                    },
                    if source[3] > 0.0 && backdrop[3] > 0.0 {
                        blended[2]
                    } else {
                        composite[2]
                    },
                    composite[3],
                ],
            );
        }
    }
    out
}

/// Blends two straight pixels in place with one separable blend mode.
fn blend_pixel(source: [f32; 4], backdrop: [f32; 4], mode: u8) -> [f32; 4] {
    let function = |b: f32, s: f32| -> f32 {
        match mode {
            1 => b * s,
            2 => b + s - b * s,
            3 => b.min(s),
            4 => b.max(s),
            5 => {
                if b <= 0.5 {
                    2.0 * b * s
                } else {
                    1.0 - 2.0 * (1.0 - b) * (1.0 - s)
                }
            }
            6 => {
                if b <= 0.0 {
                    0.0
                } else if s >= 1.0 {
                    1.0
                } else {
                    (b / (1.0 - s)).min(1.0)
                }
            }
            7 => {
                if b >= 1.0 {
                    1.0
                } else if s <= 0.0 {
                    0.0
                } else {
                    1.0 - ((1.0 - b) / s).min(1.0)
                }
            }
            8 => {
                if s <= 0.5 {
                    2.0 * b * s
                } else {
                    1.0 - 2.0 * (1.0 - b) * (1.0 - s)
                }
            }
            9 => {
                if s <= 0.5 {
                    b - (1.0 - 2.0 * s) * b * (1.0 - b)
                } else {
                    let d = if b <= 0.25 {
                        ((16.0 * b - 12.0) * b + 4.0) * b
                    } else {
                        b.sqrt()
                    };
                    b + (2.0 * s - 1.0) * (d - b)
                }
            }
            10 => (b - s).abs(),
            11 => b + s - 2.0 * b * s,
            _ => s,
        }
    };
    let sa = source[3].clamp(0.0, 1.0);
    let ba = backdrop[3].clamp(0.0, 1.0);
    let out_alpha = sa + ba * (1.0 - sa);
    if out_alpha <= 1.0e-6 {
        return [0.0; 4];
    }
    let mut result = [0.0_f32; 4];
    for channel in 0..3 {
        let blended = function(backdrop[channel], source[channel]);
        result[channel] =
            (((1.0 - ba) * source[channel] + (1.0 - sa) * backdrop[channel] + sa * ba * blended)
                / out_alpha)
                .clamp(0.0, 1.0);
    }
    result[3] = out_alpha;
    result
}

/// Blurs one canvas with two box radii.
fn blur(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    sx: f32,
    sy: f32,
) -> Canvas {
    // Only pixels inside the input are blurred; the rest starts transparent.
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            out.set(x, y, source.get(x, y));
        }
    }
    let box_r = |sigma: f32| -> usize {
        if !sigma.is_finite() || sigma <= 0.0 {
            0
        } else {
            let wanted = (sigma * sigma + 0.25).sqrt() - 0.5;
            wanted.round().clamp(1.0, 200.0) as usize
        }
    };
    let rx = box_r(sx);
    let ry = box_r(sy);
    if rx == 0 && ry == 0 {
        return out;
    }
    let mut premult = vec![[0.0_f32; 4]; width * height];
    for (index, pixel) in out.pixels.iter().enumerate() {
        premult[index] = [
            pixel[0] * pixel[3],
            pixel[1] * pixel[3],
            pixel[2] * pixel[3],
            pixel[3],
        ];
    }
    for _ in 0..3 {
        if rx > 0 {
            box_horizontal(&mut premult, width, height, rx);
        }
        if ry > 0 {
            box_vertical(&mut premult, width, height, ry);
        }
    }
    for (index, pixel) in premult.iter().enumerate() {
        out.pixels[index] = unpremultiply(*pixel);
    }
    out
}

fn box_horizontal(pixels: &mut [[f32; 4]], width: usize, height: usize, radius: usize) {
    let mut line = vec![[0.0_f32; 4]; width];
    for row in 0..height {
        line.copy_from_slice(&pixels[row * width..(row + 1) * width]);
        let mut sum = [0.0_f32; 4];
        for offset in 0..=2 * radius {
            let index = offset.saturating_sub(radius).min(width - 1);
            for channel in 0..4 {
                sum[channel] += line[index][channel];
            }
        }
        let count = (2 * radius + 1) as f32;
        for column in 0..width {
            for channel in 0..4 {
                pixels[row * width + column][channel] = sum[channel] / count;
            }
            let leaving = column.saturating_sub(radius).min(width - 1);
            let entering = (column + radius + 1).min(width - 1);
            for channel in 0..4 {
                sum[channel] += line[entering][channel] - line[leaving][channel];
            }
        }
    }
}

fn box_vertical(pixels: &mut [[f32; 4]], width: usize, height: usize, radius: usize) {
    let mut column = vec![[0.0_f32; 4]; height];
    for x in 0..width {
        for row in 0..height {
            column[row] = pixels[row * width + x];
        }
        let mut sum = [0.0_f32; 4];
        for offset in 0..=2 * radius {
            let index = offset.saturating_sub(radius).min(height - 1);
            for channel in 0..4 {
                sum[channel] += column[index][channel];
            }
        }
        let count = (2 * radius + 1) as f32;
        for row in 0..height {
            for channel in 0..4 {
                pixels[row * width + x][channel] = sum[channel] / count;
            }
            let leaving = row.saturating_sub(radius).min(height - 1);
            let entering = (row + radius + 1).min(height - 1);
            for channel in 0..4 {
                sum[channel] += column[entering][channel] - column[leaving][channel];
            }
        }
    }
}

/// Dilates or erodes its input with a rectangular window.
#[allow(clippy::too_many_arguments)]
fn morphology(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    dilate: bool,
    rx: f32,
    ry: f32,
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    let rx = if rx.is_finite() {
        rx.max(0.0).ceil() as i32
    } else {
        0
    };
    let ry = if ry.is_finite() {
        ry.max(0.0).ceil() as i32
    } else {
        0
    };
    let mut input = vec![[0.0_f32; 4]; width * height];
    for y in 0..height as i32 {
        for x in 0..width as i32 {
            let pixel = source.get(x, y);
            input[y as usize * width + x as usize] = [
                pixel[0] * pixel[3],
                pixel[1] * pixel[3],
                pixel[2] * pixel[3],
                pixel[3],
            ];
        }
    }
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let mut chosen = if dilate { [0.0_f32; 4] } else { [1.0_f32; 4] };
            for dy in -ry..=ry {
                for dx in -rx..=rx {
                    let px = x + dx;
                    let py = y + dy;
                    let value = if px < 0 || py < 0 || px as usize >= width || py as usize >= height
                    {
                        [0.0; 4]
                    } else {
                        input[py as usize * width + px as usize]
                    };
                    for channel in 0..4 {
                        if dilate {
                            chosen[channel] = chosen[channel].max(value[channel]);
                        } else {
                            chosen[channel] = chosen[channel].min(value[channel]);
                        }
                    }
                }
            }
            out.set(x, y, unpremultiply(chosen));
        }
    }
    out
}

/// Tiles the input subregion across the output subregion.
fn tile(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    input_region: [i32; 4],
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    let tile_width = input_region[2] - input_region[0];
    let tile_height = input_region[3] - input_region[1];
    if tile_width <= 0 || tile_height <= 0 {
        return out;
    }
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let tx = input_region[0] + (x - input_region[0]).rem_euclid(tile_width);
            let ty = input_region[1] + (y - input_region[1]).rem_euclid(tile_height);
            out.set(x, y, source.get(tx, ty));
        }
    }
    out
}

/// Draws a blurred drop shadow behind its input.
fn svg_drop_shadow(
    source: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    (dx, dy, sx, sy): (f32, f32, f32, f32),
    color: [u8; 4],
) -> Canvas {
    let mut alpha = Canvas::empty(width, height);
    for y in 0..height {
        for x in 0..width {
            let pixel = source.get(x as i32, y as i32);
            alpha.set(x as i32, y as i32, [0.0, 0.0, 0.0, pixel[3]]);
        }
    }
    let blurred = blur(
        &alpha,
        width,
        height,
        [0, 0, width as i32, height as i32],
        sx,
        sy,
    );
    let shift_x = dx.round() as i32;
    let shift_y = dy.round() as i32;
    let shadow_color = [
        f32::from(color[0]) / 255.0,
        f32::from(color[1]) / 255.0,
        f32::from(color[2]) / 255.0,
        f32::from(color[3]) / 255.0,
    ];
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let shadow_alpha = blurred.get(x - shift_x, y - shift_y)[3] * shadow_color[3];
            let shadow = [
                shadow_color[0],
                shadow_color[1],
                shadow_color[2],
                shadow_alpha,
            ];
            let foreground = source.get(x, y);
            out.set(x, y, over(foreground, shadow));
        }
    }
    out
}

/// Displaces the pixels of the first input by the channels of the second.
#[allow(clippy::too_many_arguments)]
fn displacement(
    first: &Canvas,
    second: &Canvas,
    width: usize,
    height: usize,
    subregion: [i32; 4],
    (x_channel, y_channel, scale): (u8, u8, f32),
) -> Canvas {
    let mut out = Canvas::empty(width, height);
    let rect = clamp_rect(subregion, width, height);
    for y in rect[1]..rect[3] {
        for x in rect[0]..rect[2] {
            let map = second.get(x, y);
            let channel = |selector: u8| -> f32 {
                if selector >= 3 {
                    map[3]
                } else if map[3] <= 0.0 {
                    0.0
                } else {
                    map[selector as usize]
                }
            };
            let dx = scale * (channel(x_channel) - 0.5);
            let dy = scale * (channel(y_channel) - 0.5);
            let sx = x as f32 + dx;
            let sy = y as f32 + dy;
            // Bilinear sampling of the source.
            let x0 = sx.floor() as i32;
            let y0 = sy.floor() as i32;
            let fx = sx - x0 as f32;
            let fy = sy - y0 as f32;
            let mut color = [0.0_f32; 4];
            let corners = [
                (first.get(x0, y0), (1.0 - fx) * (1.0 - fy)),
                (first.get(x0 + 1, y0), fx * (1.0 - fy)),
                (first.get(x0, y0 + 1), (1.0 - fx) * fy),
                (first.get(x0 + 1, y0 + 1), fx * fy),
            ];
            let mut alpha = 0.0_f32;
            for (pixel, weight) in corners {
                alpha += pixel[3] * weight;
            }
            if alpha <= 1.0e-6 {
                continue;
            }
            for (pixel, weight) in corners {
                for (c, slot) in color.iter_mut().enumerate().take(3) {
                    *slot += pixel[c] * pixel[3] * weight;
                }
            }
            for slot in color.iter_mut().take(3) {
                *slot = (*slot / alpha).clamp(0.0, 1.0);
            }
            color[3] = alpha.clamp(0.0, 1.0);
            out.set(x, y, color);
        }
    }
    out
}
