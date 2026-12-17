//! The boxes a page hands to the painter.
//!
//! A box is a border box with its background, its border, its corner radius,
//! its gradient, its shadow and its outline. A run is one stretch of Ahem text.
//! The types carry geometry only; no function of this module reads a document.

use crate::Gradient;

/// The default margin of the `body` element, in CSS pixels.
pub const BODY_MARGIN: f32 = 8.0;

/// The shape of a corner of a border box, from `corner-shape`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CornerShape {
    /// A circular arc, the default.
    #[default]
    Round,
    /// The corner cut by one straight line.
    Bevel,
    /// One arc that bends the corner inward.
    Scoop,
    /// Two inward arcs that meet in a point.
    Notch,
    /// A square corner that ignores the radius.
    Square,
    /// A superellipse, approximated by the painter.
    Squircle,
}

/// The containing block of an absolutely positioned box.
///
/// A box in normal flow has no entry here. An absolutely positioned box names
/// the box whose padding box places it, or the viewport when no positioned
/// ancestor exists.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ContainingBlock {
    /// A box in normal flow, which no overflow clip can be escaped by.
    #[default]
    Flow,
    /// The viewport, which lies outside every box of the page.
    Viewport,
    /// A positioned box, named by its index in the paint-order box list.
    Box(usize),
}

/// A block box in viewport coordinates, in CSS pixels.
///
/// The box is the border box: content plus padding plus border. The border is
/// uniform, so one width describes all four sides.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BlockBox {
    /// Distance from the left edge of the viewport to the border box.
    pub x: f32,
    /// Distance from the top edge of the viewport to the border box.
    pub y: f32,
    /// Width of the border box.
    pub width: f32,
    /// Height of the border box.
    pub height: f32,
    /// Background color as 8-bit sRGB with straight alpha, when the cascade
    /// declares a form the slice reads.
    pub background: Option<[u8; 4]>,
    /// Width of the border on each side, in CSS pixels. Zero when the box has
    /// no border, and the border box is then the padding box.
    pub border_width: f32,
    /// Border color as 8-bit sRGB with straight alpha, when the slice reads it.
    pub border_color: Option<[u8; 4]>,
    /// Style of the border, from `border-style`.
    pub border_style: BorderStyle,
    /// Corner radius of the border box, in CSS pixels. The slice reads one
    /// uniform radius; zero gives square corners.
    pub border_radius: f32,
    /// Shape of the corners, from `corner-shape`; one shape for all four.
    pub corner_shape: CornerShape,
    /// Area that clips the box, when `clip-path` names a polygon the reader
    /// understands. Points are in CSS pixels from the top left of the border
    /// box, in path order.
    pub clip_path: Option<Clip>,
    /// Background gradient of the box, when the cascade declares a
    /// `linear-gradient` the reader understands.
    pub gradient: Option<Gradient>,
    /// The second background gradient of the box, when the shorthand lists
    /// two layers.
    pub gradient2: Option<Gradient>,
    /// The repeated background layer of the box, when its repeat, position,
    /// size or clip area is not the initial one. Absent means one tile that
    /// covers the border box, which is what the painter did before.
    pub layer: Option<Background>,
    /// The repeated layer of the second gradient.
    pub layer2: Option<Background>,
    /// True when `background-clip: text` clips the background to the text.
    pub background_clip_text: bool,
    /// Outer shadow of the box, when `box-shadow` declares one the reader
    /// understands.
    pub shadow: Option<BoxShadow>,
    /// Outline of the box, when `outline-style` is not `none`.
    pub outline: Option<Outline>,
    /// Clip rectangle of the box, in viewport pixels: `left`, `top`, `right`,
    /// `bottom`. Absent when nothing clips this box.
    pub clip: Option<[f32; 4]>,
    /// True when the content of the box is clipped horizontally to its padding
    /// box, which `overflow-x` other than `visible` means here: there is no
    /// scroll.
    pub clips: bool,
    /// True when the content of the box is clipped vertically to its padding
    /// box, from `overflow-y`.
    pub clips_y: bool,
    /// The 2D transform of the box, when `transform` names one the reader
    /// understands. Absent means the box paints where layout put it.
    pub transform: Option<Transform>,
    /// `z-index` of the box. A negative value paints before the boxes and the
    /// text of the normal flow.
    pub z_index: i32,
    /// True when an ancestor element creates a stacking context that keeps a
    /// positive `z-index` box inside it.
    pub transformed_ancestor: bool,
    /// The containing block of an absolutely positioned box; `Flow` otherwise.
    pub containing_block: ContainingBlock,
    /// The clip rectangle of an overflow clip, after `overflow-clip-margin`;
    /// absent means the padding box.
    pub overflow_clip: Option<[f32; 4]>,
    /// A painted left side border of a positioned box: width and color.
    pub border_left: Option<(f32, [u8; 4])>,
    /// A painted right side border of a positioned box: width and color.
    pub border_right: Option<(f32, [u8; 4])>,
    /// A painted top side border of a positioned box: width and color.
    pub border_top: Option<(f32, [u8; 4])>,
    /// A painted bottom side border of a positioned box: width and color.
    pub border_bottom: Option<(f32, [u8; 4])>,
    /// First background image layer, when the box names a local raster image.
    pub background_image: Option<ImageLayer>,
    /// Second background image layer of a two-layer background.
    pub background_image2: Option<ImageLayer>,
    /// Replaced content image of an `img` element, already fitted inside its
    /// content box.
    pub content_image: Option<ImageLayer>,
}

/// How an image fits inside the content box of its box.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ObjectFit {
    /// Fill the content box, ignoring the aspect ratio.
    #[default]
    Fill,
    /// Keep the aspect ratio and fit the whole image inside the box.
    Contain,
    /// Keep the aspect ratio and cover the whole box.
    Cover,
    /// Keep the natural size.
    None,
    /// Like `contain`, but never enlarge the image.
    ScaleDown,
}

/// One decoded image layer, in viewport pixels.
///
/// A background image layer repeats inside `clip`; a content image layer
/// paints once inside its content box. `frame` is the border box whose rounded
/// corners clip the image, and `resource` indexes the URL list of the layout.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ImageLayer {
    /// Index of the image URL in the layout URL list.
    pub resource: u32,
    /// Left edge of the image destination, in viewport pixels.
    pub x: f32,
    /// Top edge of the image destination, in viewport pixels.
    pub y: f32,
    /// Width of the image destination, in CSS pixels.
    pub width: f32,
    /// Height of the image destination, in CSS pixels.
    pub height: f32,
    /// True when the layer repeats across.
    pub repeat_x: bool,
    /// True when the layer repeats down.
    pub repeat_y: bool,
    /// Area that clips the layer: `left`, `top`, `right`, `bottom`.
    pub clip: [f32; 4],
    /// Border box that carries the corner shape: `left`, `top`, `right`, `bottom`.
    pub frame: [f32; 4],
    /// Corner radius of `frame`, in CSS pixels.
    pub radius: f32,
    /// Shape of the corners of `frame`.
    pub corner_shape: CornerShape,
}

/// The most corners a `clip-path` polygon can carry here.
///
/// The points live inside the block box, which is copied, so the count is
/// fixed. A polygon with more corners gives no clip.
pub const MAX_CLIP_POINTS: usize = 16;

/// The shape of a `clip-path`, resolved to the border box of its box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Clip {
    /// A `polygon()`: the corners in CSS pixels from the top left of the
    /// border box, in path order. Only the first `count` entries are used.
    Polygon {
        /// The corners, at most [`MAX_CLIP_POINTS`].
        points: [[f32; 2]; MAX_CLIP_POINTS],
        /// How many corners the polygon has.
        count: usize,
    },
    /// A `circle(radius at center)`, in CSS pixels from the top left.
    Circle {
        /// Centre of the circle, in CSS pixels from the top left.
        center: [f32; 2],
        /// Radius of the circle, in CSS pixels.
        radius: f32,
    },
    /// An `ellipse(rx ry at center)`, in CSS pixels from the top left.
    Ellipse {
        /// Centre of the ellipse, in CSS pixels from the top left.
        center: [f32; 2],
        /// Horizontal and vertical radii, in CSS pixels.
        radii: [f32; 2],
    },
    /// An `inset(top right bottom left)`, in CSS pixels from the border edges.
    Inset {
        /// Distance from the left border edge to the inner box.
        left: f32,
        /// Distance from the top border edge to the inner box.
        top: f32,
        /// Distance from the right border edge to the inner box.
        right: f32,
        /// Distance from the bottom border edge to the inner box.
        bottom: f32,
        /// Corner radius of the inner box, in CSS pixels; zero for a square.
        radius: f32,
    },
}

/// One gap rule to paint: the rectangle of a gap and its axis.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rule {
    /// Distance from the left edge of the viewport to the rectangle.
    pub x: f32,
    /// Distance from the top edge of the viewport to the rectangle.
    pub y: f32,
    /// Width of the rectangle, in CSS pixels.
    pub width: f32,
    /// Height of the rectangle, in CSS pixels.
    pub height: f32,
    /// True for a rule between rows, which is a horizontal line; false for a
    /// rule between columns.
    pub horizontal: bool,
    /// Thickness of the rule line, from `rule-width`, in CSS pixels.
    pub line_width: f32,
    /// Color of the rule line, from `rule-color`, as 8-bit sRGB with straight
    /// alpha.
    pub color: [u8; 4],
    /// Style of the rule line, from `rule-style`.
    pub style: BorderStyle,
}

/// A 2D transform of a box, with `transform-origin` already applied.
///
/// A point `p` of the box paints at `A*p + t`, where `A` is the two by two
/// part and `t` the translation. `origin` is the pivot in CSS pixels from the
/// top left of the border box, and it is kept for the painter that maps a text
/// run back to its box.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Transform {
    /// First column of the matrix, the factor of `x` in `x'`.
    pub a: f32,
    /// Second row of the first column, the factor of `x` in `y'`.
    pub b: f32,
    /// First row of the second column, the factor of `y` in `x'`.
    pub c: f32,
    /// Second column of the matrix, the factor of `y` in `y'`.
    pub d: f32,
    /// Translation across, in CSS pixels, origin included.
    pub e: f32,
    /// Translation down, in CSS pixels, origin included.
    pub f: f32,
    /// Pivot of the transform from the top left of the border box.
    pub origin: [f32; 2],
}

/// A repeated background layer, in viewport pixels.
///
/// One tile is the unit the painter draws: its size comes from
/// `background-size`, its place from `background-position`, and it repeats from
/// its origin over the area of `background-clip`. A gradient has no intrinsic
/// size, so `auto` is the area itself and `cover` and `contain` both fill it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Background {
    /// Left edge of the first tile, in viewport pixels.
    pub x: f32,
    /// Top edge of the first tile, in viewport pixels.
    pub y: f32,
    /// Width of one tile, in CSS pixels.
    pub width: f32,
    /// Height of one tile, in CSS pixels.
    pub height: f32,
    /// True when the tile repeats across.
    pub repeat_x: bool,
    /// True when the tile repeats down.
    pub repeat_y: bool,
    /// Area the tiles are clipped to: `left`, `top`, `right`, `bottom`.
    pub clip: [f32; 4],
}

/// A shadow of a box, in viewport pixels from the box.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BoxShadow {
    /// Offset of the shadow to the right, in CSS pixels.
    pub x: f32,
    /// Offset of the shadow down, in CSS pixels.
    pub y: f32,
    /// Blur radius, in CSS pixels. Zero is a sharp edge.
    pub blur: f32,
    /// Spread radius, in CSS pixels.
    pub spread: f32,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
}

/// An outline drawn around a box, outside its border.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Outline {
    /// Width of the line, in CSS pixels.
    pub width: f32,
    /// Distance from the border box, in CSS pixels.
    pub offset: f32,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Style of the line, from `outline-style`.
    pub style: BorderStyle,
}

/// The decoration lines of one text run.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Decoration {
    /// A line under the text.
    pub underline: bool,
    /// A line over the text.
    pub overline: bool,
    /// A line through the middle of the text.
    pub line_through: bool,
    /// Color of the lines as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Thickness of the lines, in CSS pixels.
    pub thickness: f32,
    /// Vertical shift of the underline and the overline, from
    /// `text-underline-offset`: down for the underline, up for the overline.
    pub offset: f32,
    /// `[start, end]` shortening of the lines, from `text-decoration-inset`.
    pub inset: [f32; 2],
}

/// What an inline element paints behind its text.
///
/// An inline element has no box of its own: its paint covers the runs of its
/// text on one line, grown by its padding, and the border frame sits inside that
/// grown rectangle. One fragment per line keeps a wrapped element to two
/// rectangles, which is what CSS draws.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct InlinePaint {
    /// Background color as 8-bit sRGB with straight alpha, when it paints.
    pub background: Option<[u8; 4]>,
    /// Width of the border on each side, in CSS pixels.
    pub border_width: f32,
    /// Border color as 8-bit sRGB with straight alpha, when the slice reads it.
    pub border_color: Option<[u8; 4]>,
    /// Style of the border, from `border-style`.
    pub border_style: BorderStyle,
    /// Padding of the fragment: `top`, `right`, `bottom`, `left`, in CSS pixels.
    pub padding: [f32; 4],
}

impl InlinePaint {
    /// Reports whether the fragment paints anything at all.
    ///
    /// A transparent background and a border that paints nothing leave the
    /// pixels alone, so the run carries no paint.
    #[must_use]
    pub fn is_visible(&self) -> bool {
        let background = self.background.is_some_and(|color| color[3] > 0);
        let border = self.border_width > 0.0
            && self.border_style != BorderStyle::None
            && self.border_color.is_some_and(|color| color[3] > 0);
        background || border
    }
}

/// The border styles a box can carry.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum BorderStyle {
    /// No border, or a style this slice paints as nothing.
    #[default]
    None,
    /// A solid frame.
    Solid,
    /// A frame of dashes.
    Dashed,
    /// A frame of dots.
    Dotted,
    /// Two solid lines with a gap between them.
    Double,
    /// A carved frame: a dark inner edge and a light outer one.
    Groove,
    /// A raised frame: a light inner edge and a dark outer one.
    Ridge,
    /// A frame that looks pressed in.
    Inset,
    /// A frame that looks raised.
    Outset,
}

/// The boxes of one page.
///
/// The boxes are painted in order: the body first, then its block descendants
/// in document order, each parent before its children. They may overlap, since
/// a child sits inside the box of its parent and paints over it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layout {
    pub(crate) root: Option<BlockBox>,
    pub(crate) body: Option<BlockBox>,
    pub(crate) children: Vec<BlockBox>,
    pub(crate) text: Vec<TextRun>,
    pub(crate) rules: Vec<Rule>,
    pub(crate) svg: Vec<SvgShape>,
    pub(crate) image_urls: Vec<String>,
}

/// The end shape of an SVG stroke.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum LineCap {
    /// A flat end at the endpoint.
    #[default]
    Butt,
    /// A half circle beyond the endpoint.
    Round,
    /// A square half stroke width beyond the endpoint.
    Square,
}

/// The corner shape of an SVG stroke.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum LineJoin {
    /// A pointed corner bounded by `stroke-miterlimit`.
    #[default]
    Miter,
    /// A round corner.
    Round,
    /// A flat corner joining the outer corners of the two segments.
    Bevel,
}

/// One painted SVG shape, in viewport pixels.
///
/// A shape carries one or more subpaths of straight segments, in paint order,
/// with the fill and the stroke the SVG element declares. A subpath whose last
/// point repeats the first is closed, so the stroke has a closing segment.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SvgShape {
    /// Closed or open outlines of the shape, in viewport pixels.
    pub subpaths: Vec<Vec<[f32; 2]>>,
    /// One flag per subpath: true when the subpath closed with a close command.
    pub closed: Vec<bool>,
    /// Fill color as 8-bit sRGB with straight alpha; `None` paints no fill.
    pub fill: Option<[u8; 4]>,
    /// Stroke color as 8-bit sRGB with straight alpha; `None` paints no stroke.
    pub stroke: Option<[u8; 4]>,
    /// Stroke width in viewport pixels. Zero when the stroke paints nothing.
    pub stroke_width: f32,
    /// Shape of the open ends of the stroke.
    pub linecap: LineCap,
    /// Shape of the corners of the stroke.
    pub linejoin: LineJoin,
    /// Maximum ratio of the miter length to half the stroke width.
    pub miter_limit: f32,
    /// Dash lengths in viewport pixels, alternating a dash and a gap.
    /// Empty for a solid stroke.
    pub dashes: Vec<f32>,
    /// Distance into the dash pattern at the start of the path.
    pub dash_offset: f32,
    /// Clip rectangle in viewport pixels: `left`, `top`, `right`, `bottom`.
    /// Absent when no viewport clips the shape.
    pub clip: Option<[f32; 4]>,
}

/// One glyph of a real font, drawn instead of an Ahem square.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Glyph {
    /// The character the glyph draws.
    pub character: char,
    /// Index of the face in the page's font set.
    pub font: u16,
}

/// One stretch of text, in viewport coordinates.
///
/// Ahem, the test font of WPT, draws each glyph is a filled square of the font
/// size and a space is empty, so a run without a [`Glyph`] carries the box of a
/// stretch of characters and the painter fills it. A run with a glyph draws the
/// outline of that character from the page font instead. `height` is the font
/// size, and `y` is the top of the em box, one ascent above the baseline.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct TextRun {
    /// Distance from the left edge of the viewport to the first glyph.
    pub x: f32,
    /// Distance from the top edge of the viewport to the top of the run.
    pub y: f32,
    /// Width of the run: the advance of its glyph, spacing included.
    pub width: f32,
    /// Height of the run, which is the font size.
    pub height: f32,
    /// The glyph to draw with a real font, or `None` for an Ahem square.
    pub glyph: Option<Glyph>,
    /// Color as 8-bit sRGB with straight alpha.
    pub color: [u8; 4],
    /// Decoration lines of the run, when `text-decoration-line` declares one.
    pub decoration: Option<Decoration>,
    /// Clip rectangle of the run, in viewport pixels: `left`, `top`, `right`,
    /// `bottom`. Absent when nothing clips it.
    pub clip: Option<[f32; 4]>,
    /// What the inline element of this run paints behind it, when it declares
    /// a background or a border. Absent for text of the block itself.
    pub paint: Option<InlinePaint>,
    /// `z-index` of the block that holds the run.
    pub z_index: i32,
}

impl Layout {
    /// Returns the box of the root `html` element, if the document has one.
    ///
    /// CSS paints the background of this box over the whole canvas, and lets
    /// the body background reach the canvas only when this box has none.
    #[must_use]
    pub fn root(&self) -> Option<BlockBox> {
        self.root
    }

    /// Returns the body box, if the document has a body element.
    #[must_use]
    pub fn body(&self) -> Option<BlockBox> {
        self.body
    }

    /// Returns the block descendants of the body, in paint order.
    ///
    /// A parent comes before its children, and siblings keep document order.
    #[must_use]
    pub fn children(&self) -> &[BlockBox] {
        &self.children
    }

    /// Returns the text runs of the page, in document order.
    ///
    /// A run holds the box of a stretch of Ahem glyphs and its color, because a
    /// glyph of Ahem is a filled square. The painter draws the runs after every
    /// block box, which is exact while no later box covers an earlier line of
    /// text.
    #[must_use]
    pub fn text(&self) -> &[TextRun] {
        &self.text
    }

    /// Returns the gap rules of the page, in paint order.
    ///
    /// The flex pass fills one entry per gap that carries a rule, with the
    /// rectangle of the gap and its axis. The painter draws the line of the
    /// rule inside that rectangle.
    #[must_use]
    pub fn rules(&self) -> &[Rule] {
        &self.rules
    }

    /// Returns the SVG shapes of a root SVG document, in paint order.
    #[must_use]
    pub fn svg_shapes(&self) -> &[SvgShape] {
        &self.svg
    }

    /// Returns the URLs of the images the layout reserved indices for.
    #[must_use]
    pub fn image_urls(&self) -> &[String] {
        &self.image_urls
    }
}
