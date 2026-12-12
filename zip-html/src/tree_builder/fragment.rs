//! Fragment parsing and the context element.
//!
//! A fragment has no `html`, `head` or `body` of its own: its children are the
//! nodes that an `innerHTML` setter would insert into the context element. The
//! builder therefore attaches a context clone, parses into it, and the finished
//! document holds the clone's children directly.

use super::{Mode, ParseOptions, TreeBuilder};
use crate::token::Token;
use crate::tokenizer::Tokenizer;
use zip_dom::{Document, Namespace};

/// Parses `input` as the content of the context element `context`.
///
/// `context` is a tag name such as `div`, or a foreign element in the html5lib
/// form `svg path` or `math mi`. The returned document holds the fragment
/// children directly under its root, because a fragment has no document
/// structure of its own.
///
/// A raw text context element (`title`, `textarea`, `style`, `script`, `xmp`,
/// `iframe`, `noembed`, `noframes`, `plaintext`, or `noscript` with scripting
/// on) keeps the whole input as text: a fragment has no appropriate end tag, so
/// `</title>` and `</script>` do not close it.
#[must_use]
pub fn parse_fragment(input: &str, context: &str, options: ParseOptions) -> Document {
    let (namespace, name) = split_context(context);
    let mut builder = TreeBuilder::new(options, None);
    builder.setup_fragment(namespace, &name);

    let raw = raw_context_text(input, namespace, &name, options.scripting);
    match raw {
        Some(text) => {
            if !text.is_empty() {
                builder.process(Token::Text(text));
            }
        }
        None => {
            let mut tokenizer = Tokenizer::with_scripting(input, options.scripting);
            builder.drive(&mut tokenizer);
        }
    }
    builder.process(Token::Eof);
    builder.finish_fragment()
}

/// Splits an html5lib context name into its namespace and local name.
fn split_context(context: &str) -> (Namespace, String) {
    let mut parts = context.split_whitespace();
    let first = parts.next().unwrap_or_default();
    match (first, parts.next()) {
        ("svg", Some(name)) => (Namespace::Svg, name.to_owned()),
        ("math", Some(name)) => (Namespace::MathMl, name.to_owned()),
        ("", _) => (Namespace::Html, "div".to_owned()),
        (name, _) => (Namespace::Html, name.to_owned()),
    }
}

/// Returns the whole input as text for a context that is a raw text element.
///
/// The flag in the result is `true` when the content is RCDATA, which decodes
/// character references. A foreign context such as `svg title` is not a raw
/// text element: its children are parsed as markup.
fn raw_context_text(
    input: &str,
    namespace: Namespace,
    name: &str,
    scripting: bool,
) -> Option<String> {
    if namespace != Namespace::Html {
        return None;
    }
    let decode = match name {
        "title" | "textarea" => true,
        "style" | "script" | "xmp" | "iframe" | "noembed" | "noframes" | "plaintext" => false,
        "noscript" if scripting => false,
        _ => return None,
    };
    let text = input.replace('\0', "\u{fffd}");
    if decode {
        Some(crate::character_references::decode_character_references(
            &text,
        ))
    } else {
        Some(text)
    }
}

impl TreeBuilder<'_> {
    /// Creates the `html` root and the context clone, and picks the mode.
    fn setup_fragment(&mut self, namespace: Namespace, name: &str) {
        let root = self.document.create_element("html");
        self.attach(self.document.root(), root);
        self.html = Some(root);
        // An `html` context is the root itself; every other context gets a
        // clone below it, which the finished document does not keep.
        let clone = if namespace == Namespace::Html && name == "html" {
            root
        } else {
            let element = self.document.create_element_in(namespace, name);
            self.attach(root, element);
            element
        };
        self.open.push(clone);
        self.fragment = Some(clone);
        self.mode = fragment_mode(namespace, name);
    }

    /// Returns a document whose root holds the fragment children.
    fn finish_fragment(mut self) -> Document {
        self.finish_selected_contents();
        let root = self.document.root();
        let Some(clone) = self.fragment else {
            return self.document;
        };
        let children: Vec<_> = self
            .document
            .node(clone)
            .map(|node| node.children().to_vec())
            .unwrap_or_default();
        for child in children {
            self.document
                .remove_child(clone, child)
                .expect("fragment children are attached to the context clone");
            self.document
                .append_child(root, child)
                .expect("a removed fragment child attaches to the document");
        }
        if let Some(html) = self.html {
            let _ = self.document.remove_child(root, html);
        }
        self.document
    }
}

/// Returns the insertion mode for a fragment context element.
///
/// The context clone is the last node of the stack of open elements, so a
/// `td` or `head` context starts in the body mode, as the reset rule says.
fn fragment_mode(namespace: Namespace, name: &str) -> Mode {
    if namespace != Namespace::Html {
        return Mode::InBody;
    }
    match name {
        "tr" => Mode::InRow,
        "tbody" | "thead" | "tfoot" => Mode::InTableBody,
        "caption" => Mode::InCaption,
        "colgroup" => Mode::InColumnGroup,
        "select" => Mode::InSelect,
        "table" => Mode::InTable,
        "frameset" => Mode::InFrameset,
        "html" => Mode::BeforeHead,
        _ => Mode::InBody,
    }
}

#[cfg(test)]
mod tests {
    use super::{fragment_mode, raw_context_text, split_context};
    use crate::tree_builder::Mode;
    use zip_dom::Namespace;

    #[test]
    fn splits_context_names() {
        assert_eq!(split_context("div"), (Namespace::Html, "div".to_owned()));
        assert_eq!(
            split_context("svg foreignObject"),
            (Namespace::Svg, "foreignObject".to_owned())
        );
        assert_eq!(
            split_context("math annotation-xml"),
            (Namespace::MathMl, "annotation-xml".to_owned())
        );
    }

    #[test]
    fn picks_the_mode_of_the_context() {
        assert_eq!(fragment_mode(Namespace::Html, "table"), Mode::InTable);
        assert_eq!(fragment_mode(Namespace::Html, "tr"), Mode::InRow);
        assert_eq!(fragment_mode(Namespace::Html, "tbody"), Mode::InTableBody);
        assert_eq!(fragment_mode(Namespace::Html, "caption"), Mode::InCaption);
        assert_eq!(fragment_mode(Namespace::Html, "select"), Mode::InSelect);
        assert_eq!(fragment_mode(Namespace::Html, "td"), Mode::InBody);
        assert_eq!(fragment_mode(Namespace::Html, "html"), Mode::BeforeHead);
        assert_eq!(fragment_mode(Namespace::Svg, "svg"), Mode::InBody);
    }

    #[test]
    fn raw_text_contexts_keep_their_markup() {
        assert_eq!(
            raw_context_text("<b>", Namespace::Html, "title", false).as_deref(),
            Some("<b>")
        );
        assert_eq!(
            raw_context_text("&amp;", Namespace::Html, "style", false).as_deref(),
            Some("&amp;")
        );
        assert_eq!(
            raw_context_text("&amp;", Namespace::Html, "textarea", false).as_deref(),
            Some("&")
        );
        assert_eq!(raw_context_text("<b>", Namespace::Html, "div", false), None);
        // A foreign `title` is not a raw text element.
        assert_eq!(
            raw_context_text("<b>", Namespace::Svg, "title", false),
            None
        );
    }

    #[test]
    fn a_noscript_context_needs_scripting() {
        assert_eq!(
            raw_context_text("<b>", Namespace::Html, "noscript", false),
            None
        );
        assert_eq!(
            raw_context_text("<b>", Namespace::Html, "noscript", true).as_deref(),
            Some("<b>")
        );
    }
}
