//! Types shared by the block flow passes.

use crate::*;

/// The rectangle that an absolutely positioned box places itself against.
///
/// It is the padding box of the nearest positioned ancestor, or the viewport
/// when there is none. The height is `None` while the box below is still being
/// laid out, so a `bottom` offset against it counts as `auto`.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Containing {
    /// Left edge of the containing block, in viewport coordinates.
    pub(crate) x: f32,
    /// Top edge of the containing block, in viewport coordinates.
    pub(crate) y: f32,
    /// Width of the containing block, in CSS pixels.
    pub(crate) width: f32,
    /// Height of the containing block, when it is definite.
    pub(crate) height: Option<f32>,
    /// The box that owns the containing block.
    pub(crate) owner: ContainingBlock,
}

/// The boxes and the text runs of the page being laid out.
///
/// The two travel together because one shift moves both: a relative box
/// displaces its text with it, and so does an absolutely positioned one.
pub(crate) struct Flow<'a> {
    /// Block boxes, in paint order.
    pub(crate) boxes: &'a mut Vec<BlockBox>,
    /// Text runs, in paint order.
    pub(crate) runs: &'a mut Vec<TextRun>,
    /// Gap rules to paint, in paint order. The flex pass adds to it.
    pub(crate) rules: &'a mut Vec<Rule>,
    /// True when side borders of positioned boxes paint, which is off while
    /// grid and multicol gap rules are not painted yet.
    pub(crate) side_borders: bool,
    /// True when positioned boxes with no negative `z-index` paint after the
    /// in-flow boxes. Multicol pages keep their DOM paint order because their
    /// layout is not painted yet.
    pub(crate) defer_absolute: bool,
    /// Size of the viewport, which `vw`, `vh`, `vmin` and `vmax` resolve
    /// against.
    pub(crate) viewport: zip_base::ViewportSize,
    /// Fonts the page draws text with.
    pub(crate) fonts: &'a FontSet,
    /// Decoded size of every image resource of the page, by URL.
    pub(crate) image_sizes: &'a std::collections::HashMap<String, crate::ImageSize>,
    /// URLs of the images the layout placed, in index order.
    pub(crate) image_urls: &'a mut Vec<String>,
    /// Painted SVG shapes of the page, in paint order.
    pub(crate) svg: &'a mut Vec<SvgShape>,
}

/// The box and place of one block layout pass.
#[derive(Clone, Copy)]
pub(crate) struct BlockPlace {
    /// Top edge of the border box.
    pub(crate) border_top: f32,
    /// The content box of the parent.
    pub(crate) parent: ContentRect,
    /// The box that owns the containing block.
    pub(crate) containing: Containing,
}

/// Imposed content width and border-box height of a block box.
#[derive(Clone, Copy)]
pub(crate) struct BlockSize {
    /// Imposed content width, when some.
    pub(crate) width: Option<f32>,
    /// Imposed border-box height, when some.
    pub(crate) height: Option<f32>,
}
