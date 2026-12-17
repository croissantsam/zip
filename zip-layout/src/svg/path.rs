//! Path data reader for SVG layout.
//!
//! The reader flattens every curve and arc into straight segments. Each `M` or
//! `m` starts one subpath, and `Z` or `z` repeats the first point at the end so
//! the stroke closes the outline.

/// One subpath of straight segments, with whether it ended in a close command.
pub(crate) struct Subpath {
    /// Points of the subpath. A closed subpath ends on its first point.
    pub points: Vec<[f32; 2]>,
    /// True when the subpath ended in `Z` or `z`.
    pub closed: bool,
}

/// Parses one `d` attribute into subpaths of straight segments.
pub(crate) fn parse_path(data: &str) -> Vec<Subpath> {
    let mut reader = Reader {
        bytes: data.as_bytes(),
        pos: 0,
        current: [0.0, 0.0],
        start: [0.0, 0.0],
        last_cubic: None,
        last_quad: None,
        subpaths: Vec::new(),
        active: None,
    };
    reader.run();
    reader.subpaths
}

struct Reader<'a> {
    bytes: &'a [u8],
    pos: usize,
    current: [f32; 2],
    start: [f32; 2],
    last_cubic: Option<[f32; 2]>,
    last_quad: Option<[f32; 2]>,
    subpaths: Vec<Subpath>,
    active: Option<Vec<[f32; 2]>>,
}

impl Reader<'_> {
    fn run(&mut self) {
        let mut command = None;
        loop {
            self.skip_separators();
            if self.pos >= self.bytes.len() {
                break;
            }
            let byte = self.bytes[self.pos];
            if byte.is_ascii_alphabetic() {
                command = Some(byte);
                self.pos += 1;
            } else if command.is_none() {
                break;
            }
            let Some(active) = command else {
                break;
            };
            match active {
                b'M' | b'm' => {
                    if !self.finish_subpath() {
                        break;
                    }
                    let Some(x) = self.number() else {
                        break;
                    };
                    let Some(y) = self.number() else {
                        break;
                    };
                    let point = if active == b'm' {
                        [self.current[0] + x, self.current[1] + y]
                    } else {
                        [x, y]
                    };
                    self.current = point;
                    self.start = point;
                    self.active = Some(vec![point]);
                    command = Some(if active == b'm' { b'l' } else { b'L' });
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'Z' | b'z' => {
                    if let Some(mut points) = self.active.take() {
                        if points.last() != Some(&self.start) {
                            points.push(self.start);
                        }
                        self.subpaths.push(Subpath {
                            points,
                            closed: true,
                        });
                    }
                    self.current = self.start;
                    command = None;
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'L' | b'l' => {
                    let Some(x) = self.number() else {
                        break;
                    };
                    let Some(y) = self.number() else {
                        break;
                    };
                    let point = if active == b'l' {
                        [self.current[0] + x, self.current[1] + y]
                    } else {
                        [x, y]
                    };
                    self.line_to(point);
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'H' | b'h' => {
                    let Some(x) = self.number() else {
                        break;
                    };
                    let point = if active == b'h' {
                        [self.current[0] + x, self.current[1]]
                    } else {
                        [x, self.current[1]]
                    };
                    self.line_to(point);
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'V' | b'v' => {
                    let Some(y) = self.number() else {
                        break;
                    };
                    let point = if active == b'v' {
                        [self.current[0], self.current[1] + y]
                    } else {
                        [self.current[0], y]
                    };
                    self.line_to(point);
                    self.last_cubic = None;
                    self.last_quad = None;
                }
                b'C' | b'c' => {
                    let Some(first) = self.pair(active == b'c') else {
                        break;
                    };
                    let Some(second) = self.pair(active == b'c') else {
                        break;
                    };
                    let Some(end) = self.pair(active == b'c') else {
                        break;
                    };
                    self.cubic_to(first, second, end);
                }
                b'S' | b's' => {
                    let Some(second) = self.pair(active == b's') else {
                        break;
                    };
                    let Some(end) = self.pair(active == b's') else {
                        break;
                    };
                    let first = self.last_cubic.unwrap_or(self.current);
                    self.cubic_to(first, second, end);
                }
                b'Q' | b'q' => {
                    let Some(control) = self.pair(active == b'q') else {
                        break;
                    };
                    let Some(end) = self.pair(active == b'q') else {
                        break;
                    };
                    self.quad_to(control, end);
                }
                b'T' | b't' => {
                    let Some(end) = self.pair(active == b't') else {
                        break;
                    };
                    let control = self.last_quad.unwrap_or(self.current);
                    self.quad_to(control, end);
                }
                b'A' | b'a' => {
                    let Some(rx) = self.number() else {
                        break;
                    };
                    let Some(ry) = self.number() else {
                        break;
                    };
                    let Some(rotation) = self.number() else {
                        break;
                    };
                    let Some(large) = self.flag() else {
                        break;
                    };
                    let Some(sweep) = self.flag() else {
                        break;
                    };
                    let Some(end) = self.pair(active == b'a') else {
                        break;
                    };
                    self.arc_to(rx, ry, rotation, large, sweep, end);
                }
                _ => break,
            }
        }
        self.finish_subpath();
    }

    fn finish_subpath(&mut self) -> bool {
        if let Some(points) = self.active.take() {
            if points.len() > 1 {
                self.subpaths.push(Subpath {
                    points,
                    closed: false,
                });
                self.active = Some(Vec::new());
            } else {
                self.active = Some(points);
            }
        }
        true
    }

    fn line_to(&mut self, point: [f32; 2]) {
        if self.active.is_none() {
            self.active = Some(vec![self.current]);
        }
        if let Some(points) = self.active.as_mut() {
            points.push(point);
        }
        self.current = point;
    }

    fn cubic_to(&mut self, first: [f32; 2], second: [f32; 2], end: [f32; 2]) {
        let start = self.current;
        for step in 1..=24 {
            let t = step as f32 / 24.0;
            let inverse = 1.0 - t;
            let x = inverse * inverse * inverse * start[0]
                + 3.0 * inverse * inverse * t * first[0]
                + 3.0 * inverse * t * t * second[0]
                + t * t * t * end[0];
            let y = inverse * inverse * inverse * start[1]
                + 3.0 * inverse * inverse * t * first[1]
                + 3.0 * inverse * t * t * second[1]
                + t * t * t * end[1];
            self.line_to([x, y]);
        }
        let reflected = [2.0 * end[0] - second[0], 2.0 * end[1] - second[1]];
        self.last_cubic = Some(reflected);
        self.last_quad = None;
    }

    fn quad_to(&mut self, control: [f32; 2], end: [f32; 2]) {
        let start = self.current;
        for step in 1..=20 {
            let t = step as f32 / 20.0;
            let inverse = 1.0 - t;
            let x = inverse * inverse * start[0] + 2.0 * inverse * t * control[0] + t * t * end[0];
            let y = inverse * inverse * start[1] + 2.0 * inverse * t * control[1] + t * t * end[1];
            self.line_to([x, y]);
        }
        let reflected = [2.0 * end[0] - control[0], 2.0 * end[1] - control[1]];
        self.last_quad = Some(reflected);
        self.last_cubic = None;
    }

    #[allow(clippy::too_many_arguments)]
    fn arc_to(&mut self, rx: f32, ry: f32, rotation: f32, large: bool, sweep: bool, end: [f32; 2]) {
        let start = self.current;
        self.last_cubic = None;
        self.last_quad = None;
        if (start[0] - end[0]).abs() < f32::EPSILON && (start[1] - end[1]).abs() < f32::EPSILON {
            return;
        }
        let mut rx = rx.abs();
        let mut ry = ry.abs();
        if rx < f32::EPSILON || ry < f32::EPSILON {
            self.line_to(end);
            return;
        }
        let angle = rotation.to_radians();
        let cos = angle.cos();
        let sin = angle.sin();
        let dx = (start[0] - end[0]) / 2.0;
        let dy = (start[1] - end[1]) / 2.0;
        let x1 = cos * dx + sin * dy;
        let y1 = -sin * dx + cos * dy;
        let lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
        if lambda > 1.0 {
            let factor = lambda.sqrt();
            rx *= factor;
            ry *= factor;
        }
        let numerator = (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1).max(0.0);
        let denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
        let coefficient = if denominator == 0.0 {
            0.0
        } else {
            (numerator / denominator).sqrt()
        };
        let coefficient = if large == sweep {
            -coefficient
        } else {
            coefficient
        };
        let cx1 = coefficient * (rx * y1 / ry);
        let cy1 = coefficient * (-ry * x1 / rx);
        let cx = cos * cx1 - sin * cy1 + (start[0] + end[0]) / 2.0;
        let cy = sin * cx1 + cos * cy1 + (start[1] + end[1]) / 2.0;
        let ux = (x1 - cx1) / rx;
        let uy = (y1 - cy1) / ry;
        let vx = (-x1 - cx1) / rx;
        let vy = (-y1 - cy1) / ry;
        let start_angle = uy.atan2(ux);
        let mut delta = (ux * vy - uy * vx).atan2(ux * vx + uy * vy);
        if !sweep && delta > 0.0 {
            delta -= std::f32::consts::TAU;
        } else if sweep && delta < 0.0 {
            delta += std::f32::consts::TAU;
        }
        let segments = 64;
        for step in 1..=segments {
            let t = start_angle + delta * step as f32 / segments as f32;
            let px = rx * t.cos();
            let py = ry * t.sin();
            let x = cos * px - sin * py + cx;
            let y = sin * px + cos * py + cy;
            self.line_to([x, y]);
        }
        self.current = end;
    }

    fn pair(&mut self, relative: bool) -> Option<[f32; 2]> {
        let x = self.number()?;
        let y = self.number()?;
        Some(if relative {
            [self.current[0] + x, self.current[1] + y]
        } else {
            [x, y]
        })
    }

    fn skip_separators(&mut self) {
        while self.pos < self.bytes.len()
            && (self.bytes[self.pos].is_ascii_whitespace() || self.bytes[self.pos] == b',')
        {
            self.pos += 1;
        }
    }

    fn number(&mut self) -> Option<f32> {
        self.skip_separators();
        let start = self.pos;
        if self
            .bytes
            .get(self.pos)
            .is_some_and(|byte| *byte == b'+' || *byte == b'-')
        {
            self.pos += 1;
        }
        while self
            .bytes
            .get(self.pos)
            .is_some_and(|byte| byte.is_ascii_digit() || *byte == b'.')
        {
            self.pos += 1;
        }
        if self
            .bytes
            .get(self.pos)
            .is_some_and(|byte| matches!(byte, b'e' | b'E'))
        {
            let exponent = self.pos;
            self.pos += 1;
            if self
                .bytes
                .get(self.pos)
                .is_some_and(|byte| *byte == b'+' || *byte == b'-')
            {
                self.pos += 1;
            }
            let digits = self.pos;
            while self.bytes.get(self.pos).is_some_and(u8::is_ascii_digit) {
                self.pos += 1;
            }
            if digits == self.pos {
                self.pos = exponent;
            }
        }
        if self.pos == start {
            return None;
        }
        let text = std::str::from_utf8(&self.bytes[start..self.pos]).ok()?;
        let value = text.parse::<f32>().ok()?;
        Some(value)
    }

    fn flag(&mut self) -> Option<bool> {
        self.skip_separators();
        let byte = *self.bytes.get(self.pos)?;
        match byte {
            b'0' => {
                self.pos += 1;
                Some(false)
            }
            b'1' => {
                self.pos += 1;
                Some(true)
            }
            _ => None,
        }
    }
}
