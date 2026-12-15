//! Gap rules: the lines painted in the gaps of a flex container.
//!
//! The flex pass fills `Layout::rules()` with one rectangle per gap that
//! carries a rule, and this painter draws the line of the rule inside that
//! rectangle. The painter does not read styles: it draws what the layout
//! recorded.

use crate::RgbaImage;
use zip_layout::Layout;

/// Paints the gap rules of the page over the canvas.
///
/// A rule is a solid line of the rule width centred in the rectangle of its
/// gap, across the gap. Nothing is drawn yet: the flex pass does not fill the
/// list.
pub(crate) fn paint(_image: &mut RgbaImage, _layout: &Layout) {}
