//! A flex container: its items on one or more lines.
//!
//! The slice reads `flex-direction`, `justify-content`, `align-items`,
//! `flex-wrap`, `align-content`, `row-gap`, `column-gap`, `flex-grow` and
//! `flex-basis`. A row places the items left to right and a column top to
//! bottom, with the gaps between them; `justify-content` shares the free space
//! of the main axis and `align-items` places each item on the cross axis.
//!
//! A wrapping row breaks a new line when the outer main size of the items plus
//! the gaps passes the content width, then `align-content` and the cross gap
//! place the lines. A wrapping column measures every item first, then breaks
//! the items into lines from the heights it measured. An item without a
//! declared size takes an equal share of the free space, because the engine has
//! no content-based size. A percentage width of an item resolves against the
//! content box of the container, as CSS says.

mod column;
mod items;
mod line;
mod rules;
mod wrap;

pub(crate) use crate::flex_style::is_flex;
use crate::flex_style::{Align, Axis, Justify, Lines, Wrap, align, gap, justify, lines};
use crate::*;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyles;

/// The container inputs of one flex layout pass.
pub(super) struct FlexLayout {
    /// The container content box.
    pub(super) content: ContentRect,
    /// The box that owns the containing block.
    pub(super) containing: Containing,
    /// The axis that the items run along.
    pub(super) axis: Axis,
    /// Main-axis space distribution.
    pub(super) justify: Justify,
    /// Cross-axis alignment of the items.
    pub(super) align: Align,
    /// Wrapping mode of the container.
    pub(super) wrap: Wrap,
    /// Distribution of the free space between lines.
    pub(super) content_align: Lines,
    /// Gap between adjacent items along the main axis.
    pub(super) main_gap: f32,
    /// Gap between adjacent lines along the cross axis.
    pub(super) cross_gap: f32,
}

/// The writing mode of a flex container, as the axes of its boxes and rules.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Writing {
    Horizontal,
    VerticalLr,
    VerticalRl,
    SidewaysRl,
    SidewaysLr,
}

impl Writing {
    fn read(style: Option<&ComputedStyle<'_>>) -> Self {
        let text = style.map_or("", |style| style.get(PropertyId::WritingMode));
        if text.eq_ignore_ascii_case("vertical-lr") {
            Self::VerticalLr
        } else if text.eq_ignore_ascii_case("vertical-rl") {
            Self::VerticalRl
        } else if text.eq_ignore_ascii_case("sideways-rl") {
            Self::SidewaysRl
        } else if text.eq_ignore_ascii_case("sideways-lr") {
            Self::SidewaysLr
        } else {
            Self::Horizontal
        }
    }

    fn vertical(self) -> bool {
        self != Self::Horizontal
    }

    /// Maps one local rectangle into the physical frame of the container.
    fn map_rect(
        self,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        content: ContentRect,
        local: ContentRect,
    ) -> (f32, f32, f32, f32) {
        let u = x - local.x;
        let v = y - local.y;
        match self {
            Self::Horizontal => (x, y, width, height),
            Self::VerticalLr => (content.x + v, content.y + u, height, width),
            Self::VerticalRl | Self::SidewaysRl => (
                content.x + content.width - (v + height),
                content.y + u,
                height,
                width,
            ),
            Self::SidewaysLr => (
                content.x + v,
                content.y + content.height.unwrap_or(0.0) - (u + width),
                height,
                width,
            ),
        }
    }

    fn map_flow(
        self,
        flow: &mut Flow<'_>,
        box_start: usize,
        run_start: usize,
        rule_start: usize,
        content: ContentRect,
        local: ContentRect,
    ) {
        for block in &mut flow.boxes[box_start..] {
            let (x, y, width, height) =
                self.map_rect(block.x, block.y, block.width, block.height, content, local);
            block.x = x;
            block.y = y;
            block.width = width;
            block.height = height;
        }
        for run in &mut flow.runs[run_start..] {
            let (x, y, width, height) =
                self.map_rect(run.x, run.y, run.width, run.height, content, local);
            run.x = x;
            run.y = y;
            run.width = width;
            run.height = height;
        }
        for rule in &mut flow.rules[rule_start..] {
            let (x, y, width, height) =
                self.map_rect(rule.x, rule.y, rule.width, rule.height, content, local);
            rule.x = x;
            rule.y = y;
            rule.width = width;
            rule.height = height;
            rule.horizontal = !rule.horizontal;
        }
    }
}

/// Lays out the flex children of one node and returns the used content height.
///
/// Absolutely positioned children take no place in the flex line, but they are
/// still laid out against their containing block after the items, as CSS says.
pub(crate) fn layout_flex(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let style = styles.get(parent);
    let mode = if Wrap::read(style).wraps() {
        Writing::read(style)
    } else {
        Writing::Horizontal
    };
    if !mode.vertical() {
        let height = layout_items(document, parent, styles, content, containing, flow);
        let Some(node) = document.node(parent) else {
            return height;
        };
        for child in node.children() {
            if scheme(styles.get(*child)) == Scheme::Absolute {
                layout_absolute(
                    document, *child, styles, content.y, content, containing, flow,
                );
            }
        }
        return height;
    }
    let local = ContentRect {
        x: content.x,
        y: content.y,
        width: content.height.unwrap_or(content.width).max(0.0),
        height: Some(content.width.max(0.0)),
    };
    let box_start = flow.boxes.len();
    let run_start = flow.runs.len();
    let rule_start = flow.rules.len();
    let _ = layout_items(document, parent, styles, local, containing, flow);
    if let Some(node) = document.node(parent) {
        for child in node.children() {
            if scheme(styles.get(*child)) == Scheme::Absolute {
                layout_absolute(document, *child, styles, local.y, local, containing, flow);
            }
        }
    }
    mode.map_flow(flow, box_start, run_start, rule_start, content, local);
    let bottom = flow.boxes[box_start..]
        .iter()
        .map(|block| block.y + block.height - content.y)
        .fold(0.0f32, f32::max);
    content.height.unwrap_or(bottom)
}

/// Lays out the flex items of one node and returns the used content height.
fn layout_items(
    document: &Document,
    parent: NodeId,
    styles: &ComputedStyles<'_>,
    content: ContentRect,
    containing: Containing,
    flow: &mut Flow<'_>,
) -> f32 {
    let Some(node) = document.node(parent) else {
        return 0.0;
    };
    let style = styles.get(parent);
    let axis = Axis::read(style);
    let justify = justify(style);
    let align = align(style);
    let main_gap = gap(style, axis.is_row(), content.width, content.height);
    let cross_gap = gap(style, !axis.is_row(), content.width, content.height);

    let mut items = items::collect(document, node, styles, &content, flow.fonts, axis);
    if items.is_empty() {
        return 0.0;
    }
    let wrap = Wrap::read(style);
    let clipped = items.iter().any(|item| {
        let style = styles.get(item.node);
        crate::style::clips(style) || crate::style::clips_y(style)
    });
    let options = FlexLayout {
        content,
        containing,
        axis,
        justify,
        align,
        wrap,
        content_align: lines(style),
        main_gap,
        cross_gap,
    };
    // Any column with a definite height shares its free space, whether or
    // not an item clips: `column` handles grow, shrink and justify-content.
    if !axis.is_row() && (wrap.wraps() || content.height.is_some()) {
        let _ = clipped;
        return column::layout(document, style, styles, flow, &mut items, options);
    }
    if axis.is_row() && wrap.wraps() {
        return wrap::layout(document, style, styles, flow, &mut items, options);
    }
    line::layout(document, style, styles, flow, &mut items, options)
}
