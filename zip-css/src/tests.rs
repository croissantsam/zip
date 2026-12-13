//! Tests for the tokenizer, the parser and selectors.

use crate::{
    Combinator, ElementFacts, SelectorError, Specificity, TokenKind, decode_escapes,
    parse_selector_list, parse_stylesheet, tokenize,
};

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

/// One element of a test tree, owned by [`TestTree`].
#[derive(Default)]
struct TestElement {
    name: String,
    id: Option<String>,
    classes: Vec<String>,
    attributes: Vec<(String, String)>,
    parent: Option<usize>,
}

/// A minimal element tree that implements [`ElementFacts`] for tests.
#[derive(Default)]
struct TestTree {
    elements: Vec<TestElement>,
}

impl TestTree {
    /// Appends an element under `parent`.
    fn element(&mut self, parent: Option<usize>, name: &str) -> usize {
        let index = self.elements.len();
        self.elements.push(TestElement {
            name: name.to_owned(),
            parent,
            ..TestElement::default()
        });
        index
    }

    /// Sets the identifier of an element.
    fn set_id(&mut self, node: usize, id: &str) {
        self.elements[node].id = Some(id.to_owned());
    }

    /// Adds one class to an element.
    fn add_class(&mut self, node: usize, class: &str) {
        self.elements[node].classes.push(class.to_owned());
    }

    /// Sets one attribute on an element.
    fn set_attribute(&mut self, node: usize, name: &str, value: &str) {
        self.elements[node]
            .attributes
            .push((name.to_owned(), value.to_owned()));
    }
}

impl ElementFacts for TestTree {
    type Node = usize;

    fn local_name(&self, node: Self::Node) -> Option<&str> {
        Some(&self.elements.get(node)?.name)
    }

    fn id(&self, node: Self::Node) -> Option<&str> {
        self.elements.get(node)?.id.as_deref()
    }

    fn attribute(&self, node: Self::Node, name: &str) -> Option<&str> {
        self.elements
            .get(node)?
            .attributes
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    fn has_class(&self, node: Self::Node, class: &str) -> bool {
        self.elements
            .get(node)
            .is_some_and(|element| element.classes.iter().any(|known| known == class))
    }

    fn parent(&self, node: Self::Node) -> Option<Self::Node> {
        self.elements.get(node)?.parent
    }

    fn previous_sibling(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.parent(node)?;
        (0..node)
            .rev()
            .find(|index| self.elements[*index].parent == Some(parent))
    }

    fn next_sibling(&self, node: Self::Node) -> Option<Self::Node> {
        let parent = self.parent(node)?;
        (node + 1..self.elements.len()).find(|index| self.elements[*index].parent == Some(parent))
    }

    fn element_index(&self, node: Self::Node) -> Option<u32> {
        self.local_name(node)?;
        let Some(parent) = self.parent(node) else {
            return Some(1);
        };
        let mut index = 0;
        for candidate in 0..self.elements.len() {
            if self.elements[candidate].parent == Some(parent) {
                index += 1;
                if candidate == node {
                    return Some(index);
                }
            }
        }
        None
    }

    fn same_type_index(&self, node: Self::Node) -> Option<u32> {
        let name = self.local_name(node)?;
        let Some(parent) = self.parent(node) else {
            return Some(1);
        };
        let mut index = 0;
        for candidate in 0..self.elements.len() {
            let element = &self.elements[candidate];
            if element.parent == Some(parent) && element.name.eq_ignore_ascii_case(name) {
                index += 1;
                if candidate == node {
                    return Some(index);
                }
            }
        }
        None
    }

    fn is_empty(&self, node: Self::Node) -> bool {
        self.local_name(node).is_some()
            && !self
                .elements
                .iter()
                .any(|element| element.parent == Some(node))
    }
}

#[test]
fn matches_a_descendant_selector() {
    let mut tree = TestTree::default();
    let outer = tree.element(None, "div");
    let section = tree.element(Some(outer), "section");
    let link = tree.element(Some(section), "a");
    let loose = tree.element(None, "a");

    let list = parse_selector_list("div a").expect("descendant selector");
    assert!(list.matches(&tree, link), "a nested link matches");
    assert!(!list.matches(&tree, loose), "a top level link does not");
    assert!(!list.matches(&tree, section), "the section is not a link");
}

#[test]
fn matches_child_and_sibling_combinators() {
    let mut tree = TestTree::default();
    let list_node = tree.element(None, "ul");
    let first = tree.element(Some(list_node), "li");
    let second = tree.element(Some(list_node), "li");
    let text = tree.element(Some(first), "b");

    let adjacent = parse_selector_list("li + li").expect("adjacent sibling");
    assert!(adjacent.matches(&tree, second));
    assert!(!adjacent.matches(&tree, first));

    let children = parse_selector_list("ul > li").expect("child combinator");
    assert!(children.matches(&tree, first));
    assert!(
        !children.matches(&tree, text),
        "the grandchild does not match"
    );

    let general = parse_selector_list("li ~ li").expect("general sibling");
    assert!(general.matches(&tree, second));

    let mixed = parse_selector_list("ul > li + li").expect("mixed");
    assert_eq!(
        mixed.selectors()[0].combinators(),
        &[Combinator::Child, Combinator::NextSibling]
    );
}

#[test]
fn matches_class_id_and_attribute_selectors() {
    let mut tree = TestTree::default();
    let form = tree.element(None, "form");
    let field = tree.element(Some(form), "input");
    let other = tree.element(Some(form), "input");
    tree.set_id(field, "email");
    tree.add_class(field, "field");
    tree.set_attribute(field, "type", "text");
    tree.set_attribute(other, "type", "submit");

    let list = parse_selector_list("input[type=text].field#email").expect("compound selector");
    assert_eq!(
        list.selectors()[0].compounds().len(),
        1,
        "one compound holds all of it"
    );
    assert!(list.matches(&tree, field));
    assert!(!list.matches(&tree, other));

    assert!(
        parse_selector_list("[type~=text]")
            .expect("includes")
            .matches(&tree, field)
    );
    assert!(
        parse_selector_list("[type^=te]")
            .expect("prefix")
            .matches(&tree, field)
    );
    assert!(
        parse_selector_list("[type$=xt]")
            .expect("suffix")
            .matches(&tree, field)
    );
    assert!(
        parse_selector_list("[type*=ex]")
            .expect("substring")
            .matches(&tree, field)
    );
    assert!(
        !parse_selector_list("input[type=submit]")
            .expect("type guard")
            .matches(&tree, field)
    );
}

#[test]
fn computes_specificity() {
    let list = parse_selector_list("#main .entry p, a[href^='http'], *").expect("selector list");
    assert_eq!(list.len(), 3);
    assert_eq!(list.selectors()[0].specificity(), Specificity::new(1, 1, 1));
    assert_eq!(list.selectors()[1].specificity(), Specificity::new(0, 1, 1));
    assert_eq!(list.selectors()[2].specificity(), Specificity::new(0, 0, 0));
    assert_eq!(
        list.matching_specificity(&TestTree::default(), 0),
        None,
        "an empty tree matches nothing"
    );
}

#[test]
fn matches_negation_and_logical_pseudo_classes() {
    let mut tree = TestTree::default();
    let form = tree.element(None, "form");
    let text = tree.element(Some(form), "input");
    let submit = tree.element(Some(form), "input");
    let fieldset = tree.element(Some(form), "fieldset");
    tree.add_class(fieldset, "wide");
    tree.set_attribute(text, "type", "text");
    tree.set_attribute(submit, "type", "submit");

    let not = parse_selector_list(":not([type=text])").expect("not");
    assert!(!not.matches(&tree, text));
    assert!(not.matches(&tree, submit));

    let is = parse_selector_list(":is([type=text], fieldset.wide)").expect("is");
    assert!(is.matches(&tree, text));
    assert!(is.matches(&tree, fieldset));
    assert!(!is.matches(&tree, submit));

    let logical = parse_selector_list("form :where(input, fieldset)").expect("where");
    assert!(logical.matches(&tree, text));
    assert!(logical.matches(&tree, fieldset));

    let nested = parse_selector_list("input:not(:is([type=submit]))").expect("nested");
    assert!(nested.matches(&tree, text));
    assert!(!nested.matches(&tree, submit));

    let complex = parse_selector_list("form > :not(div)").expect("not with a child combinator");
    assert!(complex.matches(&tree, text));

    let twice = parse_selector_list("input:not([type=text]):not([type=submit])").expect("twice");
    assert!(!twice.matches(&tree, text));
    assert!(!twice.matches(&tree, submit));
}

#[test]
fn logical_pseudo_specificity_follows_the_arguments() {
    let list = parse_selector_list(":is(#main, .entry), :where(#main, .entry), :not(.a)")
        .expect("selector list");
    assert_eq!(list.selectors()[0].specificity(), Specificity::new(1, 0, 0));
    assert_eq!(list.selectors()[1].specificity(), Specificity::new(0, 0, 0));
    assert_eq!(list.selectors()[2].specificity(), Specificity::new(0, 1, 0));

    let mixed = parse_selector_list("p:is(.a, #b)").expect("mixed");
    assert_eq!(
        mixed.selectors()[0].specificity(),
        Specificity::new(1, 0, 1)
    );

    let where_only = parse_selector_list("p:where(#b)").expect("where only");
    assert_eq!(
        where_only.selectors()[0].specificity(),
        Specificity::new(0, 0, 1)
    );
}

#[test]
fn forgiving_lists_drop_bad_arguments() {
    let mut tree = TestTree::default();
    let paragraph = tree.element(None, "p");
    let span = tree.element(None, "span");

    let is = parse_selector_list(":is(p, :checked)").expect("is is forgiving");
    assert!(is.matches(&tree, paragraph));
    assert!(!is.matches(&tree, span));

    let logical = parse_selector_list(":where(span, ::before)").expect("where is forgiving");
    assert!(logical.matches(&tree, span));
    assert!(!logical.matches(&tree, paragraph));

    assert_eq!(
        parse_selector_list(":not(p, :checked)").unwrap_err(),
        SelectorError::UnsupportedPseudo,
        "not is not forgiving"
    );
    assert!(parse_selector_list(":is()").is_err());
    assert!(parse_selector_list(":not()").is_err());
    assert_eq!(
        parse_selector_list(":has(p)").unwrap_err(),
        SelectorError::UnsupportedPseudo
    );
}

/// Builds `ul > 10 × li` and returns the tree with the children.
fn ten_children() -> (TestTree, Vec<usize>) {
    let mut tree = TestTree::default();
    let list = tree.element(None, "ul");
    let mut children = Vec::new();
    for _ in 0..10 {
        children.push(tree.element(Some(list), "li"));
    }
    (tree, children)
}

/// Returns the zero-based indices of the children that `selector` matches.
fn matched_indices(tree: &TestTree, children: &[usize], selector: &str) -> Vec<usize> {
    let list = parse_selector_list(selector).expect("selector");
    (0..children.len())
        .filter(|index| list.matches(tree, children[*index]))
        .collect()
}

#[test]
fn nth_child_parses_an_plus_b() {
    let (tree, children) = ten_children();
    let cases: [(&str, &[usize]); 11] = [
        ("odd", &[0, 2, 4, 6, 8]),
        ("even", &[1, 3, 5, 7, 9]),
        ("3", &[2]),
        ("n", &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
        ("2n", &[1, 3, 5, 7, 9]),
        ("2n+1", &[0, 2, 4, 6, 8]),
        ("-n+3", &[0, 1, 2]),
        ("3n-2", &[0, 3, 6, 9]),
        ("-2n+4", &[1, 3]),
        (" 2n + 1 ", &[0, 2, 4, 6, 8]),
        ("+2n+1", &[0, 2, 4, 6, 8]),
    ];
    for (argument, expected) in cases {
        let selector = format!(":nth-child({argument})");
        assert_eq!(
            matched_indices(&tree, &children, &selector),
            expected,
            "{argument}"
        );
    }
}

#[test]
fn rejects_bad_an_plus_b() {
    for argument in ["", "n+", "2 n", "foo", "2n-", "1.5", "n+1n", "--n"] {
        let selector = format!(":nth-child({argument})");
        assert!(
            parse_selector_list(&selector).is_err(),
            "{argument} is not an An+B value"
        );
    }
}

#[test]
fn scope_matches_the_scope_element() {
    let mut tree = TestTree::default();
    let outer = tree.element(None, "div");
    let inner = tree.element(Some(outer), "section");

    let scoped = parse_selector_list(":scope > section").expect("selector");
    let selector = &scoped.selectors()[0];
    assert!(selector.matches_with_scope(&tree, inner, Some(outer)));
    assert!(!selector.matches_with_scope(&tree, inner, Some(inner)));
    assert!(
        selector.matches_with_scope(&tree, inner, None),
        "without a scope, :scope is the root element, which is the parent here"
    );

    let plain = parse_selector_list(":scope").expect("selector");
    assert!(plain.matches_with_scope(&tree, outer, Some(outer)));
    assert!(!plain.matches_with_scope(&tree, inner, Some(outer)));
    assert!(plain.matches(&tree, outer), "the root is the default scope");
    assert!(!plain.matches(&tree, inner));

    let negated = parse_selector_list(":not(:scope)").expect("selector");
    assert!(!negated.matches_with_scope(&tree, outer, Some(outer)));
    assert!(negated.matches_with_scope(&tree, inner, Some(outer)));
}

#[test]
fn matches_first_last_of_type_and_empty() {
    let mut tree = TestTree::default();
    let list = tree.element(None, "ul");
    let first = tree.element(Some(list), "li");
    let second = tree.element(Some(list), "li");
    let paragraph = tree.element(Some(list), "p");
    let third = tree.element(Some(list), "li");

    let first_child = parse_selector_list(":first-child").expect("first-child");
    assert!(first_child.matches(&tree, first));
    assert!(!first_child.matches(&tree, second));

    let last_child = parse_selector_list(":last-child").expect("last-child");
    assert!(last_child.matches(&tree, third));
    assert!(!last_child.matches(&tree, second));

    let of_type = parse_selector_list("li:nth-of-type(2)").expect("nth-of-type");
    assert!(of_type.matches(&tree, second));
    assert!(!of_type.matches(&tree, paragraph));
    assert!(!of_type.matches(&tree, third));

    let empty = parse_selector_list(":empty").expect("empty");
    assert!(empty.matches(&tree, paragraph));
    assert!(empty.matches(&tree, first));
    assert!(!empty.matches(&tree, list));

    let mixed = parse_selector_list("li:first-child:not(:last-child)").expect("mixed");
    assert!(mixed.matches(&tree, first));
    assert!(!mixed.matches(&tree, third));
}

#[test]
fn state_pseudo_classes_never_match() {
    let mut tree = TestTree::default();
    let button = tree.element(None, "button");
    for name in ["hover", "active", "focus"] {
        let selector = format!("button:{name}");
        let list = parse_selector_list(&selector).expect("a valid selector");
        assert!(!list.matches(&tree, button), "{name} never matches");
        assert_eq!(
            list.selectors()[0].specificity(),
            Specificity::new(0, 1, 1),
            "{name} counts as a pseudo-class"
        );
    }
}

#[test]
fn rejects_unsupported_and_bad_selectors() {
    assert_eq!(
        parse_selector_list("p:checked").unwrap_err(),
        SelectorError::UnsupportedPseudo
    );
    assert!(parse_selector_list("p::before").is_err());
    assert!(parse_selector_list("p,").is_err());
    assert!(parse_selector_list("").is_err());
    assert!(parse_selector_list("p >").is_err());
    assert!(parse_selector_list("p + + a").is_err());
}
