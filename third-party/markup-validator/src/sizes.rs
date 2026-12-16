//! The `sizes` microsyntax of `img`, `source` and `link`.
//!
//! This is a port of `SourceSizeList` of the reference checker, with the
//! length units and the media condition checks that the pinned WPT messages
//! describe.

const CLIP_LIMIT: usize = 25;

/// The length units accepted by the reference checker at the pin.
const LENGTH_UNITS: &[&str] = &[
    "em", "ex", "ch", "rem", "vw", "vh", "vmin", "vmax", "cm", "mm", "q", "in", "pc", "pt", "px",
];

/// The CSS function names accepted in a source size value.
const FUNCTION_NAMES: &[&str] = &[
    "calc", "min", "max", "clamp", "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "pow",
    "sqrt", "hypot", "log", "exp", "abs", "sign",
];

/// The text that lists the valid length units.
const VALID_UNITS: &str =
    "“em”, “ex”, “ch”, “rem”, “vw”, “vh”, “vmin”, “vmax”, “cm”, “mm”, “q”, “in”, “pc”, “pt”, “px”";

/// The states of the CSS comment remover.
#[derive(Clone, Copy, PartialEq, Eq)]
enum CommentState {
    InSize,
    AfterSlash,
    InComment,
    InCommentAfterAsterisk,
}

/// Checks one `sizes` value. Returns the text after `Bad source size list: `.
pub(crate) fn check_sizes(value: &str) -> Option<String> {
    if value.is_empty() {
        return Some("Must not be empty.".to_owned());
    }
    let chars: Vec<char> = value.chars().collect();
    let mut offset = 0usize;
    let mut is_first = true;
    let mut unparsed = String::new();
    let mut extract = String::new();
    let mut paren_depth = 0i32;
    for (index, &c) in chars.iter().enumerate() {
        extract.push(c);
        if c == '(' {
            paren_depth += 1;
        } else if c == ')' {
            paren_depth -= 1;
        } else if c == ',' && paren_depth == 0 {
            let chunk: String = chars[offset..index].iter().collect();
            if let Err(message) = check_invalid_comments(&chunk, &extract) {
                return Some(message);
            }
            unparsed.push_str(&chunk);
            unparsed = match remove_comments(&unparsed, &extract) {
                Ok(cleaned) => cleaned,
                Err(message) => return Some(message),
            };
            if let Err(message) = check_size(&unparsed, &extract, is_first, false) {
                return Some(message);
            }
            is_first = false;
            unparsed.clear();
            offset = index + 1;
        }
    }
    let chunk: String = chars[offset..].iter().collect();
    if let Err(message) = check_invalid_comments(&chunk, &extract) {
        return Some(message);
    }
    unparsed.push_str(&chunk);
    unparsed = match remove_comments(&unparsed, &extract) {
        Ok(cleaned) => cleaned,
        Err(message) => return Some(message),
    };
    check_size(&unparsed, &extract, is_first, true).err()
}

/// Checks one source size after its comments are removed.
fn check_size(unparsed: &str, extract: &str, is_first: bool, is_last: bool) -> Result<(), String> {
    let mut size_text = unparsed.trim_matches(is_whitespace).to_owned();
    if size_text.is_empty() {
        return err_empty(is_first, is_last, extract);
    }
    if size_text.ends_with(')') {
        return check_function(&size_text, extract, is_last);
    }
    let start = last_space_index(&size_text);
    let size: String = size_text[start..].to_owned();
    if size.parse::<f32>().is_ok_and(|value| value == 0.0) {
        return Ok(());
    }
    let units = get_units(&size);
    let num: String = size
        .chars()
        .take(size.chars().count() - units.chars().count())
        .collect();
    let mut size_is_less_than_zero = false;
    if let Err(message) = check_css_number_token(&num) {
        return err_from_other(&format!("Bad CSS number token: {message}"), extract);
    }
    if num.parse::<f64>().is_ok_and(|value| value < 0.0) {
        size_is_less_than_zero = true;
    }
    if size_is_less_than_zero {
        return Err(format!(
            "Expected positive size value but found {} at {}.",
            code(&size),
            clip(extract)
        ));
    }
    if !LENGTH_UNITS.contains(&units.as_str()) {
        return err_not_units(&units, extract);
    }
    size_text.truncate(start);
    let rest = size_text.trim_end_matches(is_whitespace);
    if rest.is_empty() {
        if !is_last {
            return Err(format!(
                "Expected media condition before “” at {}.",
                clip(extract)
            ));
        }
        return Ok(());
    }
    if !check_media_condition(rest) {
        return err_from_other("Bad media condition: Parse Error.", extract);
    }
    Ok(())
}

/// Checks a source size written as a CSS function call.
fn check_function(text: &str, extract: &str, is_last: bool) -> Result<(), String> {
    let chars: Vec<char> = text.chars().collect();
    let mut position = chars.len() as isize - 1;
    let mut open = 1;
    while open > 0 {
        if position == 0 {
            return Err(format!("Mismatched parentheses in {}.", clip(extract)));
        }
        position -= 1;
        let c = chars[position as usize];
        if c == '(' {
            open -= 1;
        } else if c == ')' {
            open += 1;
        }
    }
    let first_paren = position as usize;
    let before: String = chars[..first_paren].iter().collect();
    let name = function_name_from_tail(&before);
    let name_start = before.chars().count() - name.chars().count();
    if name.is_empty() {
        return err_not_function_name("", extract);
    }
    if !is_last && name_start == 0 {
        return Err(format!(
            "Expected media condition before “” at {}.",
            clip(extract)
        ));
    }
    if name_start != 0 {
        let previous = before.chars().nth(name_start - 1).unwrap_or(' ');
        if !is_whitespace(previous) {
            return Err(format!(
                "There must be a whitespace between media query and a function at {}.",
                clip(extract)
            ));
        }
    }
    if !FUNCTION_NAMES.contains(&name.to_ascii_lowercase().as_str()) {
        return err_not_function_name(&name, extract);
    }
    Ok(())
}

/// Returns the function name at the end of a slice.
fn function_name_from_tail(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    for index in (0..chars.len()).rev() {
        let c = chars[index];
        if is_whitespace(c) || c == ')' {
            return chars[index + 1..].iter().collect();
        }
    }
    text.to_owned()
}

/// Reports a CSS comment that sits in a bad place.
fn check_invalid_comments(chunk: &str, extract: &str) -> Result<(), String> {
    if chunk.contains("+/") {
        return Err(format!(
            "Expected number but found {} at {}.",
            code("+/"),
            clip(extract)
        ));
    }
    if chunk.contains("-/") {
        return Err(format!(
            "Expected number but found {} at {}.",
            code("-/"),
            clip(extract)
        ));
    }
    for unit in LENGTH_UNITS {
        let needle = format!("/{unit}");
        if chunk.contains(&needle) {
            return Err(format!(
                "Expected units (one of {VALID_UNITS}) but found {} at {}.",
                code(&needle),
                clip(extract)
            ));
        }
    }
    Ok(())
}

/// Removes CSS comments from one source size.
fn remove_comments(text: &str, extract: &str) -> Result<String, String> {
    if !text.contains("/*") {
        return Ok(text.to_owned());
    }
    let chars: Vec<char> = text.chars().collect();
    let mut result = String::new();
    let mut state = CommentState::InSize;
    for &c in &chars {
        match state {
            CommentState::InSize => {
                if c == '/' {
                    result.push('/');
                    state = CommentState::AfterSlash;
                } else {
                    result.push(c);
                }
            }
            CommentState::AfterSlash => {
                if c == '*' {
                    result.pop();
                    state = CommentState::InComment;
                } else {
                    result.push(c);
                }
            }
            CommentState::InComment => {
                if c == '*' {
                    state = CommentState::InCommentAfterAsterisk;
                }
            }
            CommentState::InCommentAfterAsterisk => {
                if c == '/' {
                    state = CommentState::InSize;
                }
            }
        }
    }
    if state == CommentState::InComment || state == CommentState::InCommentAfterAsterisk {
        let trimmed = text.trim_matches(is_whitespace);
        return Err(format!(
            "Unclosed comment in {} at {}.",
            code(trimmed),
            clip(extract)
        ));
    }
    Ok(result)
}

/// Returns the index after the last whitespace character, or zero.
fn last_space_index(text: &str) -> usize {
    let chars: Vec<char> = text.chars().collect();
    for index in (0..chars.len()).rev() {
        if is_whitespace(chars[index]) {
            return index + 1;
        }
    }
    0
}

/// Returns the unit suffix of a size value.
fn get_units(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    for index in (0..chars.len()).rev() {
        if chars[index].is_ascii_digit() {
            return chars[index + 1..].iter().collect();
        }
    }
    String::new()
}

/// Checks a media condition in a `sizes` attribute.
fn check_media_condition(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let mut index = 0;
    parse_condition(&chars, &mut index) && chars[index..].iter().all(|c| is_whitespace(*c))
}

/// Parses a media condition with its `and`/`or` chain.
fn parse_condition(chars: &[char], index: &mut usize) -> bool {
    skip_spaces(chars, index);
    if starts_with_word(chars, *index, "not") {
        *index += 3;
        skip_spaces(chars, index);
        if !parse_in_parens(chars, index) {
            return false;
        }
    } else if !parse_in_parens(chars, index) {
        return false;
    }
    loop {
        let save = *index;
        skip_spaces(chars, index);
        let Some(word) = take_word(chars, index) else {
            *index = save;
            break;
        };
        if word != "and" && word != "or" {
            *index = save;
            break;
        }
        skip_spaces(chars, index);
        let inner_ok = if starts_with_word(chars, *index, "not") {
            *index += 3;
            skip_spaces(chars, index);
            parse_in_parens(chars, index)
        } else {
            parse_in_parens(chars, index)
        };
        if !inner_ok {
            return false;
        }
    }
    true
}

/// Parses one parenthesized media condition.
fn parse_in_parens(chars: &[char], index: &mut usize) -> bool {
    if chars.get(*index) != Some(&'(') {
        return false;
    }
    let start = *index + 1;
    let mut depth = 1i32;
    let mut end = start;
    while end < chars.len() {
        match chars[end] {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    break;
                }
            }
            _ => {}
        }
        end += 1;
    }
    if depth != 0 {
        return false;
    }
    let content: Vec<char> = chars[start..end].to_vec();
    let mut inner = 0;
    skip_spaces(&content, &mut inner);
    let is_condition = starts_with_word(&content, inner, "not")
        || content.get(inner) == Some(&'(')
        || has_feature(&content[inner..]);
    if !is_condition {
        return false;
    }
    if starts_with_word(&content, inner, "not") || content.get(inner) == Some(&'(') {
        if !parse_condition(&content, &mut inner) {
            return false;
        }
        skip_spaces(&content, &mut inner);
        if inner != content.len() {
            return false;
        }
    } else if !has_feature(&content[inner..]) {
        return false;
    }
    *index = end + 1;
    true
}

/// Returns true when a slice holds a `feature: value` pair.
fn has_feature(content: &[char]) -> bool {
    let mut index = 0;
    skip_spaces(content, &mut index);
    if !content
        .get(index)
        .is_some_and(|c| c.is_ascii_alphabetic() || *c == '-')
    {
        return false;
    }
    while content
        .get(index)
        .is_some_and(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
    {
        index += 1;
    }
    if content.get(index) != Some(&':') {
        return false;
    }
    let value = &content[index + 1..];
    let value: String = value.iter().collect();
    let trimmed = value.trim_matches(is_whitespace);
    if trimmed.is_empty() {
        return false;
    }
    let mut depth = 0i32;
    for c in trimmed.chars() {
        match c {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth < 0 {
                    return false;
                }
            }
            '}' | '{' | ';' => return false,
            _ => {}
        }
    }
    depth == 0
}

/// Skips whitespace at an index.
fn skip_spaces(chars: &[char], index: &mut usize) {
    while chars.get(*index).is_some_and(|c| is_whitespace(*c)) {
        *index += 1;
    }
}

/// Reads a lowercase word token, or leaves the index untouched.
fn take_word(chars: &[char], index: &mut usize) -> Option<String> {
    let start = *index;
    while chars
        .get(*index)
        .is_some_and(|c| c.is_ascii_alphabetic() || *c == '-')
    {
        *index += 1;
    }
    if *index == start {
        return None;
    }
    let word: String = chars[start..*index]
        .iter()
        .collect::<String>()
        .to_ascii_lowercase();
    Some(word)
}

/// Returns true when a word starts at an index.
fn starts_with_word(chars: &[char], index: usize, word: &str) -> bool {
    let word_chars: Vec<char> = word.chars().collect();
    if index + word_chars.len() > chars.len() {
        return false;
    }
    if chars[index..index + word_chars.len()] != word_chars[..] {
        return false;
    }
    let after = chars.get(index + word_chars.len());
    !after.is_some_and(|c| c.is_ascii_alphanumeric() || *c == '-')
}

/// Checks a CSS number token.
fn check_css_number_token(value: &str) -> Result<(), String> {
    if value.is_empty() {
        return Err("The empty string is not a valid CSS number token.".to_owned());
    }
    let chars: Vec<char> = value.chars().collect();
    let mut state = CssState::AtStart;
    for &c in &chars {
        match state {
            CssState::AtStart => {
                if c == '-' {
                    state = CssState::MinusSeen;
                } else if c == '+' {
                    state = CssState::PlusSeen;
                } else if c == '.' {
                    state = CssState::DotSeen;
                } else if c.is_ascii_digit() {
                    state = CssState::IntegerDigits;
                } else {
                    return Err(saw("Expected a minus sign or a digit but saw ", c));
                }
            }
            CssState::MinusSeen | CssState::PlusSeen => {
                if c.is_ascii_digit() {
                    state = CssState::IntegerDigits;
                } else {
                    return Err(saw("Expected a digit but saw ", c));
                }
            }
            CssState::IntegerDigits => {
                if c == '.' {
                    state = CssState::DotSeen;
                } else if c == 'e' || c == 'E' {
                    state = CssState::ESeen;
                } else if !c.is_ascii_digit() {
                    return Err(saw(
                        "Expected a decimal point, “e”, “E” or a digit but saw ",
                        c,
                    ));
                }
            }
            CssState::DotSeen => {
                if c.is_ascii_digit() {
                    state = CssState::DecimalDigits;
                } else {
                    return Err(saw("Expected a digit after the decimal point but saw ", c));
                }
            }
            CssState::DecimalDigits => {
                if c.is_ascii_digit() {
                } else if c == 'e' || c == 'E' {
                    state = CssState::ESeen;
                } else {
                    return Err(saw("Expected “e”, “E” or a digit but saw ", c));
                }
            }
            CssState::ESeen => {
                if c == '-' || c == '+' {
                    state = CssState::ExponentSignSeen;
                } else if c.is_ascii_digit() {
                    state = CssState::ExponentDigits;
                } else {
                    return Err(saw(
                        "Expected a minus sign, a plus sign or a digit but saw ",
                        c,
                    ));
                }
            }
            CssState::ExponentSignSeen | CssState::ExponentDigits => {
                if !c.is_ascii_digit() {
                    return Err(saw("Expected a digit but saw ", c));
                }
                state = CssState::ExponentDigits;
            }
        }
    }
    match state {
        CssState::IntegerDigits | CssState::DecimalDigits | CssState::ExponentDigits => Ok(()),
        CssState::AtStart => Err("The empty string is not a valid CSS number token.".to_owned()),
        CssState::MinusSeen => {
            Err("The minus sign alone is not a valid CSS number token.".to_owned())
        }
        CssState::PlusSeen => {
            Err("The plus sign alone is not a valid CSS number token.".to_owned())
        }
        CssState::DotSeen => {
            Err("A CSS number token must not end with the decimal point.".to_owned())
        }
        CssState::ESeen => Err("A CSS number token must not end with the exponent “e”.".to_owned()),
        CssState::ExponentSignSeen => {
            Err("A CSS number token must not end with only a sign in the exponent.".to_owned())
        }
    }
}

/// The states of the CSS number token parser.
#[derive(Clone, Copy, PartialEq, Eq)]
enum CssState {
    AtStart,
    MinusSeen,
    PlusSeen,
    IntegerDigits,
    DotSeen,
    DecimalDigits,
    ESeen,
    ExponentSignSeen,
    ExponentDigits,
}

/// Builds a bad character message.
fn saw(head: &str, c: char) -> String {
    format!("{head}“{c}” instead.")
}

/// Builds an error whose message comes from another datatype.
fn err_from_other(message: &str, extract: &str) -> Result<(), String> {
    let stripped = message.strip_suffix('.').unwrap_or(message);
    Err(format!("{stripped} at {}.", clip(extract)))
}

/// Builds the empty source size error.
fn err_empty(is_first: bool, is_last: bool, extract: &str) -> Result<(), String> {
    if is_first {
        if is_last {
            Err("Must contain one or more source sizes.".to_owned())
        } else {
            Err("Starts with empty source size.".to_owned())
        }
    } else {
        Err(format!("Empty source size at {}.", clip(extract)))
    }
}

/// Builds the bad length units error.
fn err_not_units(units: &str, extract: &str) -> Result<(), String> {
    let mut message = format!("Expected units (one of {VALID_UNITS}) but found ");
    if units.is_empty() {
        message.push_str("no units");
    } else {
        message.push_str(&code(units));
    }
    message.push_str(&format!(" at {}.", clip(extract)));
    Err(message)
}

/// Builds the bad function name error.
fn err_not_function_name(name: &str, extract: &str) -> Result<(), String> {
    let names = FUNCTION_NAMES
        .iter()
        .map(|name| format!("“{name}”"))
        .collect::<Vec<_>>()
        .join(", ");
    let shown = if name.is_empty() {
        "no name".to_owned()
    } else {
        code(name)
    };
    Err(format!(
        "Expected function (one of {names}) but found {shown} at {}.",
        clip(extract)
    ))
}

/// Returns true for an HTML whitespace character.
fn is_whitespace(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\x0C' | '\n' | '\r')
}

/// Wraps a string in curly quotes.
fn code(text: &str) -> String {
    format!("“{text}”")
}

/// Clips the end of a value to the clip limit.
fn clip(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() > CLIP_LIMIT {
        let start = chars.len() - CLIP_LIMIT;
        let tail: String = chars[start..].iter().collect();
        code(&format!("…{tail}"))
    } else {
        code(text)
    }
}
