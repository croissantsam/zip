//! Line breaking and hanging punctuation rules.

use super::types::Line;

/// Reports whether a line may break between two adjacent glyphs, as UAX14
/// allows between two East Asian wide characters that are not Hangul.
pub(crate) fn breaks_between(before: char, after: char) -> bool {
    fn wide(character: char) -> bool {
        let code = character as u32;
        !matches!(code, 0x1100..=0x11FF | 0x3130..=0x318F | 0xAC00..=0xD7AF)
            && matches!(
                code,
                0x2E80..=0xA4CF | 0xF900..=0xFAFF | 0xFE30..=0xFE4F | 0xFF00..=0xFFEF | 0x20000..=0x3FFFD
            )
    }
    wide(before) && wide(after)
}

/// Reports whether a character is opening punctuation for `hanging-punctuation`.
pub(super) fn opens(character: char) -> bool {
    matches!(
        character,
        '(' | '['
            | '{'
            | '\u{2018}'
            | '\u{201C}'
            | '\u{00AB}'
            | '\u{2039}'
            | '\u{3008}'
            | '\u{300A}'
            | '\u{300C}'
            | '\u{300E}'
            | '\u{3010}'
            | '\u{3014}'
            | '\u{3016}'
            | '\u{3018}'
            | '\u{FF08}'
            | '\u{FF3B}'
            | '\u{FF5B}'
    )
}

/// Reports whether a character is closing punctuation for `hanging-punctuation`.
pub(super) fn closes(character: char) -> bool {
    matches!(
        character,
        ')' | ']'
            | '}'
            | '.'
            | ','
            | ':'
            | ';'
            | '!'
            | '?'
            | '"'
            | '\''
            | '\u{2019}'
            | '\u{201D}'
            | '\u{00BB}'
            | '\u{203A}'
            | '\u{3001}'
            | '\u{3002}'
            | '\u{3009}'
            | '\u{300B}'
            | '\u{300D}'
            | '\u{300F}'
            | '\u{3011}'
            | '\u{3015}'
            | '\u{3017}'
            | '\u{3019}'
            | '\u{FF09}'
            | '\u{FF3D}'
            | '\u{FF5D}'
    )
}

/// Hangs opening punctuation at the start of the first line into the margin.
pub(super) fn hang_first(line: &mut Line) {
    let Some(first) = line.placed.first() else {
        return;
    };
    if !first.character.is_some_and(opens) || first.style.left_border > 0.0 {
        return;
    }
    if line
        .placed
        .iter()
        .take_while(|placed| placed.character.is_none())
        .any(|placed| {
            !placed.glyph
                && placed.control.is_none()
                && placed.inline.is_none()
                && !placed.space
                && placed.width != 0.0
        })
    {
        return;
    }
    let width = first.width;
    for placed in &mut line.placed {
        placed.x -= width;
    }
    line.width = (line.width - width).max(0.0);
}

/// Hangs closing punctuation at the end of the last line into the margin.
pub(super) fn hang_last(line: &mut Line) {
    let Some(last) = line.placed.iter_mut().rev().find(|placed| placed.glyph) else {
        return;
    };
    if !last.character.is_some_and(closes) || last.style.right_border > 0.0 {
        return;
    }
    let index = line
        .placed
        .iter()
        .rposition(|placed| placed.character.is_some_and(closes));
    if let Some(index) = index {
        let blocked = line.placed[index + 1..].iter().any(|placed| {
            !placed.glyph
                && placed.control.is_none()
                && placed.inline.is_none()
                && !placed.space
                && placed.width != 0.0
        });
        if blocked {
            return;
        }
        let width = line.placed[index].width;
        line.width = (line.width - width).max(0.0);
    }
}
