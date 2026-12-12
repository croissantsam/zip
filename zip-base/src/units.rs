//! Finite units used across engine boundaries.

use std::fmt;

/// A length in CSS pixels.
///
/// Values are always finite. Construct with [`CssPx::new`] to validate input.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub struct CssPx(f32);

impl CssPx {
    /// Zero CSS pixels.
    pub const ZERO: Self = Self(0.0);

    /// Creates a CSS pixel value.
    ///
    /// Returns `None` for NaN and infinities.
    pub fn new(value: f32) -> Option<Self> {
        if value.is_finite() {
            Some(Self(value))
        } else {
            None
        }
    }

    /// Returns the raw value.
    pub const fn get(self) -> f32 {
        self.0
    }
}

impl Default for CssPx {
    fn default() -> Self {
        Self::ZERO
    }
}

/// A length in device pixels.
///
/// Values are always finite. Construct with [`DevicePx::new`] to validate
/// input.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub struct DevicePx(f32);

impl DevicePx {
    /// Zero device pixels.
    pub const ZERO: Self = Self(0.0);

    /// Creates a device pixel value.
    ///
    /// Returns `None` for NaN and infinities.
    pub fn new(value: f32) -> Option<Self> {
        if value.is_finite() {
            Some(Self(value))
        } else {
            None
        }
    }

    /// Returns the raw value.
    pub const fn get(self) -> f32 {
        self.0
    }
}

impl Default for DevicePx {
    fn default() -> Self {
        Self::ZERO
    }
}

/// The size of a page viewport in device-independent pixels.
///
/// A zero width or height is allowed. It represents a hidden or minimized
/// viewport; layout must not divide by these values.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct ViewportSize {
    width: u32,
    height: u32,
}

impl ViewportSize {
    /// Creates a viewport size.
    pub const fn new(width: u32, height: u32) -> Self {
        Self { width, height }
    }

    /// Returns the viewport width.
    pub const fn width(self) -> u32 {
        self.width
    }

    /// Returns the viewport height.
    pub const fn height(self) -> u32 {
        self.height
    }
}

impl Default for ViewportSize {
    fn default() -> Self {
        Self::new(1280, 720)
    }
}

impl fmt::Display for ViewportSize {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "{}x{}", self.width, self.height)
    }
}

#[cfg(test)]
mod tests {
    use super::{CssPx, DevicePx, ViewportSize};

    #[test]
    fn rejects_non_finite_lengths() {
        assert_eq!(CssPx::new(f32::NAN), None);
        assert_eq!(CssPx::new(f32::INFINITY), None);
        assert_eq!(DevicePx::new(f32::NEG_INFINITY), None);
        assert_eq!(CssPx::new(-1.5).map(CssPx::get), Some(-1.5));
    }

    #[test]
    fn viewport_defaults_and_formats() {
        let viewport = ViewportSize::default();
        assert_eq!((viewport.width(), viewport.height()), (1280, 720));
        assert_eq!(viewport.to_string(), "1280x720");
        assert_eq!(ViewportSize::new(0, 0).to_string(), "0x0");
    }
}
