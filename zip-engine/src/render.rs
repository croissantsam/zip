//! Rendered pixels of a page.
//!
//! Only pixels leave the engine. Layout boxes, computed styles and the display
//! list stay private to the engine; an image is the one rendering value a host
//! receives.
//!
//! An image is 8-bit sRGB with straight alpha. The pixels are row-major, four
//! bytes per pixel in red, green, blue, alpha order, and the first row is the
//! top of the page.

/// An 8-bit sRGB image, row-major, four bytes per pixel.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RgbaImage {
    width: u32,
    height: u32,
    pixels: Vec<u8>,
}

impl RgbaImage {
    /// The color of an empty canvas: opaque white.
    pub const WHITE: [u8; 4] = [255, 255, 255, 255];

    /// Creates a transparent black image.
    ///
    /// Returns `None` when either side is zero or when the buffer would not fit
    /// in memory. The buffer is `width * height * 4` bytes.
    #[must_use]
    pub fn new(width: u32, height: u32) -> Option<Self> {
        let length = usize::try_from(width)
            .ok()?
            .checked_mul(usize::try_from(height).ok()?)?
            .checked_mul(4)?;
        if length == 0 {
            return None;
        }
        Some(Self {
            width,
            height,
            pixels: vec![0; length],
        })
    }

    /// Creates an image where every pixel has one color.
    ///
    /// Returns `None` under the same rules as [`RgbaImage::new`].
    #[must_use]
    pub fn filled(width: u32, height: u32, rgba: [u8; 4]) -> Option<Self> {
        let mut image = Self::new(width, height)?;
        image.fill(rgba);
        Some(image)
    }

    /// Sets every pixel to one color.
    pub fn fill(&mut self, rgba: [u8; 4]) {
        for pixel in self.pixels.chunks_exact_mut(4) {
            pixel.copy_from_slice(&rgba);
        }
    }

    /// Returns the width in pixels.
    #[must_use]
    pub fn width(&self) -> u32 {
        self.width
    }

    /// Returns the height in pixels.
    #[must_use]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Returns the whole buffer, in row-major red, green, blue, alpha order.
    #[must_use]
    pub fn pixels(&self) -> &[u8] {
        &self.pixels
    }

    /// Returns one pixel, or `None` outside the image.
    #[must_use]
    pub fn pixel(&self, x: u32, y: u32) -> Option<[u8; 4]> {
        if x >= self.width || y >= self.height {
            return None;
        }
        let offset = (usize::try_from(y).ok()? * usize::try_from(self.width).ok()?
            + usize::try_from(x).ok()?)
        .checked_mul(4)?;
        let pixel = self.pixels.get(offset..offset + 4)?;
        Some([pixel[0], pixel[1], pixel[2], pixel[3]])
    }
}
