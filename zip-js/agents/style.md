# CSS integration — zip-js invariants

[Back to zip-js/AGENTS.md](../AGENTS.md)

- CSS integration lives in `src/style/` (`mod.rs` joins the `js/` parts in
  `values`, `properties`, `cssom`, `attributes`, `hints`, `computed`,
  `declaration`, `typed-om` and `worklets`). An inline style, a stylesheet
  attribute, a linked sheet, a presentation attribute, a style write through
  `setAttribute` or a `<?xml-stylesheet?>` processing instruction fetches its
  CSS through `__zipFetchCss` with `exactReferrer` and reads the response
  `Referrer-Policy` without the CORS filter, then fetches `@import` rules and
  `url()` values with the page URL (never the base URL) as referrer and the
  sheet policy. Pseudo-attributes of a processing instruction decode XML
  entities in `href`. A frame document parses its stylesheets and processing
  instructions through `__zipProcessDocumentStylesheets` in the frame realm.
