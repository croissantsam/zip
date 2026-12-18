//! Recognition of CSS color text for the cascade.

/// Reports whether a word is a color, as `attr(x type(<color>))` casts it.
///
/// Hexadecimal colors, the `rgb()` and `hsl()` functions and the named colors
/// count; a value the reader does not know falls back.
pub fn is_color(text: &str) -> bool {
    let text = text.trim();
    if let Some(hex) = text.strip_prefix('#') {
        return matches!(hex.len(), 3 | 4 | 6 | 8)
            && hex.chars().all(|character| character.is_ascii_hexdigit());
    }
    if let Some(open) = text.find('(') {
        let name = text.get(..open).unwrap_or("").trim();
        return text.ends_with(')')
            && ["rgb", "rgba", "hsl", "hsla"]
                .iter()
                .any(|function| name.eq_ignore_ascii_case(function));
    }
    COLOR_NAMES
        .split_whitespace()
        .any(|name| name.eq_ignore_ascii_case(text))
}

/// The named colors of CSS Color 4, plus `transparent` and `currentcolor`.
///
/// The list mirrors the table of `zip-layout::color`, which reads colors for
/// the painter; `zip-style` cannot depend on that crate.
const COLOR_NAMES: &str = "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor";
