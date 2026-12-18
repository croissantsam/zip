//! Expansion of one declaration into its longhand candidates.

use super::LogicalWriting;
use crate::property::PropertyId;
use crate::value;

mod border;
mod flow;
mod grid;
mod parts;
mod rule;
mod text;

/// Expands one declaration into the longhands of `out`.
pub(super) fn expand_properties<'v>(
    name: &str,
    value: &'v str,
    writing: LogicalWriting,
    add: &mut impl FnMut(PropertyId, &'v str, usize),
) -> usize {
    if let Some(ignored) = parts::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = border::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = rule::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = flow::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = grid::expand(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = flow::expand_property(name, value, add) {
        return ignored;
    }
    if let Some(ignored) = text::expand(name, value, add) {
        return ignored;
    }
    let logical = if writing == LogicalWriting::Horizontal {
        &[
            ("inline-size", PropertyId::Width),
            ("block-size", PropertyId::Height),
            ("min-inline-size", PropertyId::MinWidth),
            ("min-block-size", PropertyId::MinHeight),
            ("max-inline-size", PropertyId::MaxWidth),
            ("max-block-size", PropertyId::MaxHeight),
            ("margin-inline-start", PropertyId::MarginLeft),
            ("margin-inline-end", PropertyId::MarginRight),
            ("margin-block-start", PropertyId::MarginTop),
            ("margin-block-end", PropertyId::MarginBottom),
            ("padding-inline-start", PropertyId::PaddingLeft),
            ("padding-inline-end", PropertyId::PaddingRight),
            ("padding-block-start", PropertyId::PaddingTop),
            ("padding-block-end", PropertyId::PaddingBottom),
            ("inset-inline-start", PropertyId::Left),
            ("inset-inline-end", PropertyId::Right),
            ("inset-block-start", PropertyId::Top),
            ("inset-block-end", PropertyId::Bottom),
        ][..]
    } else {
        &[][..]
    };
    if let Some((_, property)) = logical
        .iter()
        .find(|(logical, _)| name.eq_ignore_ascii_case(logical))
    {
        let value = value.trim();
        if !value.is_empty() {
            add(*property, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("-webkit-text-fill-color") {
        add(PropertyId::Color, value, 0);
        return 0;
    }

    if name.eq_ignore_ascii_case("aspect-ratio") {
        if let Some(value) = value::aspect_ratio(value) {
            add(PropertyId::AspectRatio, value, 0);
        }
        return 0;
    }

    if name.eq_ignore_ascii_case("box-sizing") {
        // A value the reader does not know is dropped, so layout never sees a
        // box model it cannot honour.
        let Some(value) = value::box_sizing(value) else {
            return 0;
        };
        add(PropertyId::BoxSizing, value, 0);
        return 0;
    }

    match PropertyId::from_name(name) {
        Some(property) => {
            add(property, value, 0);
            0
        }
        None => 1,
    }
}
