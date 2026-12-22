//! The display list that connects painting to a renderer.
//!
//! `zip-paint` records a page into a [`DisplayList`]. A renderer executes the
//! list: the CPU executor in `zip-paint` is the reference, and the GPU executor
//! in this crate draws the same commands with `wgpu`. The command types are
//! plain data so this crate has no platform type and no dependency on the
//! layout, the DOM or the shell.
//!
//! Coordinates are CSS pixels in the page viewport. The device scale is applied
//! when a renderer creates its target, not in the list. Paint commands apply in
//! list order, over what is already painted. A clip and a transform apply to the
//! commands between their push and their matching pop.

#![forbid(unsafe_code)]

/// Color as 8-bit sRGB with straight alpha.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Color {
    /// Red channel.
    pub r: u8,
    /// Green channel.
    pub g: u8,
    /// Blue channel.
    pub b: u8,
    /// Alpha channel, 0 transparent and 255 opaque.
    pub a: u8,
}

impl Color {
    /// Opaque white, the canvas color.
    pub const WHITE: Self = Self::rgba(255, 255, 255, 255);
    /// Transparent black.
    pub const TRANSPARENT: Self = Self::rgba(0, 0, 0, 0);

    /// Creates a color from four 8-bit channels.
    #[must_use]
    pub const fn rgba(r: u8, g: u8, b: u8, a: u8) -> Self {
        Self { r, g, b, a }
    }
}

/// An axis-aligned rectangle in viewport pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    /// Left edge.
    pub x: f32,
    /// Top edge.
    pub y: f32,
    /// Width.
    pub width: f32,
    /// Height.
    pub height: f32,
}

impl Rect {
    /// Creates a rectangle from its left, top, right and bottom edges.
    #[must_use]
    pub fn from_edges(left: f32, top: f32, right: f32, bottom: f32) -> Self {
        Self {
            x: left,
            y: top,
            width: (right - left).max(0.0),
            height: (bottom - top).max(0.0),
        }
    }

    /// Right edge.
    #[must_use]
    pub fn right(self) -> f32 {
        self.x + self.width
    }

    /// Bottom edge.
    #[must_use]
    pub fn bottom(self) -> f32 {
        self.y + self.height
    }
}

/// Corner radii of a box, in order top-left, top-right, bottom-right and
/// bottom-left. Each corner is `[horizontal, vertical]` radius in CSS pixels.
pub type CornerRadii = [[f32; 2]; 4];

/// Line style of one border side.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BorderStyle {
    /// Continuous line.
    Solid,
    /// Dashes with gaps.
    Dashed,
    /// Small dots.
    Dotted,
}

/// Border frame of a box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Border {
    /// Widths in order top, right, bottom, left, in CSS pixels.
    pub widths: [f32; 4],
    /// Styles in order top, right, bottom, left.
    pub styles: [BorderStyle; 4],
    /// Color of the four sides.
    pub color: Color,
}

/// One color stop of a gradient.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GradientStop {
    /// Position from 0 at the start to 1 at the end.
    pub offset: f32,
    /// Color at that position.
    pub color: Color,
}

/// Geometry of a gradient.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum GradientKind {
    /// Gradient along the line from `start` to `end`.
    Linear {
        /// Start point of the gradient line.
        start: [f32; 2],
        /// End point of the gradient line.
        end: [f32; 2],
    },
    /// Elliptical gradient around `center`.
    Radial {
        /// Center of the gradient.
        center: [f32; 2],
        /// Horizontal and vertical radius.
        radius: [f32; 2],
    },
    /// Conic gradient that turns clockwise around `center` from the top.
    Conic {
        /// Center of the gradient.
        center: [f32; 2],
        /// Start angle in degrees clockwise from the top.
        angle: f32,
    },
}

/// A linear or radial gradient.
#[derive(Clone, Debug, PartialEq)]
pub struct Gradient {
    /// Shape and direction of the gradient.
    pub kind: GradientKind,
    /// Color stops in source order.
    pub stops: Vec<GradientStop>,
    /// True when the stops repeat past their ends.
    pub repeating: bool,
}

/// Filter used when an image is sampled at a size different from its source.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ImageSampling {
    /// Nearest pixel, for pixelated rendering.
    Nearest,
    /// Linear or tent filter with antialiasing.
    Linear,
}

/// One decoded image that the commands of a list refer to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ImageResource {
    /// URL of the image, or a stable identifier for a synthetic image.
    pub url: String,
    /// Source width in pixels.
    pub width: u32,
    /// Source height in pixels.
    pub height: u32,
}

/// Placement of one image layer.
#[derive(Clone, Debug, PartialEq)]
pub struct ImageQuad {
    /// Index into [`DisplayList::images`].
    pub resource: u32,
    /// Destination rectangle in the viewport.
    pub rect: Rect,
    /// Area that clips the image.
    pub clip: Rect,
    /// Border box that carries the corner shape of the image.
    pub frame: Rect,
    /// Corner radii of the box that clips the image.
    pub radii: CornerRadii,
    /// Sampling filter.
    pub sampling: ImageSampling,
    /// True when the image repeats across or down.
    pub repeat: [bool; 2],
}

/// A box shadow around a rounded rectangle.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shadow {
    /// Box the shadow is cast from.
    pub rect: Rect,
    /// Corner radii of that box.
    pub radii: CornerRadii,
    /// Offset of the shadow from the box.
    pub offset: [f32; 2],
    /// Blur radius.
    pub blur: f32,
    /// Spread distance around the box.
    pub spread: f32,
    /// Shadow color.
    pub color: Color,
}

/// Glyph reference of one text run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GlyphRef {
    /// Character the glyph draws.
    pub character: char,
    /// Index of the face in the page font set.
    pub font: u16,
}

/// One stretch of text.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TextRun {
    /// Box of the run: left and top edge, advance width and font size.
    pub rect: Rect,
    /// Glyph to draw with a real font, or `None` for a filled Ahem square.
    pub glyph: Option<GlyphRef>,
    /// Text color.
    pub color: Color,
    /// Clip rectangle, `left, top, right, bottom`; absent when nothing clips it.
    pub clip: Option<[f32; 4]>,
}

/// One filled or stroked outline, such as an SVG shape.
#[derive(Clone, Debug, PartialEq)]
pub struct Path {
    /// Polylines of the shape, in viewport pixels.
    pub subpaths: Vec<Vec<[f32; 2]>>,
    /// One flag per subpath: true when the subpath closes.
    pub closed: Vec<bool>,
    /// Fill color; `None` paints no fill.
    pub fill: Option<Color>,
    /// Gradient fill; `None` when the fill is a plain color or absent.
    pub gradient: Option<Gradient>,
    /// Stroke color; `None` paints no stroke.
    pub stroke: Option<Color>,
    /// Stroke width in CSS pixels.
    pub stroke_width: f32,
}

/// Shape of a clip region.
#[derive(Clone, Debug, PartialEq)]
pub enum Clip {
    /// Axis-aligned rectangle.
    Rect(Rect),
    /// Convex or concave polygon outline.
    Polygon(Vec<[f32; 2]>),
}

/// A 2D affine transform: `x' = a*x + c*y + e`, `y' = b*x + d*y + f`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Affine {
    /// Horizontal scale.
    pub a: f32,
    /// Vertical shear.
    pub b: f32,
    /// Horizontal shear.
    pub c: f32,
    /// Vertical scale.
    pub d: f32,
    /// Horizontal translation.
    pub e: f32,
    /// Vertical translation.
    pub f: f32,
}

impl Affine {
    /// The identity transform.
    pub const IDENTITY: Self = Self {
        a: 1.0,
        b: 0.0,
        c: 0.0,
        d: 1.0,
        e: 0.0,
        f: 0.0,
    };
}

/// One painting command.
#[derive(Clone, Debug, PartialEq)]
pub enum Command {
    /// Fills a rectangle, with optional rounded corners.
    FillRect {
        /// Rectangle to fill.
        rect: Rect,
        /// Corner radii of the rectangle.
        radii: CornerRadii,
        /// Fill color.
        color: Color,
    },
    /// Draws the four border bands of a box.
    Border {
        /// Outer border box.
        frame: Rect,
        /// Side widths, styles and color.
        border: Border,
        /// Corner radii of the frame.
        radii: CornerRadii,
    },
    /// Fills a rectangle with a gradient.
    Gradient {
        /// Area to fill.
        rect: Rect,
        /// Box that gives the gradient line or ray its geometry.
        line: Rect,
        /// Corner radii of that area.
        radii: CornerRadii,
        /// Gradient to paint.
        gradient: Gradient,
    },
    /// Draws a decoded image in a clipped, rounded destination.
    Image {
        /// Placement and source index.
        image: ImageQuad,
    },
    /// Draws a blurred shadow behind a box.
    Shadow {
        /// Shadow geometry and color.
        shadow: Shadow,
    },
    /// Draws one stretch of text.
    Text {
        /// Text run to draw.
        run: TextRun,
    },
    /// Draws a filled or stroked outline.
    Path {
        /// Outline to draw.
        path: Path,
    },
    /// Pushes a clip region for the commands that follow.
    PushClip {
        /// Region to clip to.
        clip: Clip,
    },
    /// Pops the most recent clip region.
    PopClip,
    /// Pushes a transform for the commands that follow.
    PushTransform {
        /// Transform to apply.
        transform: Affine,
    },
    /// Pops the most recent transform.
    PopTransform,
}

/// A recorded page, ready for a renderer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct DisplayList {
    commands: Vec<Command>,
    images: Vec<ImageResource>,
}

impl DisplayList {
    /// Creates an empty list.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns the commands in paint order.
    #[must_use]
    pub fn commands(&self) -> &[Command] {
        &self.commands
    }

    /// Returns the image resources the commands refer to.
    #[must_use]
    pub fn images(&self) -> &[ImageResource] {
        &self.images
    }

    /// Appends one command.
    pub fn push(&mut self, command: Command) {
        self.commands.push(command);
    }

    /// Registers an image resource and returns its index.
    pub fn add_image(&mut self, image: ImageResource) -> u32 {
        let index = self.images.len();
        self.images.push(image);
        index as u32
    }

    /// True when the list has no command.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.commands.is_empty()
    }
}
