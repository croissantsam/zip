//! Tree dump in the `.dat` `#document` format.
//!
//! Each node is one line: a `|`, then two spaces per ancestor level, then the
//! node. The document root itself is `#document`; its children are indented by
//! one space, their children by three, and so on. Attributes follow their
//! element on their own lines, sorted by name. These are the rules of the WPT
//! harness at `html/syntax/parsing/resources/test.js`.

use std::fmt::Write as _;
use zip_dom::{Document, Namespace, NodeData, NodeId};

/// Dumps a document in the `.dat` expected tree format.
///
/// The first line is the `#document` marker, as in the WPT harness. The
/// `#document` section of a case file holds only the lines below it, so a
/// comparison prepends the marker to the expected text.
#[must_use]
pub fn serialize_document(document: &Document) -> String {
    let mut lines = Vec::new();
    walk(document, document.root(), 0, &mut lines);
    lines.join("\n")
}

fn walk(document: &Document, id: NodeId, depth: usize, lines: &mut Vec<String>) {
    let Some(node) = document.node(id) else {
        return;
    };
    // The document root gets no padding; a direct child gets one space.
    let pad = " ".repeat(depth.saturating_sub(1) * 2 + usize::from(depth > 0));
    let inner = " ".repeat(depth * 2 + 1);

    if node.data().is_document() {
        // The document root carries no pipe and no padding.
        lines.push("#document".to_owned());
        for child in node.children() {
            walk(document, *child, depth + 1, lines);
        }
        return;
    }

    let mut line = String::new();
    match node.data() {
        NodeData::Document => {}

        NodeData::Doctype(doctype) => {
            let name = doctype.name();
            let public = doctype.public_id().unwrap_or("");
            let system = doctype.system_id().unwrap_or("");
            if public.is_empty() && system.is_empty() {
                let _ = write!(line, "<!DOCTYPE {name}>");
            } else {
                let _ = write!(line, "<!DOCTYPE {name} \"{public}\" \"{system}\">");
            }
        }
        NodeData::Element(element) => {
            let prefix = match element.namespace() {
                Namespace::Html => "",
                Namespace::Svg => "svg ",
                Namespace::MathMl => "math ",
            };
            let _ = write!(line, "<{prefix}{}>", element.name());
        }
        NodeData::Text(text) => {
            let _ = write!(line, "\"{text}\"");
        }
        NodeData::Comment(text) => {
            let _ = write!(line, "<!-- {text} -->");
        }
        NodeData::TemplateContents => {
            let _ = write!(line, "content");
        }
        NodeData::ProcessingInstruction(instruction) => {
            let _ = write!(line, "<?{} {}?>", instruction.target(), instruction.data());
        }
    }
    lines.push(format!("|{pad}{line}"));

    if let NodeData::Element(element) = node.data() {
        let mut attributes: Vec<(String, &str)> = element
            .attributes()
            .iter()
            .map(|attribute| {
                // A namespaced attribute keeps its prefix apart, and the dump
                // joins the two with a space: `xlink href`.
                let name = match attribute.prefix() {
                    Some(prefix) => format!("{prefix} {}", attribute.name()),
                    None => attribute.name().to_owned(),
                };
                (name, attribute.value())
            })
            .collect();
        attributes.sort_unstable_by(|left, right| left.0.cmp(&right.0));
        for (name, value) in attributes {
            lines.push(format!("|{inner}{name}=\"{value}\""));
        }
    }

    for child in node.children() {
        walk(document, *child, depth + 1, lines);
    }
}

#[cfg(test)]
mod tests {
    use super::serialize_document;
    use zip_html::parse_document;

    fn dump(input: &str) -> String {
        serialize_document(&parse_document(input))
    }

    #[test]
    fn dumps_implied_structure_and_text() {
        assert_eq!(
            dump("<p>One<p>Two"),
            "#document\n| <html>\n|   <head>\n|   <body>\n|     <p>\n|       \"One\"\n\
             |     <p>\n|       \"Two\""
        );
    }

    #[test]
    fn dumps_doctype_comments_and_attributes() {
        assert_eq!(
            dump("<!DOCTYPE html><!-- c --><p id=x class=y>"),
            "#document\n| <!DOCTYPE html>\n| <!--  c  -->\n| <html>\n|   <head>\n|   <body>\n\
             |     <p>\n|       class=\"y\"\n|       id=\"x\""
        );
    }

    #[test]
    fn dumps_processing_instructions() {
        assert_eq!(
            dump("<p><?target some data>"),
            "#document\n| <html>\n|   <head>\n|   <body>\n|     <p>\n\
             |       <?target some data?>"
        );
        // A comment or instruction after `</body>` belongs to `html`.
        assert_eq!(
            dump("<body></body><?x>"),
            "#document\n| <html>\n|   <head>\n|   <body>\n|   <?x ?>"
        );
        // After `</html>` the instruction belongs to the document.
        assert_eq!(
            dump("<body></body></html><?x>"),
            "#document\n| <html>\n|   <head>\n|   <body>\n| <?x ?>"
        );
        // An unterminated target is dropped, but a stray `?` is a comment.
        assert_eq!(dump("<p><?start"), dump("<p>"));
        assert_eq!(
            dump("<p><? "),
            "#document\n| <html>\n|   <head>\n|   <body>\n|     <p>\n|       <!-- ?  -->"
        );
        // A reserved `xml` target and a bad target stay bogus comments.
        assert_eq!(
            dump("<p><?xml><?a$>"),
            "#document\n| <html>\n|   <head>\n|   <body>\n|     <p>\n\
             |       <!-- ?xml -->\n|       <!-- ?a$ -->"
        );
    }

    #[test]
    fn dumps_foreign_content_with_its_namespace() {
        assert_eq!(
            dump("<svg><x><foreignObject><p>"),
            "#document\n| <html>\n|   <head>\n|   <body>\n|     <svg svg>\n\
             |       <svg x>\n|         <svg foreignObject>\n|           <p>"
        );
        assert_eq!(
            dump("<math><mn DefinitionUrl=foo>"),
            "#document\n| <html>\n|   <head>\n|   <body>\n|     <math math>\n\
             |       <math mn>\n|         definitionURL=\"foo\""
        );
        // A foreign attribute keeps its namespace prefix, and an HTML element
        // keeps its attribute name whole.
        assert_eq!(
            dump("<body xlink:href=foo><svg xlink:href=foo xml:lang=en>"),
            "#document\n| <html>\n|   <head>\n|   <body>\n|     xlink:href=\"foo\"\n\
             |     <svg svg>\n|       xlink href=\"foo\"\n|       xml lang=\"en\""
        );
        // An HTML breakout tag leaves the foreign content.
        assert_eq!(
            dump("<svg><x><main><b>"),
            "#document\n| <html>\n|   <head>\n|   <body>\n|     <svg svg>\n\
             |       <svg x>\n|         <svg main>\n|     <b>"
        );
    }

    #[test]
    fn dumps_empty_document() {
        assert_eq!(dump(""), "#document\n| <html>\n|   <head>\n|   <body>");
    }
}
