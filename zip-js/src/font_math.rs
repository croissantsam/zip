//! Reads OpenType `MATH` constants from a font file for the script layout.
//!
//! The MathML layout in `svg/geometry_layout.js` needs the axis height,
//! fraction gaps, script shifts and rule thickness of the page fonts. The
//! realm cannot decompress WOFF or parse an sfnt file, so this module offers
//! one host function, `__zipParseMathFont(bytes)`, that returns those numbers.

use crate::ScriptError;
use crate::bindings::set_function;
use miniz_oxide::inflate::decompress_to_vec_zlib;
use ttf_parser::Face;
use v8::{ArrayBufferView, FunctionCallbackArguments, Object, PinScope, ReturnValue, Value};

/// Installs `__zipParseMathFont` into a realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    eprintln!("ZIP_FONT_DEBUG install");
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipParseMathFont", parse_math_font);
    set_function(scope, global, "__zipFontDebugPrint", debug_print);
    Ok(())
}

fn debug_print(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    eprintln!("ZIP_FONT_JS {}", arguments.get(0).to_rust_string_lossy(scope));
}

/// Runs `__zipParseMathFont`: translates a WOFF or sfnt byte buffer into an
/// object with `unitsPerEm`, `hasMath` and the `MATH` constants in font units.
fn parse_math_font(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    eprintln!("ZIP_FONT_DEBUG entered args={}", arguments.length());
    let Ok(view) = arguments.get(0).try_cast::<ArrayBufferView>() else {
        eprintln!("ZIP_FONT_DEBUG arg not view");
        return;
    };
    let length = view.byte_length();
    let mut bytes = vec![0u8; length];
    let copied = view.copy_contents(&mut bytes);
    bytes.truncate(copied);
    let Some(decoded) = decode_woff(&bytes) else {
        eprintln!("ZIP_FONT_DEBUG decode failed len={} magic={:?}", bytes.len(), &bytes[..bytes.len().min(4)]);
        return;
    };
    let source = decoded.as_deref().unwrap_or(&bytes);
    let Some(face) = Face::parse(source, 0).ok() else {
        eprintln!("ZIP_FONT_DEBUG parse failed len={} source_len={}", bytes.len(), source.len());
        return;
    };
    eprintln!("ZIP_FONT_DEBUG parsed len={} units={} has_math={}", bytes.len(), face.units_per_em(), face.tables().math.is_some());
    let Some(object) = Object::new(scope).into() else {
        return;
    };
    let set_number = |name: &str, value: f64| {
        if let Some(key) = v8::String::new(scope, name) {
            let number = v8::Number::new(scope, value);
            let _ = object.set(scope, key.into(), number.into());
        }
    };
    set_number("unitsPerEm", f64::from(face.units_per_em()));
    let Some(math) = face.tables().math else {
        set_number("hasMath", 0.0);
        return_value.set(object.into());
        return;
    };
    let Some(constants) = math.constants else {
        set_number("hasMath", 0.0);
        return_value.set(object.into());
        return;
    };
    set_number("hasMath", 1.0);
    let values: [(&str, f64); 28] = [
        ("axisHeight", f64::from(constants.axis_height().value)),
        (
            "fractionRuleThickness",
            f64::from(constants.fraction_rule_thickness().value),
        ),
        (
            "fractionNumeratorGapMin",
            f64::from(constants.fraction_numerator_gap_min().value),
        ),
        (
            "fractionDenominatorGapMin",
            f64::from(constants.fraction_denominator_gap_min().value),
        ),
        (
            "fractionNumeratorDisplayStyleGapMin",
            f64::from(constants.fraction_num_display_style_gap_min().value),
        ),
        (
            "fractionDenominatorDisplayStyleGapMin",
            f64::from(constants.fraction_denom_display_style_gap_min().value),
        ),
        (
            "fractionNumeratorShiftUp",
            f64::from(constants.fraction_numerator_shift_up().value),
        ),
        (
            "fractionNumeratorDisplayStyleShiftUp",
            f64::from(constants.fraction_numerator_display_style_shift_up().value),
        ),
        (
            "fractionDenominatorShiftDown",
            f64::from(constants.fraction_denominator_shift_down().value),
        ),
        (
            "fractionDenominatorDisplayStyleShiftDown",
            f64::from(
                constants
                    .fraction_denominator_display_style_shift_down()
                    .value,
            ),
        ),
        (
            "stackTopShiftUp",
            f64::from(constants.stack_top_shift_up().value),
        ),
        (
            "stackTopDisplayStyleShiftUp",
            f64::from(constants.stack_top_display_style_shift_up().value),
        ),
        (
            "stackBottomShiftDown",
            f64::from(constants.stack_bottom_shift_down().value),
        ),
        (
            "stackBottomDisplayStyleShiftDown",
            f64::from(constants.stack_bottom_display_style_shift_down().value),
        ),
        ("stackGapMin", f64::from(constants.stack_gap_min().value)),
        (
            "stackDisplayStyleGapMin",
            f64::from(constants.stack_display_style_gap_min().value),
        ),
        (
            "subscriptShiftDown",
            f64::from(constants.subscript_shift_down().value),
        ),
        (
            "superscriptShiftUp",
            f64::from(constants.superscript_shift_up().value),
        ),
        (
            "superscriptShiftUpCramped",
            f64::from(constants.superscript_shift_up_cramped().value),
        ),
        (
            "subSuperscriptGapMin",
            f64::from(constants.sub_superscript_gap_min().value),
        ),
        (
            "superscriptBottomMin",
            f64::from(constants.superscript_bottom_min().value),
        ),
        (
            "subscriptTopMax",
            f64::from(constants.subscript_top_max().value),
        ),
        (
            "superscriptBottomMaxWithSubscript",
            f64::from(constants.superscript_bottom_max_with_subscript().value),
        ),
        (
            "spaceAfterScript",
            f64::from(constants.space_after_script().value),
        ),
        (
            "upperLimitGapMin",
            f64::from(constants.upper_limit_gap_min().value),
        ),
        (
            "upperLimitBaselineRiseMin",
            f64::from(constants.upper_limit_baseline_rise_min().value),
        ),
        (
            "lowerLimitGapMin",
            f64::from(constants.lower_limit_gap_min().value),
        ),
        (
            "lowerLimitBaselineDropMin",
            f64::from(constants.lower_limit_baseline_drop_min().value),
        ),
    ];
    for (name, value) in values {
        set_number(name, value);
    }
    set_number(
        "scriptPercentScaleDown",
        f64::from(constants.script_percent_scale_down()),
    );
    set_number(
        "scriptScriptPercentScaleDown",
        f64::from(constants.script_script_percent_scale_down()),
    );
    set_number(
        "radicalDegreeBottomRaisePercent",
        f64::from(constants.radical_degree_bottom_raise_percent()),
    );
    set_number(
        "delimitedSubFormulaMinHeight",
        f64::from(constants.delimited_sub_formula_min_height()),
    );
    set_number(
        "displayOperatorMinHeight",
        f64::from(constants.display_operator_min_height()),
    );
    return_value.set(object.into());
}

/// Decodes a WOFF 1.0 file into sfnt bytes. Returns `None` for a file that is
/// not WOFF or is malformed, and `Some(None)` for plain sfnt input.
fn decode_woff(data: &[u8]) -> Option<Option<Vec<u8>>> {
    if data.len() < 44 || &data[0..4] != b"wOFF" {
        return Some(None);
    }
    let flavor = u32::from_be_bytes(data[4..8].try_into().ok()?);
    let num_tables = usize::from(u16::from_be_bytes(data[12..14].try_into().ok()?));
    let directory_end = 44usize.checked_add(num_tables.checked_mul(20)?)?;
    if num_tables == 0 || data.len() < directory_end {
        return None;
    }
    let mut tables: Vec<(u32, u32, Vec<u8>)> = Vec::with_capacity(num_tables);
    for index in 0..num_tables {
        let offset = 44 + index * 20;
        let entry = data.get(offset..offset + 20)?;
        let tag = u32::from_be_bytes(entry[0..4].try_into().ok()?);
        let table_offset = u32::from_be_bytes(entry[4..8].try_into().ok()?) as usize;
        let compressed_length = u32::from_be_bytes(entry[8..12].try_into().ok()?) as usize;
        let original_length = u32::from_be_bytes(entry[12..16].try_into().ok()?) as usize;
        let checksum = u32::from_be_bytes(entry[16..20].try_into().ok()?);
        let end = table_offset.checked_add(compressed_length)?;
        let raw = data.get(table_offset..end)?;
        let bytes = if compressed_length < original_length {
            decompress_to_vec_zlib(raw).ok()?
        } else {
            raw.to_vec()
        };
        if bytes.len() != original_length {
            return None;
        }
        tables.push((tag, checksum, bytes));
    }
    tables.sort_by_key(|(tag, _, _)| *tag);
    let header_size = 12usize.checked_add(num_tables.checked_mul(16)?)?;
    let mut out = Vec::with_capacity(header_size);
    out.extend_from_slice(&flavor.to_be_bytes());
    out.extend_from_slice(&(num_tables as u16).to_be_bytes());
    let mut search_range = 1usize;
    let mut entry_selector = 0u16;
    while search_range * 2 <= num_tables {
        search_range *= 2;
        entry_selector += 1;
    }
    let search_range = (search_range * 16) as u16;
    let range_shift = (num_tables * 16) as u16 - search_range;
    out.extend_from_slice(&search_range.to_be_bytes());
    out.extend_from_slice(&entry_selector.to_be_bytes());
    out.extend_from_slice(&range_shift.to_be_bytes());
    let mut offset = header_size;
    for (tag, checksum, bytes) in &tables {
        out.extend_from_slice(&tag.to_be_bytes());
        out.extend_from_slice(&checksum.to_be_bytes());
        out.extend_from_slice(&(offset as u32).to_be_bytes());
        out.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
        offset += (bytes.len() + 3) & !3;
    }
    for (_, _, bytes) in &tables {
        out.extend_from_slice(bytes);
        let padding = (4 - (bytes.len() % 4)) % 4;
        out.resize(out.len() + padding, 0);
    }
    Some(Some(out))
}
