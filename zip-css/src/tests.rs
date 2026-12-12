//! Tests for the tokenizer and the parser.

use crate::{decode_escapes, parse_stylesheet, tokenize, TokenKind};

/// Returns the token classes of one input.
fn kinds(input: &str) -> Vec<TokenKind> {
    tokenize(input).iter().map(|token| token.kind).collect()
}

/// Returns the raw text of every token.
fn texts(input: &str) -> Vec<&str> {
    tokenize(input).iter().map(|token| token.text).collect()
}

#[test]
fn tokens_cover_the_whole_input() {
    let input = "a{color:red/* c */}url(x y)@media 'q' 1.5e3px;";
    let covered: String = texts(input).concat();
    assert_eq!(covered, input);
    assert!(!tokenize(input).is_empty());
    assert!(tokenize("").is_empty());
}

#[test]
fn tokenizes_identifiers_and_punctuation() {
    assert_eq!(
        kinds("a-b { color: red; }"),
        vec![
            TokenKind::Ident,
            TokenKind::Whitespace,
            TokenKind::LeftBrace,
            TokenKind::Whitespace,
            TokenKind::Ident,
            TokenKind::Colon,
            TokenKind::Whitespace,
            TokenKind::Ident,
            TokenKind::Semicolon,
            TokenKind::Whitespace,
            TokenKind::RightBrace,
        ]
    );
    assert_eq!(kinds("--main-width")[0], TokenKind::Ident);
    assert_eq!(kinds("!")[0], TokenKind::Delim('!'));
}

#[test]
fn tokenizes_functions_and_at_keywords() {
    assert_eq!(
        kinds("rgba(0, 0, 0, 0.5)"),
        vec![
            TokenKind::Function,
            TokenKind::Number { integer: true },
            TokenKind::Comma,
            TokenKind::Whitespace,
            TokenKind::Number { integer: true },
            TokenKind::Comma,
            TokenKind::Whitespace,
            TokenKind::Number { integer: true },
            TokenKind::Comma,
            TokenKind::Whitespace,
            TokenKind::Number { integer: false },
            TokenKind::RightParen,
        ]
    );
    let tokens = tokenize("@media");
    assert_eq!(tokens.as_slice()[0].kind, TokenKind::AtKeyword);
    assert_eq!(tokens.as_slice()[0].at_keyword_name(), Some("media"));
    let function = tokenize("calc(").as_slice()[0];
    assert_eq!(function.function_name(), Some("calc"));
}

#[test]
fn tokenizes_hash_tokens() {
    let colour = tokenize("#fff").as_slice()[0];
    assert_eq!(colour.kind, TokenKind::Hash { id: true });
    assert_eq!(colour.hash_name(), Some("fff"));
    let numeric = tokenize("#1a2b3c").as_slice()[0];
    assert_eq!(numeric.kind, TokenKind::Hash { id: false });
    assert_eq!(kinds("#")[0], TokenKind::Delim('#'));
}

#[test]
fn tokenizes_strings_and_reports_unclosed_ones() {
    assert_eq!(kinds("\"a b\"")[0], TokenKind::String { unclosed: false });
    assert_eq!(kinds("'a\\' b'")[0], TokenKind::String { unclosed: false });
    assert_eq!(kinds("\"open")[0], TokenKind::String { unclosed: true });
    assert_eq!(
        kinds("\"line\nbreak\"")[0],
        TokenKind::String { unclosed: true }
    );
    assert_eq!(texts("\"a b\""), vec!["\"a b\""]);
}

#[test]
fn tokenizes_url_tokens() {
    assert_eq!(kinds("url(image.png)"), vec![TokenKind::Url]);
    assert_eq!(texts("url(image.png)"), vec!["url(image.png)"]);
    assert_eq!(kinds("url( padded.png )"), vec![TokenKind::Url]);
    assert_eq!(
        kinds("url( 'x' )"),
        vec![
            TokenKind::Function,
            TokenKind::Whitespace,
            TokenKind::String { unclosed: false },
            TokenKind::Whitespace,
            TokenKind::RightParen,
        ]
    );
    assert_eq!(kinds("url(a b)"), vec![TokenKind::BadUrl]);
    assert_eq!(kinds("url(a"), vec![TokenKind::Url]);
}

#[test]
fn tokenizes_numbers_and_units() {
    assert_eq!(kinds("1"), vec![TokenKind::Number { integer: true }]);
    assert_eq!(kinds("-1.5"), vec![TokenKind::Number { integer: false }]);
    assert_eq!(kinds("1e3"), vec![TokenKind::Number { integer: false }]);
    assert_eq!(kinds(".5"), vec![TokenKind::Number { integer: false }]);
    assert_eq!(kinds("50%"), vec![TokenKind::Percentage]);
    assert_eq!(kinds("12px"), vec![TokenKind::Dimension]);
    assert_eq!(kinds("-"), vec![TokenKind::Delim('-')]);
}

#[test]
fn tokenizes_comment_cdo_and_cdc() {
    assert_eq!(kinds("/* x */"), vec![TokenKind::Comment]);
    assert_eq!(kinds("/* open"), vec![TokenKind::Comment]);
    assert_eq!(
        kinds("<!-- -->"),
        vec![TokenKind::Cdo, TokenKind::Whitespace, TokenKind::Cdc]
    );
}

#[test]
fn decodes_escapes() {
    assert_eq!(decode_escapes("\\62 c"), "bc");
    assert_eq!(decode_escapes("a\\\nb"), "ab");
    assert_eq!(decode_escapes("\\1F600"), "\u{1f600}");
    assert_eq!(decode_escapes("plain"), "plain");
    assert_eq!(decode_escapes("trailing\\"), "trailing\\");
    assert_eq!(decode_escapes("\\0"), "\u{fffd}");
}

#[test]
fn parses_a_rule_with_declarations() {
    let stylesheet = parse_stylesheet("a { color: red; width: 10px }").expect("stylesheet");
    let rules = stylesheet.rules();
    assert_eq!(rules.len(), 1);
    assert_eq!(rules[0].prelude(), "a");
    let declarations = rules[0].declarations();
    assert_eq!(declarations.len(), 2);
    assert_eq!(declarations[0].name(), "color");
    assert_eq!(declarations[0].value(), "red");
    assert!(!declarations[0].is_important());
    assert_eq!(declarations[1].name(), "width");
    assert_eq!(declarations[1].value(), "10px");
}

#[test]
fn marks_important_declarations() {
    let stylesheet =
        parse_stylesheet("a { color: red !important; margin: 0!important }").expect("stylesheet");
    let declarations = stylesheet.rules()[0].declarations();
    assert_eq!(declarations[0].value(), "red");
    assert!(declarations[0].is_important());
    assert_eq!(declarations[1].value(), "0");
    assert!(declarations[1].is_important());
}

#[test]
fn keeps_at_rules_raw() {
    let stylesheet = parse_stylesheet("@media screen { a { color: red } }").expect("stylesheet");
    assert!(stylesheet.rules().is_empty());
    let at_rules = stylesheet.at_rules();
    assert_eq!(at_rules.len(), 1);
    assert_eq!(at_rules[0].name(), "media");
    assert_eq!(at_rules[0].prelude(), "screen");
    assert_eq!(at_rules[0].block(), Some(" a { color: red } "));

    let statement = parse_stylesheet("@charset \"utf-8\";").expect("stylesheet");
    assert_eq!(statement.at_rules()[0].prelude(), "\"utf-8\"");
    assert_eq!(statement.at_rules()[0].block(), None);
}

#[test]
fn tolerates_common_errors() {
    let empty = parse_stylesheet("").expect("stylesheet");
    assert!(empty.is_empty());

    let unclosed = parse_stylesheet("a { color: red").expect("stylesheet");
    assert_eq!(unclosed.rules()[0].declarations().len(), 1);

    let broken = parse_stylesheet("a { color red; width: 2px }").expect("stylesheet");
    let declarations = broken.rules()[0].declarations();
    assert_eq!(declarations.len(), 1);
    assert_eq!(declarations[0].name(), "width");

    let empty_value = parse_stylesheet("a { color: }").expect("stylesheet");
    assert!(empty_value.rules()[0].declarations().is_empty());

    let no_block = parse_stylesheet("a").expect("stylesheet");
    assert!(no_block.is_empty());
}

#[test]
fn stops_at_excessive_nesting() {
    let mut input = String::from("a");
    input.push_str(&"(".repeat(80));
    input.push_str(&")".repeat(80));
    input.push_str(" { color: red }");
    assert!(parse_stylesheet(&input).is_err());
}
