//! Known properties, their inheritance and their initial values.

/// A property that has a computed value.
///
/// The set is fixed: a declaration for any other property is ignored by the
/// cascade. The `margin`, `padding`, `border`, `background`, `font`,
/// `text-decoration` and `outline` shorthands expand in `shorthand.rs` and
/// `value.rs` before the cascade orders the declarations.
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
    /// `border-top-width`
    BorderTopWidth,
    /// `border-right-width`
    BorderRightWidth,
    /// `border-bottom-width`
    BorderBottomWidth,
    /// `border-left-width`
    BorderLeftWidth,
    /// `border-top-style`
    BorderTopStyle,
    /// `border-right-style`
    BorderRightStyle,
    /// `border-bottom-style`
    BorderBottomStyle,
    /// `border-left-style`
    BorderLeftStyle,
    /// `border-top-color`
    BorderTopColor,
    /// `border-right-color`
    BorderRightColor,
    /// `border-bottom-color`
    BorderBottomColor,
    /// `border-left-color`
    BorderLeftColor,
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
    /// `line-height`
    LineHeight,
    /// `letter-spacing`
    LetterSpacing,
    /// `word-spacing`
    WordSpacing,
    /// `white-space`
    WhiteSpace,
    /// `text-indent`
    TextIndent,
    /// `text-decoration-line`
    TextDecorationLine,
    /// `text-decoration-color`
    TextDecorationColor,
    /// `text-decoration-style`
    TextDecorationStyle,
    /// `text-decoration-thickness`
    TextDecorationThickness,
    /// `text-shadow`
    TextShadow,
    /// `outline-width`
    OutlineWidth,
    /// `outline-style`
    OutlineStyle,
    /// `outline-color`
    OutlineColor,
    /// `outline-offset`
    OutlineOffset,
    /// `box-shadow`
    BoxShadow,
    /// `overflow-wrap`
    OverflowWrap,
    /// `word-break`
    WordBreak,
    /// `text-underline-offset`
    TextUnderlineOffset,
    /// `text-decoration-inset`
    TextDecorationInset,
    /// `tab-size`
    TabSize,
    /// `text-align-last`
    TextAlignLast,
    /// `background-repeat`
    BackgroundRepeat,
    /// `background-position`
    BackgroundPosition,
    /// `background-size`
    BackgroundSize,
    /// `background-clip`
    BackgroundClip,
    /// `text-box-trim`
    TextBoxTrim,
    /// `transform`
    Transform,
    /// `transform-origin`
    TransformOrigin,
    /// `offset-path`
    OffsetPath,
    /// `offset-distance`
    OffsetDistance,
    /// `offset-rotate`
    OffsetRotate,
    /// `offset-position`
    OffsetPosition,
    /// `offset-anchor`
    OffsetAnchor,
    /// `corner-shape`
    CornerShape,
    /// `flex-direction`
    FlexDirection,
    /// `flex-wrap`
    FlexWrap,
    /// `justify-content`
    JustifyContent,
    /// `align-items`
    AlignItems,
    /// `align-content`
    AlignContent,
    /// `clear`
    Clear,
    /// `direction`
    Direction,
    /// `clip-path`
    ClipPath,
    /// `vertical-align`
    VerticalAlign,
    /// `rule-width`
    RuleWidth,
    /// `rule-style`
    RuleStyle,
    /// `rule-color`
    RuleColor,
    /// `row-rule-width`
    RowRuleWidth,
    /// `row-rule-style`
    RowRuleStyle,
    /// `row-rule-color`
    RowRuleColor,
    /// `column-rule-width`
    ColumnRuleWidth,
    /// `column-rule-style`
    ColumnRuleStyle,
    /// `column-rule-color`
    ColumnRuleColor,
    /// `min-width`
    MinWidth,
    /// `max-width`
    MaxWidth,
    /// `min-height`
    MinHeight,
    /// `max-height`
    MaxHeight,
    /// `flex-shrink`
    FlexShrink,
    /// `align-self`
    AlignSelf,
    /// `row-gap`
    RowGap,
    /// `column-gap`
    ColumnGap,
    /// `flex-grow`
    FlexGrow,
    /// `flex-basis`
    FlexBasis,
    /// `box-sizing`
    BoxSizing,
    /// `grid-template-columns`
    GridTemplateColumns,
    /// `grid-template-rows`
    GridTemplateRows,
    /// `grid-template-areas`
    GridTemplateAreas,
    /// `grid-auto-columns`
    GridAutoColumns,
    /// `grid-auto-rows`
    GridAutoRows,
    /// `grid-auto-flow`
    GridAutoFlow,
    /// `grid-column-start`
    GridColumnStart,
    /// `grid-column-end`
    GridColumnEnd,
    /// `grid-row-start`
    GridRowStart,
    /// `grid-row-end`
    GridRowEnd,
    /// `justify-items`
    JustifyItems,
    /// `justify-self`
    JustifySelf,
    /// `order`
    Order,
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
        Self::BorderTopWidth,
        Self::BorderRightWidth,
        Self::BorderBottomWidth,
        Self::BorderLeftWidth,
        Self::BorderTopStyle,
        Self::BorderRightStyle,
        Self::BorderBottomStyle,
        Self::BorderLeftStyle,
        Self::BorderTopColor,
        Self::BorderRightColor,
        Self::BorderBottomColor,
        Self::BorderLeftColor,
        Self::BorderRadius,
        Self::BackgroundImage,
        Self::Position,
        Self::Top,
        Self::Right,
        Self::Bottom,
        Self::Left,
        Self::Float,
        Self::Overflow,
        Self::LineHeight,
        Self::LetterSpacing,
        Self::WordSpacing,
        Self::WhiteSpace,
        Self::TextIndent,
        Self::TextDecorationLine,
        Self::TextDecorationColor,
        Self::TextDecorationStyle,
        Self::TextDecorationThickness,
        Self::TextShadow,
        Self::OutlineWidth,
        Self::OutlineStyle,
        Self::OutlineColor,
        Self::OutlineOffset,
        Self::BoxShadow,
        Self::OverflowWrap,
        Self::WordBreak,
        Self::TextUnderlineOffset,
        Self::TextDecorationInset,
        Self::TabSize,
        Self::TextAlignLast,
        Self::BackgroundRepeat,
        Self::BackgroundPosition,
        Self::BackgroundSize,
        Self::BackgroundClip,
        Self::TextBoxTrim,
        Self::Transform,
        Self::TransformOrigin,
        Self::OffsetPath,
        Self::OffsetDistance,
        Self::OffsetRotate,
        Self::OffsetPosition,
        Self::OffsetAnchor,
        Self::CornerShape,
        Self::FlexDirection,
        Self::FlexWrap,
        Self::JustifyContent,
        Self::AlignItems,
        Self::AlignContent,
        Self::Clear,
        Self::Direction,
        Self::RowGap,
        Self::ColumnGap,
        Self::FlexGrow,
        Self::ClipPath,
        Self::VerticalAlign,
        Self::RuleWidth,
        Self::RuleStyle,
        Self::RuleColor,
        Self::RowRuleWidth,
        Self::RowRuleStyle,
        Self::RowRuleColor,
        Self::ColumnRuleWidth,
        Self::ColumnRuleStyle,
        Self::ColumnRuleColor,
        Self::MinWidth,
        Self::MaxWidth,
        Self::MinHeight,
        Self::MaxHeight,
        Self::FlexShrink,
        Self::AlignSelf,
        Self::FlexBasis,
        Self::BoxSizing,
        Self::GridTemplateColumns,
        Self::GridTemplateRows,
        Self::GridTemplateAreas,
        Self::GridAutoColumns,
        Self::GridAutoRows,
        Self::GridAutoFlow,
        Self::GridColumnStart,
        Self::GridColumnEnd,
        Self::GridRowStart,
        Self::GridRowEnd,
        Self::JustifyItems,
        Self::JustifySelf,
        Self::Order,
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
            Self::BorderTopWidth => "border-top-width",
            Self::BorderRightWidth => "border-right-width",
            Self::BorderBottomWidth => "border-bottom-width",
            Self::BorderLeftWidth => "border-left-width",
            Self::BorderTopStyle => "border-top-style",
            Self::BorderRightStyle => "border-right-style",
            Self::BorderBottomStyle => "border-bottom-style",
            Self::BorderLeftStyle => "border-left-style",
            Self::BorderTopColor => "border-top-color",
            Self::BorderRightColor => "border-right-color",
            Self::BorderBottomColor => "border-bottom-color",
            Self::BorderLeftColor => "border-left-color",
            Self::BorderRadius => "border-radius",
            Self::BackgroundImage => "background-image",
            Self::Position => "position",
            Self::Top => "top",
            Self::Right => "right",
            Self::Bottom => "bottom",
            Self::Left => "left",
            Self::Float => "float",
            Self::Overflow => "overflow",
            Self::LineHeight => "line-height",
            Self::LetterSpacing => "letter-spacing",
            Self::WordSpacing => "word-spacing",
            Self::WhiteSpace => "white-space",
            Self::TextIndent => "text-indent",
            Self::TextDecorationLine => "text-decoration-line",
            Self::TextDecorationColor => "text-decoration-color",
            Self::TextDecorationStyle => "text-decoration-style",
            Self::TextDecorationThickness => "text-decoration-thickness",
            Self::TextShadow => "text-shadow",
            Self::OutlineWidth => "outline-width",
            Self::OutlineStyle => "outline-style",
            Self::OutlineColor => "outline-color",
            Self::OutlineOffset => "outline-offset",
            Self::BoxShadow => "box-shadow",
            Self::OverflowWrap => "overflow-wrap",
            Self::WordBreak => "word-break",
            Self::TextUnderlineOffset => "text-underline-offset",
            Self::TextDecorationInset => "text-decoration-inset",
            Self::TabSize => "tab-size",
            Self::TextAlignLast => "text-align-last",
            Self::BackgroundRepeat => "background-repeat",
            Self::BackgroundPosition => "background-position",
            Self::BackgroundSize => "background-size",
            Self::BackgroundClip => "background-clip",
            Self::TextBoxTrim => "text-box-trim",
            Self::Transform => "transform",
            Self::TransformOrigin => "transform-origin",
            Self::OffsetPath => "offset-path",
            Self::OffsetDistance => "offset-distance",
            Self::OffsetRotate => "offset-rotate",
            Self::OffsetPosition => "offset-position",
            Self::OffsetAnchor => "offset-anchor",
            Self::CornerShape => "corner-shape",
            Self::FlexDirection => "flex-direction",
            Self::FlexWrap => "flex-wrap",
            Self::JustifyContent => "justify-content",
            Self::AlignItems => "align-items",
            Self::AlignContent => "align-content",
            Self::Clear => "clear",
            Self::Direction => "direction",
            Self::RowGap => "row-gap",
            Self::ColumnGap => "column-gap",
            Self::FlexGrow => "flex-grow",
            Self::ClipPath => "clip-path",
            Self::VerticalAlign => "vertical-align",
            Self::RuleWidth => "rule-width",
            Self::RuleStyle => "rule-style",
            Self::RuleColor => "rule-color",
            Self::RowRuleWidth => "row-rule-width",
            Self::RowRuleStyle => "row-rule-style",
            Self::RowRuleColor => "row-rule-color",
            Self::ColumnRuleWidth => "column-rule-width",
            Self::ColumnRuleStyle => "column-rule-style",
            Self::ColumnRuleColor => "column-rule-color",
            Self::MinWidth => "min-width",
            Self::MaxWidth => "max-width",
            Self::MinHeight => "min-height",
            Self::MaxHeight => "max-height",
            Self::FlexShrink => "flex-shrink",
            Self::AlignSelf => "align-self",
            Self::FlexBasis => "flex-basis",
            Self::BoxSizing => "box-sizing",
            Self::GridTemplateColumns => "grid-template-columns",
            Self::GridTemplateRows => "grid-template-rows",
            Self::GridTemplateAreas => "grid-template-areas",
            Self::GridAutoColumns => "grid-auto-columns",
            Self::GridAutoRows => "grid-auto-rows",
            Self::GridAutoFlow => "grid-auto-flow",
            Self::GridColumnStart => "grid-column-start",
            Self::GridColumnEnd => "grid-column-end",
            Self::GridRowStart => "grid-row-start",
            Self::GridRowEnd => "grid-row-end",
            Self::JustifyItems => "justify-items",
            Self::JustifySelf => "justify-self",
            Self::Order => "order",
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
            | Self::BorderTopWidth
            | Self::BorderRightWidth
            | Self::BorderBottomWidth
            | Self::BorderLeftWidth
            | Self::BorderTopStyle
            | Self::BorderRightStyle
            | Self::BorderBottomStyle
            | Self::BorderLeftStyle
            | Self::BorderTopColor
            | Self::BorderRightColor
            | Self::BorderBottomColor
            | Self::BorderLeftColor
            | Self::BorderRadius
            | Self::BackgroundImage
            | Self::Position
            | Self::Top
            | Self::Right
            | Self::Bottom
            | Self::Left
            | Self::Float
            | Self::Overflow
            | Self::OutlineWidth
            | Self::OutlineStyle
            | Self::OutlineColor
            | Self::OutlineOffset
            | Self::BoxShadow
            | Self::BackgroundRepeat
            | Self::BackgroundPosition
            | Self::BackgroundSize
            | Self::BackgroundClip
            | Self::TextBoxTrim
            | Self::Transform
            | Self::TransformOrigin
            | Self::OffsetPath
            | Self::OffsetDistance
            | Self::OffsetRotate
            | Self::OffsetPosition
            | Self::OffsetAnchor
            | Self::CornerShape
            | Self::FlexDirection
            | Self::FlexWrap
            | Self::JustifyContent
            | Self::AlignItems
            | Self::AlignContent
            | Self::Clear
            | Self::RowGap
            | Self::ColumnGap
            | Self::FlexGrow
            | Self::FlexShrink
            | Self::AlignSelf
            | Self::ClipPath
            | Self::VerticalAlign
            | Self::RuleWidth
            | Self::RuleStyle
            | Self::RuleColor
            | Self::RowRuleWidth
            | Self::RowRuleStyle
            | Self::RowRuleColor
            | Self::ColumnRuleWidth
            | Self::ColumnRuleStyle
            | Self::ColumnRuleColor
            | Self::MinWidth
            | Self::MaxWidth
            | Self::MinHeight
            | Self::MaxHeight
            | Self::FlexBasis
            | Self::BoxSizing
            | Self::GridTemplateColumns
            | Self::GridTemplateRows
            | Self::GridTemplateAreas
            | Self::GridAutoColumns
            | Self::GridAutoRows
            | Self::GridAutoFlow
            | Self::GridColumnStart
            | Self::GridColumnEnd
            | Self::GridRowStart
            | Self::GridRowEnd
            | Self::JustifyItems
            | Self::JustifySelf
            | Self::Order => false,
            Self::LineHeight
            | Self::LetterSpacing
            | Self::WordSpacing
            | Self::WhiteSpace
            | Self::TextIndent
            | Self::TextDecorationLine
            | Self::TextDecorationColor
            | Self::TextDecorationStyle
            | Self::TextDecorationThickness
            | Self::TextShadow
            | Self::OverflowWrap
            | Self::WordBreak
            | Self::TextUnderlineOffset
            | Self::TextDecorationInset
            | Self::TabSize
            | Self::TextAlignLast => true,
            Self::Visibility
            | Self::Color
            | Self::FontSize
            | Self::FontWeight
            | Self::FontStyle
            | Self::TextAlign
            | Self::Direction => true,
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
            Self::BorderWidth
            | Self::BorderTopWidth
            | Self::BorderRightWidth
            | Self::BorderBottomWidth
            | Self::BorderLeftWidth => "0px",
            Self::BorderStyle
            | Self::BorderTopStyle
            | Self::BorderRightStyle
            | Self::BorderBottomStyle
            | Self::BorderLeftStyle => "none",
            Self::BorderColor
            | Self::BorderTopColor
            | Self::BorderRightColor
            | Self::BorderBottomColor
            | Self::BorderLeftColor => "currentcolor",
            Self::BorderRadius => "0px",
            Self::BackgroundImage => "none",
            Self::Position => "static",
            Self::Top | Self::Right | Self::Bottom | Self::Left => "auto",
            Self::Float => "none",
            Self::Overflow => "visible",
            Self::LineHeight => "normal",
            Self::LetterSpacing => "normal",
            Self::WordSpacing => "normal",
            Self::WhiteSpace => "normal",
            Self::TextIndent => "0px",
            Self::TextDecorationLine => "none",
            Self::TextDecorationColor => "currentcolor",
            Self::TextDecorationStyle => "solid",
            Self::TextDecorationThickness => "auto",
            Self::TextShadow => "none",
            Self::OutlineWidth => "0px",
            Self::OutlineStyle => "none",
            Self::OutlineColor => "currentcolor",
            Self::OutlineOffset => "0px",
            Self::BoxShadow => "none",
            Self::OverflowWrap => "normal",
            Self::WordBreak => "normal",
            Self::TextUnderlineOffset => "auto",
            Self::TextDecorationInset => "auto",
            Self::TabSize => "8",
            Self::TextAlignLast => "auto",
            Self::BackgroundRepeat => "repeat",
            Self::BackgroundPosition => "0% 0%",
            Self::BackgroundSize => "auto",
            Self::BackgroundClip => "border-box",
            Self::TextBoxTrim => "none",
            Self::Transform => "none",
            Self::TransformOrigin => "50% 50%",
            Self::OffsetPath => "none",
            Self::OffsetDistance => "0px",
            Self::OffsetRotate => "auto",
            Self::OffsetPosition => "normal",
            Self::OffsetAnchor => "auto",
            Self::CornerShape => "round",
            Self::FlexDirection => "row",
            Self::FlexWrap => "nowrap",
            Self::JustifyContent => "normal",
            Self::AlignItems => "normal",
            Self::AlignContent => "normal",
            Self::Clear => "none",
            Self::Direction => "ltr",
            Self::RowGap | Self::ColumnGap => "normal",
            Self::FlexGrow => "0",
            Self::ClipPath => "none",
            Self::VerticalAlign => "baseline",
            Self::RuleWidth | Self::RowRuleWidth | Self::ColumnRuleWidth => "medium",
            Self::RuleStyle | Self::RowRuleStyle | Self::ColumnRuleStyle => "none",
            Self::RuleColor | Self::RowRuleColor | Self::ColumnRuleColor => "black",
            Self::MinWidth | Self::MaxWidth | Self::MinHeight | Self::MaxHeight => "auto",
            Self::FlexShrink => "1",
            Self::AlignSelf => "auto",
            Self::FlexBasis => "auto",
            Self::BoxSizing => "content-box",
            Self::GridTemplateColumns | Self::GridTemplateRows => "none",
            Self::GridTemplateAreas => "none",
            Self::GridAutoColumns | Self::GridAutoRows => "auto",
            Self::GridAutoFlow => "row",
            Self::GridColumnStart | Self::GridColumnEnd | Self::GridRowStart | Self::GridRowEnd => {
                "auto"
            }
            Self::JustifyItems => "normal",
            Self::JustifySelf => "auto",
            Self::Order => "0",
        }
    }

    /// Returns the index of the property in a computed style array.
    pub const fn index(self) -> usize {
        self as usize
    }
}

impl PropertyId {
    /// Number of known properties.
    pub const COUNT: usize = 118;
}
