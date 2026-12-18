//! The `srcset` microsyntax of `img`, `source` and `link`.
//!
//! This is a port of `ImageCandidateStrings` and its helpers from the
//! reference checker. The messages name the clipped part of the value that the
//! reference checker prints.

use crate::url;

/// The outcome of a valid `srcset` value.
pub(crate) struct Valid {
    /// True when at least one candidate string has a width descriptor.
    pub(crate) has_width: bool,
}

const CLIP_LIMIT: usize = 15;
const ELIDE_LIMIT: usize = 50;
const NO_WIDTH: i32 = -1;
const NO_DENSITY: f32 = -1.0;
const ONE: f32 = 1.0;

/// The states of the image candidate string scanner.
#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    SplittingLoop,
    Url,
    Collecting,
    InParens,
    AfterToken,
}

/// Checks one `srcset` value.
///
/// `width_required` is true when the element has a `sizes` attribute. Returns
/// the failure text after `Bad value “...” for attribute “srcset” ...: `.
pub(crate) fn check_srcset(value: &str, width_required: bool) -> Result<Valid, String> {
    if value.is_empty() {
        return Err("Must contain one or more image candidate strings.".to_owned());
    }
    let chars: Vec<char> = value.chars().collect();
    let mut urls: Vec<String> = Vec::new();
    let mut widths: Vec<i32> = Vec::new();
    let mut denses: Vec<f32> = Vec::new();
    let mut url = String::new();
    let mut tok = String::new();
    let mut extract = String::new();
    let mut waiting = true;
    let mut ix: usize = 0;
    let mut state = State::SplittingLoop;
    let mut i: isize = 0;
    while i >= 0 && (i as usize) < chars.len() {
        let index = i as usize;
        let c = chars[index];
        extract.push(c);
        let eof = index == chars.len() - 1;
        if state == State::SplittingLoop {
            if is_whitespace(c) {
                i += 1;
                continue;
            }
            if c == ',' {
                if urls.is_empty() {
                    return Err("Starts with empty image-candidate string.".to_owned());
                }
                if waiting {
                    err_empty(&extract)?;
                }
                comma_handler(&extract)?;
                waiting = true;
                url.clear();
                i += 1;
                continue;
            }
            state = State::Url;
        }
        match state {
            State::SplittingLoop => {}
            State::Url => {
                waiting = false;
                if eof || is_whitespace(c) {
                    if !is_whitespace(c) {
                        url.push(c);
                    }
                    state = State::Collecting;
                    if ends_with_comma(&url)? {
                        url.pop();
                        waiting = true;
                        state = State::SplittingLoop;
                    }
                    check_url(&url)?;
                    urls.push(url.clone());
                    url.clear();
                    tok.clear();
                    if eof || waiting {
                        adjust_widths(&urls, &mut widths, ix, width_required)?;
                        adjust_denses(&urls, &mut denses, ix)?;
                        ix += 1;
                    }
                } else {
                    url.push(c);
                }
            }
            State::Collecting => {
                if is_whitespace(c) {
                    check_token(
                        Token {
                            tok: &tok,
                            extract: &extract,
                            urls: &urls,
                            ix,
                            width_required,
                        },
                        &mut widths,
                        &mut denses,
                    )?;
                    tok.clear();
                    state = State::AfterToken;
                } else if c == ',' {
                    check_token(
                        Token {
                            tok: &tok,
                            extract: &extract,
                            urls: &urls,
                            ix,
                            width_required,
                        },
                        &mut widths,
                        &mut denses,
                    )?;
                    ix += 1;
                    waiting = true;
                    state = State::SplittingLoop;
                } else if c == '(' {
                    tok.push(c);
                    state = State::InParens;
                } else if eof {
                    tok.push(c);
                    check_token(
                        Token {
                            tok: &tok,
                            extract: &extract,
                            urls: &urls,
                            ix,
                            width_required,
                        },
                        &mut widths,
                        &mut denses,
                    )?;
                    break;
                } else {
                    tok.push(c);
                }
            }
            State::InParens => {
                if c == ')' {
                    tok.push(c);
                    tok.push(c);
                    if eof {
                        check_token(
                            Token {
                                tok: &tok,
                                extract: &extract,
                                urls: &urls,
                                ix,
                                width_required,
                            },
                            &mut widths,
                            &mut denses,
                        )?;
                        break;
                    }
                    state = State::Collecting;
                } else if eof {
                    return Err(format!(
                        "Expected right parenthesis character but found {} at {}.",
                        code(&tok),
                        clip(&extract)
                    ));
                } else {
                    tok.push(c);
                }
            }
            State::AfterToken => {
                if is_whitespace(c) {
                    if eof {
                        check_token(
                            Token {
                                tok: &tok,
                                extract: &extract,
                                urls: &urls,
                                ix,
                                width_required,
                            },
                            &mut widths,
                            &mut denses,
                        )?;
                        break;
                    }
                } else {
                    i -= 1;
                    extract.pop();
                    state = State::Collecting;
                }
            }
        }
        i += 1;
    }
    check_widths(&widths, &urls)?;
    if waiting {
        return Err("Ends with empty image-candidate string.".to_owned());
    }
    Ok(Valid {
        has_width: widths.iter().any(|w| *w != NO_WIDTH),
    })
}

/// Checks the URL part against the URL datatype.
fn check_url(url: &str) -> Result<(), String> {
    if let Some(failure) = url::check_iri_ref(url, false) {
        return Err(format!(
            "Bad image-candidate URL: “{url}”: {}",
            failure.message
        ));
    }
    Ok(())
}

/// Handles a trailing comma and errors on repeated commas.
fn comma_handler(text: &str) -> Result<usize, String> {
    if !text.ends_with(',') {
        return Ok(text.len());
    }
    let chars: Vec<char> = text.chars().collect();
    let mut index = chars.len() as isize - 2;
    while index > 0 {
        if chars[index as usize] != ',' {
            break;
        }
        err_empty(text)?;
        index -= 1;
    }
    Ok(chars.len() - 1)
}

/// Returns true when the URL ends with a comma.
fn ends_with_comma(text: &str) -> Result<bool, String> {
    let end = comma_handler(text)?;
    Ok(end == text.chars().count() - 1)
}

/// One descriptor token being checked, and the state of the scan that made it.
struct Token<'a> {
    /// The descriptor token.
    tok: &'a str,
    /// The value read so far, used in error messages.
    extract: &'a str,
    /// The URLs already read from the value.
    urls: &'a [String],
    /// The index of the candidate string in the value.
    ix: usize,
    /// True when the element has a `sizes` attribute.
    width_required: bool,
}

/// Checks one descriptor token.
fn check_token(
    token: Token<'_>,
    widths: &mut Vec<i32>,
    denses: &mut Vec<f32>,
) -> Result<(), String> {
    let Token {
        tok,
        extract,
        urls,
        ix,
        width_required,
    } = token;
    if tok.is_empty() {
        return Ok(());
    }
    if widths.len() > ix || denses.len() > ix {
        return Err(format!(
            "Expected single descriptor but found extraneous descriptor {} at {}.",
            code(tok),
            clip(extract)
        ));
    }
    let first = tok.chars().next().unwrap_or('\0');
    let last = tok.chars().last().unwrap_or('\0');
    if last != 'w' && width_required {
        return err_not_width(tok, extract);
    }
    if last != 'w' && last != 'x' {
        return Err(format!(
            "Expected number followed by {} or {} but found {} at {}.",
            code("w"),
            code("x"),
            code(tok),
            clip(extract)
        ));
    }
    let num: String = tok.chars().take(tok.chars().count() - 1).collect();
    if first == '-' {
        return err_not_gt_zero(&num, extract);
    }
    if first == '+' {
        return Err(format!(
            "Expected number without leading plus sign but found {} at {}.",
            code(&num),
            clip(extract)
        ));
    }
    if last == 'w' {
        let width = match num.parse::<i32>() {
            Ok(width) => width,
            Err(_) => {
                return Err(format!(
                    "Expected integer but found {} at {}.",
                    code(&num),
                    clip(extract)
                ));
            }
        };
        if width <= 0 {
            return err_not_gt_zero(&num, extract);
        }
        if let Some(pos) = widths.iter().position(|w| *w == width) {
            let other = urls.get(pos).map(String::as_str).unwrap_or("");
            return err_same_width(urls.get(ix).map(String::as_str).unwrap_or(""), other);
        }
        widths.push(width);
        denses.push(NO_DENSITY);
    }
    if last == 'x' {
        if let Err(message) = check_positive_float(&num) {
            return err_from_other(
                &format!("Bad positive floating point number: {message}"),
                extract,
            );
        }
        let density: f32 = num.parse().unwrap_or(f32::NAN);
        if let Some(pos) = denses.iter().position(|d| *d == density) {
            let other = urls.get(pos).map(String::as_str).unwrap_or("");
            return err_same_density(urls.get(ix).map(String::as_str).unwrap_or(""), other);
        }
        denses.push(density);
        widths.push(NO_WIDTH);
    }
    Ok(())
}

/// The error for a descriptor that is not a width descriptor.
fn err_not_width(tok: &str, extract: &str) -> Result<(), String> {
    Err(format!(
        "Expected width descriptor but found {} at {}. (When the “sizes” attribute is present, all image candidate strings must specify a width.)",
        code(tok),
        clip(extract)
    ))
}

/// Checks that widths are all present or all absent.
fn check_widths(widths: &[i32], urls: &[String]) -> Result<(), String> {
    let no_width_count = widths.iter().filter(|w| **w == NO_WIDTH).count();
    if no_width_count != 0 && no_width_count != widths.len() {
        let no_width = widths.iter().position(|w| *w == NO_WIDTH).unwrap_or(0);
        let max_index = widths
            .iter()
            .enumerate()
            .max_by_key(|(_, w)| **w)
            .map(|(index, _)| index)
            .unwrap_or(0);
        let url1 = urls.get(no_width).map(String::as_str).unwrap_or("");
        let url2 = urls.get(max_index).map(String::as_str).unwrap_or("");
        return err_no_width(url1, Some(url2));
    }
    Ok(())
}

/// Adds the implicit density when one candidate has none.
fn adjust_widths(
    urls: &[String],
    widths: &mut Vec<i32>,
    ix: usize,
    width_required: bool,
) -> Result<(), String> {
    let missing = widths.len() == ix
        || (!widths.is_empty() && widths.len() > ix && widths.get(ix) == Some(&NO_WIDTH));
    if missing {
        if width_required {
            return err_no_width(urls.get(ix).map(String::as_str).unwrap_or(""), None);
        } else if widths.len() == ix {
            widths.push(NO_WIDTH);
        }
    }
    Ok(())
}

/// Adds the default density of one when a candidate has none.
fn adjust_denses(urls: &[String], denses: &mut Vec<f32>, ix: usize) -> Result<(), String> {
    if denses.len() == ix {
        if let Some(pos) = denses.iter().position(|d| *d == ONE) {
            let other = urls.get(pos).map(String::as_str).unwrap_or("");
            return err_same_density(urls.get(ix).map(String::as_str).unwrap_or(""), other);
        }
        denses.push(ONE);
    }
    Ok(())
}

/// Builds the empty candidate error.
fn err_empty(extract: &str) -> Result<(), String> {
    Err(format!(
        "Empty image-candidate string at {}.",
        clip(extract)
    ))
}

/// Builds an error whose message comes from another datatype.
fn err_from_other(message: &str, extract: &str) -> Result<(), String> {
    let stripped = message.strip_suffix('.').unwrap_or(message);
    Err(format!("{stripped} at {}.", clip(extract)))
}

/// Builds the number greater than zero error.
fn err_not_gt_zero(num: &str, extract: &str) -> Result<(), String> {
    Err(format!(
        "Expected number greater than zero but found {} at {}.",
        code(num),
        clip(extract)
    ))
}

/// Builds the duplicate width error.
fn err_same_width(url1: &str, url2: &str) -> Result<(), String> {
    Err(format!(
        "Width for image {} is identical to width for image {}.",
        elide(url1),
        elide(url2)
    ))
}

/// Builds the duplicate density error.
fn err_same_density(url1: &str, url2: &str) -> Result<(), String> {
    Err(format!(
        "Density for image {} is identical to density for image {}.",
        elide(url1),
        elide(url2)
    ))
}

/// Builds the missing width error.
fn err_no_width(url1: &str, url2: Option<&str>) -> Result<(), String> {
    let mut message = format!("No width specified for image {}.", elide(url1));
    if let Some(url2) = url2 {
        message.push_str(&format!(
            " (Because one or more image candidate strings specify a width (e.g., the string for image {})",
            elide(url2)
        ));
    } else {
        message.push_str(" (When the “sizes” attribute is present");
    }
    message.push_str(", all image candidate strings must specify a width.)");
    Err(message)
}

/// Checks a positive floating point number with exponent.
fn check_positive_float(value: &str) -> Result<(), String> {
    let chars: Vec<char> = value.chars().collect();
    let mut state = FloatState::AtStart;
    let mut zero = true;
    for (index, &c) in chars.iter().enumerate() {
        match state {
            FloatState::AtStart => {
                if c == '-' {
                    return Err(format_pos_error(
                        index,
                        "A positive floating point number cannot start with the minus sign.",
                    ));
                } else if c == '.' {
                    state = FloatState::DotSeen;
                } else if c.is_ascii_digit() {
                    if c != '0' {
                        zero = false;
                    }
                    state = FloatState::IntegerDigits;
                } else {
                    return Err(format_pos_error_ch(index, "Expected a digit but saw ", c));
                }
            }
            FloatState::ExponentSignSeen => {
                if c.is_ascii_digit() {
                    state = if state == FloatState::ExponentSignSeen {
                        FloatState::ExponentDigits
                    } else {
                        FloatState::IntegerDigits
                    };
                } else {
                    return Err(format_pos_error_ch(index, "Expected a digit but saw ", c));
                }
            }
            FloatState::IntegerDigits => {
                if c == '.' {
                    state = FloatState::DotSeen;
                } else if c == 'e' || c == 'E' {
                    state = FloatState::ESeen;
                } else if c.is_ascii_digit() {
                    if c != '0' {
                        zero = false;
                    }
                } else {
                    return Err(format_pos_error_ch(
                        index,
                        "Expected a decimal point, “e”, “E” or a digit but saw ",
                        c,
                    ));
                }
            }
            FloatState::DotSeen => {
                if c.is_ascii_digit() {
                    if c != '0' {
                        zero = false;
                    }
                    state = FloatState::DecimalDigits;
                } else {
                    return Err(format_pos_error_ch(
                        index,
                        "Expected a digit after the decimal point but saw ",
                        c,
                    ));
                }
            }
            FloatState::DecimalDigits => {
                if c.is_ascii_digit() {
                    if c != '0' {
                        zero = false;
                    }
                } else if c == 'e' || c == 'E' {
                    state = FloatState::ESeen;
                } else {
                    return Err(format_pos_error_ch(
                        index,
                        "Expected “e”, “E” or a digit but saw ",
                        c,
                    ));
                }
            }
            FloatState::ESeen => {
                if c == '-' || c == '+' {
                    state = FloatState::ExponentSignSeen;
                } else if c.is_ascii_digit() {
                    state = FloatState::ExponentDigits;
                } else {
                    return Err(format_pos_error_ch(
                        index,
                        "Expected a minus sign, a plus sign or a digit but saw ",
                        c,
                    ));
                }
            }
            FloatState::ExponentDigits => {
                if !c.is_ascii_digit() {
                    return Err(format_pos_error_ch(index, "Expected a digit but saw ", c));
                }
            }
        }
    }
    match state {
        FloatState::IntegerDigits | FloatState::DecimalDigits | FloatState::ExponentDigits => {
            if zero {
                return Err("Zero is not a valid positive floating point number.".to_owned());
            }
            Ok(())
        }
        FloatState::AtStart => {
            Err("The empty string is not a valid positive floating point number.".to_owned())
        }
        FloatState::DotSeen => {
            Err("A positive floating point number must not end with the decimal point.".to_owned())
        }
        FloatState::ESeen => {
            Err("A positive floating point number must not end with the exponent “e”.".to_owned())
        }
        FloatState::ExponentSignSeen => Err(
            "A positive floating point number must not end with only a sign in the exponent."
                .to_owned(),
        ),
    }
}

/// The states of the positive floating point number parser.
#[derive(Clone, Copy, PartialEq, Eq)]
enum FloatState {
    AtStart,
    IntegerDigits,
    DotSeen,
    DecimalDigits,
    ESeen,
    ExponentSignSeen,
    ExponentDigits,
}

/// Formats an error with a character without a position prefix.
fn format_pos_error(index: usize, message: &str) -> String {
    let _ = index;
    message.to_owned()
}

/// Formats an error with a quoted bad character.
fn format_pos_error_ch(index: usize, head: &str, c: char) -> String {
    let _ = index;
    format!("{head}“{c}” instead.")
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

/// Elides the middle of a URL when it is long.
fn elide(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() < ELIDE_LIMIT {
        return code(text);
    }
    let half = ELIDE_LIMIT / 2;
    let head: String = chars[..half].iter().collect();
    let tail: String = chars[chars.len() - half..].iter().collect();
    code(&format!("{head}…{tail}"))
}
