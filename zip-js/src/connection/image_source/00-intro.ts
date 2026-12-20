// Parsing and selection of the image sources of an `img` element: the `srcset`
// attribute, the `sizes` attribute, the `picture` element and `currentSrc`.
// The image loading itself lives in `connection.rs`; this module only decides
// which URL the element selects.

function isAsciiWhitespace(c) {
  return c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
}

function asciiLower(text) {
  return String(text).replace(/[A-Z]/g, function (c) {
    return String.fromCharCode(c.charCodeAt(0) + 32);
  });
}

function trimAsciiWhitespace(text) {
  var start = 0;
  var end = text.length;
  while (start < end && isAsciiWhitespace(text[start])) start++;
  while (end > start && isAsciiWhitespace(text[end - 1])) end--;
  return text.slice(start, end);
}

