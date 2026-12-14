//! Known properties, their inheritance and their initial values.

/// A property that has a computed value.
///
/// The set is fixed: a declaration for any other property is ignored by the
/// cascade. Shorthands such as `font` and `margin` are not expanded yet.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum PropertyId {
    /// `display`
    Display,
    /// `visibility`
    Visibility,
    /// `color`
    Color,
    /// `background-color`
    BackgroundColor,
    /// `font-size`
    FontSize,
    /// `font-weight`
    FontWeight,
    /// `font-style`
    FontStyle,
    /// `text-align`
    TextAlign,
    /// `width`
    Width,
    /// `height`
    Height,
    /// `margin-top`
    MarginTop,
    /// `margin-right`
    MarginRight,
    /// `margin-bottom`
    MarginBottom,
    /// `margin-left`
    MarginLeft,
    /// `padding-top`
    PaddingTop,
    /// `padding-right`
    PaddingRight,
    /// `padding-bottom`
    PaddingBottom,
    /// `padding-left`
    PaddingLeft,
    /// `border-width`
    BorderWidth,
    /// `border-style`
    BorderStyle,
    /// `border-color`
    BorderColor,
    /// `border-radius`
    BorderRadius,
    /// `background-image`
    BackgroundImage,
    /// `position`
    Position,
    /// `top`
    Top,
    /// `right`
    Right,
    /// `bottom`
    Bottom,
    /// `left`
    Left,
    /// `float`
    Float,
    /// `overflow`
    Overflow,
}

impl PropertyId {
    /// Every property, in a stable order.
    pub const ALL: [Self; Self::COUNT] = [
        Self::Display,
        Self::Visibility,
        Self::Color,
        Self::BackgroundColor,
        Self::FontSize,
        Self::FontWeight,
        Self::FontStyle,
        Self::TextAlign,
        Self::Width,
        Self::Height,
        Self::MarginTop,
        Self::MarginRight,
        Self::MarginBottom,
        Self::MarginLeft,
        Self::PaddingTop,
        Self::PaddingRight,
        Self::PaddingBottom,
        Self::PaddingLeft,
        Self::BorderWidth,
        Self::BorderStyle,
        Self::BorderColor,
        Self::BorderRadius,
        Self::BackgroundImage,
        Self::Position,
        Self::Top,
        Self::Right,
        Self::Bottom,
        Self::Left,
        Self::Float,
        Self::Overflow,
    ];

    /// Returns the identifier of one property by its CSS name, ignoring ASCII
    /// case.
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|property| property.name().eq_ignore_ascii_case(name))
    }

    /// Returns the CSS name of the property.
    pub const fn name(self) -> &'static str {
        match self {
            Self::Display => "display",
            Self::Visibility => "visibility",
            Self::Color => "color",
            Self::BackgroundColor => "background-color",
            Self::FontSize => "font-size",
            Self::FontWeight => "font-weight",
            Self::FontStyle => "font-style",
            Self::TextAlign => "text-align",
            Self::Width => "width",
            Self::Height => "height",
            Self::MarginTop => "margin-top",
            Self::MarginRight => "margin-right",
            Self::MarginBottom => "margin-bottom",
            Self::MarginLeft => "margin-left",
            Self::PaddingTop => "padding-top",
            Self::PaddingRight => "padding-right",
            Self::PaddingBottom => "padding-bottom",
            Self::PaddingLeft => "padding-left",
            Self::BorderWidth => "border-width",
            Self::BorderStyle => "border-style",
            Self::BorderColor => "border-color",
            Self::BorderRadius => "border-radius",
            Self::BackgroundImage => "background-image",
            Self::Position => "position",
            Self::Top => "top",
            Self::Right => "right",
            Self::Bottom => "bottom",
            Self::Left => "left",
            Self::Float => "float",
            Self::Overflow => "overflow",
        }
    }

    /// Returns true when the property inherits from the parent element.
    pub const fn is_inherited(self) -> bool {
        match self {
            Self::Display
            | Self::BackgroundColor
            | Self::Width
            | Self::Height
            | Self::MarginTop
            | Self::MarginRight
            | Self::MarginBottom
            | Self::MarginLeft
            | Self::PaddingTop
            | Self::PaddingRight
            | Self::PaddingBottom
            | Self::PaddingLeft
            | Self::BorderWidth
            | Self::BorderStyle
            | Self::BorderColor
            | Self::BorderRadius
            | Self::BackgroundImage
            | Self::Position
            | Self::Top
            | Self::Right
            | Self::Bottom
            | Self::Left
            | Self::Float
            | Self::Overflow => false,
            Self::Visibility
            | Self::Color
            | Self::FontSize
            | Self::FontWeight
            | Self::FontStyle
            | Self::TextAlign => true,
        }
    }

    /// Returns the initial value of the property, as CSS text.
    ///
    /// Relative values such as `medium` and `start` stay as written; resolving
    /// them needs a font and a writing mode, which arrive with layout.
    pub const fn initial(self) -> &'static str {
        match self {
            Self::Display => "inline",
            Self::Visibility => "visible",
            Self::Color => "black",
            Self::BackgroundColor => "transparent",
            Self::FontSize => "medium",
            Self::FontWeight => "400",
            Self::FontStyle => "normal",
            Self::TextAlign => "start",
            Self::Width | Self::Height => "auto",
            Self::MarginTop
            | Self::MarginRight
            | Self::MarginBottom
            | Self::MarginLeft
            | Self::PaddingTop
            | Self::PaddingRight
            | Self::PaddingBottom
            | Self::PaddingLeft => "0px",
            Self::BorderWidth => "0px",
            Self::BorderStyle => "none",
            Self::BorderColor => "currentcolor",
            Self::BorderRadius => "0px",
            Self::BackgroundImage => "none",
            Self::Position => "static",
            Self::Top | Self::Right | Self::Bottom | Self::Left => "auto",
            Self::Float => "none",
            Self::Overflow => "visible",
        }
    }

    /// Returns the index of the property in a computed style array.
    pub const fn index(self) -> usize {
        self as usize
    }
}

impl PropertyId {
    /// Number of known properties.
    pub const COUNT: usize = 30;
}
