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
    /// `font-family`
    FontFamily,
    /// `text-align`
    TextAlign,
    /// `width`
    Width,
    /// `height`
    Height,
    /// `aspect-ratio`
    AspectRatio,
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
    /// `border-left-width`
    BorderLeftWidth,
    /// `border-left-style`
    BorderLeftStyle,
    /// `border-left-color`
    BorderLeftColor,
    /// `border-bottom-width`
    BorderBottomWidth,
    /// `border-bottom-style`
    BorderBottomStyle,
    /// `border-bottom-color`
    BorderBottomColor,
    /// `border-right-width`
    BorderRightWidth,
    /// `border-right-style`
    BorderRightStyle,
    /// `border-right-color`
    BorderRightColor,
    /// `border-top-width`
    BorderTopWidth,
    /// `border-top-style`
    BorderTopStyle,
    /// `border-top-color`
    BorderTopColor,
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
    /// `z-index`
    ZIndex,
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
    /// `overflow-y`
    OverflowY,
    /// `overflow-clip-margin`
    OverflowClipMargin,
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
    /// `hanging-punctuation`
    HangingPunctuation,
    /// `text-transform`
    TextTransform,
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
    /// `line-break`
    LineBreak,
    /// `wrap-inside`
    WrapInside,
    /// `contain`
    Contain,
    /// `contain-intrinsic-size`
    ContainIntrinsicSize,
    /// `contain-intrinsic-inline-size`
    ContainIntrinsicInlineSize,
    /// `contain-intrinsic-block-size`
    ContainIntrinsicBlockSize,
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
    /// The second layer of a `background` shorthand: image.
    BackgroundImage2,
    /// The second layer of a `background` shorthand: repeat.
    BackgroundRepeat2,
    /// The second layer of a `background` shorthand: position.
    BackgroundPosition2,
    /// The second layer of a `background` shorthand: size.
    BackgroundSize2,
    /// The second layer of a `background` shorthand: clip.
    BackgroundClip2,
    /// `text-box-trim`
    TextBoxTrim,
    /// `transform`
    Transform,
    /// `transform-style`
    TransformStyle,
    /// `transform-origin`
    TransformOrigin,
    /// `will-change`
    WillChange,
    /// `translate`
    Translate,
    /// `rotate`
    Rotate,
    /// `scale`
    Scale,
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
    /// `writing-mode`
    WritingMode,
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
    /// `rule-break`
    RuleBreak,
    /// `row-rule-break`
    RowRuleBreak,
    /// `column-rule-break`
    ColumnRuleBreak,
    /// `row-rule-inset-start`
    RowRuleInsetStart,
    /// `row-rule-inset-end`
    RowRuleInsetEnd,
    /// `column-rule-inset-start`
    ColumnRuleInsetStart,
    /// `column-rule-inset-end`
    ColumnRuleInsetEnd,
    /// `row-rule-inset-cap-start`
    RowRuleInsetCapStart,
    /// `row-rule-inset-cap-end`
    RowRuleInsetCapEnd,
    /// `row-rule-inset-junction-start`
    RowRuleInsetJunctionStart,
    /// `row-rule-inset-junction-end`
    RowRuleInsetJunctionEnd,
    /// `rule-overlap`
    RuleOverlap,
    /// `column-rule-inset-cap-start`
    ColumnRuleInsetCapStart,
    /// `column-rule-inset-cap-end`
    ColumnRuleInsetCapEnd,
    /// `column-rule-inset-junction-start`
    ColumnRuleInsetJunctionStart,
    /// `column-rule-inset-junction-end`
    ColumnRuleInsetJunctionEnd,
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
    /// `column-count`
    ColumnCount,
    /// `column-width`
    ColumnWidth,
    /// `column-fill`
    ColumnFill,
    /// `text-wrap`
    TextWrap,
    /// `unicode-bidi`
    UnicodeBidi,
    /// `object-fit`
    ObjectFit,
    /// `object-position`
    ObjectPosition,
    /// `list-style-image`
    ListStyleImage,
    /// `border-image-source`
    BorderImageSource,
    /// `mask-image`
    MaskImage,
    /// `link-parameters`
    LinkParameters,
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
        Self::FontFamily,
        Self::TextAlign,
        Self::Width,
        Self::Height,
        Self::AspectRatio,
        Self::MarginTop,
        Self::MarginRight,
        Self::MarginBottom,
        Self::MarginLeft,
        Self::PaddingTop,
        Self::PaddingRight,
        Self::PaddingBottom,
        Self::PaddingLeft,
        Self::BorderWidth,
        Self::BorderLeftWidth,
        Self::BorderLeftStyle,
        Self::BorderLeftColor,
        Self::BorderBottomWidth,
        Self::BorderBottomStyle,
        Self::BorderBottomColor,
        Self::BorderRightWidth,
        Self::BorderRightStyle,
        Self::BorderRightColor,
        Self::BorderTopWidth,
        Self::BorderTopStyle,
        Self::BorderTopColor,
        Self::BorderStyle,
        Self::BorderColor,
        Self::BorderRadius,
        Self::BackgroundImage,
        Self::Position,
        Self::ZIndex,
        Self::Top,
        Self::Right,
        Self::Bottom,
        Self::Left,
        Self::Float,
        Self::Overflow,
        Self::OverflowY,
        Self::OverflowClipMargin,
        Self::LineHeight,
        Self::LetterSpacing,
        Self::WordSpacing,
        Self::WhiteSpace,
        Self::TextIndent,
        Self::HangingPunctuation,
        Self::TextTransform,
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
        Self::LineBreak,
        Self::WrapInside,
        Self::Contain,
        Self::ContainIntrinsicSize,
        Self::ContainIntrinsicInlineSize,
        Self::ContainIntrinsicBlockSize,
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
        Self::TransformStyle,
        Self::TransformOrigin,
        Self::WillChange,
        Self::Translate,
        Self::Rotate,
        Self::Scale,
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
        Self::WritingMode,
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
        Self::RuleBreak,
        Self::RowRuleBreak,
        Self::ColumnRuleBreak,
        Self::RowRuleInsetStart,
        Self::RowRuleInsetEnd,
        Self::ColumnRuleInsetStart,
        Self::ColumnRuleInsetEnd,
        Self::RowRuleInsetCapStart,
        Self::RowRuleInsetCapEnd,
        Self::RowRuleInsetJunctionStart,
        Self::RowRuleInsetJunctionEnd,
        Self::RuleOverlap,
        Self::ColumnRuleInsetCapStart,
        Self::ColumnRuleInsetCapEnd,
        Self::ColumnRuleInsetJunctionStart,
        Self::ColumnRuleInsetJunctionEnd,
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
        Self::ColumnCount,
        Self::ColumnWidth,
        Self::ColumnFill,
        Self::TextWrap,
        Self::UnicodeBidi,
        Self::BackgroundImage2,
        Self::BackgroundRepeat2,
        Self::BackgroundPosition2,
        Self::BackgroundSize2,
        Self::BackgroundClip2,
        Self::ObjectFit,
        Self::ObjectPosition,
        Self::ListStyleImage,
        Self::BorderImageSource,
        Self::MaskImage,
        Self::LinkParameters,
    ];

    /// Returns the identifier of one property by its CSS name, ignoring ASCII
    /// case.
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|property| !property.is_internal() && property.name().eq_ignore_ascii_case(name))
    }

    /// Returns true for a bookkeeping property that is not a CSS property.
    const fn is_internal(self) -> bool {
        matches!(
            self,
            Self::BackgroundImage2
                | Self::BackgroundRepeat2
                | Self::BackgroundPosition2
                | Self::BackgroundSize2
                | Self::BackgroundClip2
        )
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
            Self::FontFamily => "font-family",
            Self::TextAlign => "text-align",
            Self::Width => "width",
            Self::Height => "height",
            Self::AspectRatio => "aspect-ratio",
            Self::MarginTop => "margin-top",
            Self::MarginRight => "margin-right",
            Self::MarginBottom => "margin-bottom",
            Self::MarginLeft => "margin-left",
            Self::PaddingTop => "padding-top",
            Self::PaddingRight => "padding-right",
            Self::PaddingBottom => "padding-bottom",
            Self::PaddingLeft => "padding-left",
            Self::BorderWidth => "border-width",
            Self::BorderLeftWidth => "border-left-width",
            Self::BorderLeftStyle => "border-left-style",
            Self::BorderLeftColor => "border-left-color",
            Self::BorderBottomWidth => "border-bottom-width",
            Self::BorderBottomStyle => "border-bottom-style",
            Self::BorderBottomColor => "border-bottom-color",
            Self::BorderRightWidth => "border-right-width",
            Self::BorderRightStyle => "border-right-style",
            Self::BorderRightColor => "border-right-color",
            Self::BorderTopWidth => "border-top-width",
            Self::BorderTopStyle => "border-top-style",
            Self::BorderTopColor => "border-top-color",
            Self::BorderStyle => "border-style",
            Self::BorderColor => "border-color",
            Self::BorderRadius => "border-radius",
            Self::BackgroundImage => "background-image",
            Self::Position => "position",
            Self::ZIndex => "z-index",
            Self::Top => "top",
            Self::Right => "right",
            Self::Bottom => "bottom",
            Self::Left => "left",
            Self::Float => "float",
            Self::Overflow => "overflow",
            Self::OverflowY => "overflow-y",
            Self::OverflowClipMargin => "overflow-clip-margin",
            Self::LineHeight => "line-height",
            Self::LetterSpacing => "letter-spacing",
            Self::WordSpacing => "word-spacing",
            Self::WhiteSpace => "white-space",
            Self::TextIndent => "text-indent",
            Self::HangingPunctuation => "hanging-punctuation",
            Self::TextTransform => "text-transform",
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
            Self::LineBreak => "line-break",
            Self::WrapInside => "wrap-inside",
            Self::Contain => "contain",
            Self::ContainIntrinsicSize => "contain-intrinsic-size",
            Self::ContainIntrinsicInlineSize => "contain-intrinsic-inline-size",
            Self::ContainIntrinsicBlockSize => "contain-intrinsic-block-size",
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
            Self::TransformStyle => "transform-style",
            Self::TransformOrigin => "transform-origin",
            Self::WillChange => "will-change",
            Self::Translate => "translate",
            Self::Rotate => "rotate",
            Self::Scale => "scale",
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
            Self::WritingMode => "writing-mode",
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
            Self::RuleBreak => "rule-break",
            Self::RowRuleBreak => "row-rule-break",
            Self::ColumnRuleBreak => "column-rule-break",
            Self::RowRuleInsetStart => "row-rule-inset-start",
            Self::RowRuleInsetEnd => "row-rule-inset-end",
            Self::ColumnRuleInsetStart => "column-rule-inset-start",
            Self::ColumnRuleInsetEnd => "column-rule-inset-end",
            Self::RowRuleInsetCapStart => "row-rule-inset-cap-start",
            Self::RowRuleInsetCapEnd => "row-rule-inset-cap-end",
            Self::RowRuleInsetJunctionStart => "row-rule-inset-junction-start",
            Self::RowRuleInsetJunctionEnd => "row-rule-inset-junction-end",
            Self::RuleOverlap => "rule-overlap",
            Self::ColumnRuleInsetCapStart => "column-rule-inset-cap-start",
            Self::ColumnRuleInsetCapEnd => "column-rule-inset-cap-end",
            Self::ColumnRuleInsetJunctionStart => "column-rule-inset-junction-start",
            Self::ColumnRuleInsetJunctionEnd => "column-rule-inset-junction-end",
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
            Self::ColumnCount => "column-count",
            Self::ColumnWidth => "column-width",
            Self::ColumnFill => "column-fill",
            Self::TextWrap => "text-wrap",
            Self::UnicodeBidi => "unicode-bidi",
            Self::BackgroundImage2 => "-zip-background-image-2",
            Self::BackgroundRepeat2 => "-zip-background-repeat-2",
            Self::BackgroundPosition2 => "-zip-background-position-2",
            Self::BackgroundSize2 => "-zip-background-size-2",
            Self::BackgroundClip2 => "-zip-background-clip-2",
            Self::ObjectFit => "object-fit",
            Self::ObjectPosition => "object-position",
            Self::ListStyleImage => "list-style-image",
            Self::BorderImageSource => "border-image-source",
            Self::MaskImage => "mask-image",
            Self::LinkParameters => "link-parameters",
        }
    }

    /// Returns true when the property inherits from the parent element.
    pub const fn is_inherited(self) -> bool {
        match self {
            Self::Display
            | Self::BackgroundColor
            | Self::Width
            | Self::Height
            | Self::AspectRatio
            | Self::MarginTop
            | Self::MarginRight
            | Self::MarginBottom
            | Self::MarginLeft
            | Self::PaddingTop
            | Self::PaddingRight
            | Self::PaddingBottom
            | Self::PaddingLeft
            | Self::BorderWidth
            | Self::BorderLeftWidth
            | Self::BorderLeftStyle
            | Self::BorderLeftColor
            | Self::BorderBottomWidth
            | Self::BorderBottomStyle
            | Self::BorderBottomColor
            | Self::BorderRightWidth
            | Self::BorderRightStyle
            | Self::BorderRightColor
            | Self::BorderTopWidth
            | Self::BorderTopStyle
            | Self::BorderTopColor
            | Self::BorderStyle
            | Self::BorderColor
            | Self::BorderRadius
            | Self::BackgroundImage
            | Self::Position
            | Self::ZIndex
            | Self::Top
            | Self::Right
            | Self::Bottom
            | Self::Left
            | Self::Float
            | Self::Overflow
            | Self::OverflowY
            | Self::OverflowClipMargin
            | Self::OutlineWidth
            | Self::OutlineStyle
            | Self::OutlineColor
            | Self::OutlineOffset
            | Self::BoxShadow
            | Self::BackgroundRepeat
            | Self::BackgroundPosition
            | Self::BackgroundSize
            | Self::BackgroundClip
            | Self::BackgroundImage2
            | Self::BackgroundRepeat2
            | Self::BackgroundPosition2
            | Self::BackgroundSize2
            | Self::BackgroundClip2
            | Self::ObjectFit
            | Self::ObjectPosition
            | Self::BorderImageSource
            | Self::MaskImage
            | Self::LinkParameters
            | Self::TextBoxTrim
            | Self::Transform
            | Self::TransformStyle
            | Self::WillChange
            | Self::TransformOrigin
            | Self::Translate
            | Self::Rotate
            | Self::Scale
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
            | Self::RuleBreak
            | Self::RowRuleBreak
            | Self::ColumnRuleBreak
            | Self::RowRuleInsetStart
            | Self::RowRuleInsetEnd
            | Self::ColumnRuleInsetStart
            | Self::ColumnRuleInsetEnd
            | Self::RowRuleInsetCapStart
            | Self::RowRuleInsetCapEnd
            | Self::RowRuleInsetJunctionStart
            | Self::RowRuleInsetJunctionEnd
            | Self::RuleOverlap
            | Self::ColumnRuleInsetCapStart
            | Self::ColumnRuleInsetCapEnd
            | Self::ColumnRuleInsetJunctionStart
            | Self::ColumnRuleInsetJunctionEnd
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
            | Self::Order
            | Self::ColumnCount
            | Self::ColumnWidth
            | Self::ColumnFill => false,
            Self::LineHeight
            | Self::LetterSpacing
            | Self::WordSpacing
            | Self::WhiteSpace
            | Self::TextIndent
            | Self::HangingPunctuation
            | Self::TextTransform
            | Self::TextDecorationLine
            | Self::TextDecorationColor
            | Self::TextDecorationStyle
            | Self::TextDecorationThickness
            | Self::TextShadow
            | Self::OverflowWrap
            | Self::WordBreak
            | Self::LineBreak
            | Self::WrapInside
            | Self::Contain
            | Self::ContainIntrinsicSize
            | Self::ContainIntrinsicInlineSize
            | Self::ContainIntrinsicBlockSize
            | Self::TextUnderlineOffset
            | Self::TextDecorationInset
            | Self::TabSize
            | Self::TextAlignLast
            | Self::TextWrap
            | Self::UnicodeBidi
            | Self::ListStyleImage => true,
            Self::Visibility
            | Self::Color
            | Self::FontSize
            | Self::FontWeight
            | Self::FontStyle
            | Self::FontFamily
            | Self::TextAlign
            | Self::Direction
            | Self::WritingMode => true,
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
            Self::FontFamily => "serif",
            Self::TextAlign => "start",
            Self::Width | Self::Height | Self::AspectRatio => "auto",
            Self::MarginTop
            | Self::MarginRight
            | Self::MarginBottom
            | Self::MarginLeft
            | Self::PaddingTop
            | Self::PaddingRight
            | Self::PaddingBottom
            | Self::PaddingLeft => "0px",
            Self::BorderWidth
            | Self::BorderLeftWidth
            | Self::BorderBottomWidth
            | Self::BorderRightWidth
            | Self::BorderTopWidth => "medium",
            Self::BorderLeftStyle
            | Self::BorderBottomStyle
            | Self::BorderRightStyle
            | Self::BorderTopStyle => "none",
            Self::BorderStyle => "none",
            Self::BorderColor
            | Self::BorderLeftColor
            | Self::BorderBottomColor
            | Self::BorderRightColor
            | Self::BorderTopColor => "currentcolor",
            Self::BorderRadius => "0px",
            Self::BackgroundImage => "none",
            Self::Position => "static",
            Self::ZIndex => "auto",
            Self::Top | Self::Right | Self::Bottom | Self::Left => "auto",
            Self::Float => "none",
            Self::Overflow | Self::OverflowY => "visible",
            Self::OverflowClipMargin => "padding-box",
            Self::LineHeight => "normal",
            Self::LetterSpacing => "normal",
            Self::WordSpacing => "normal",
            Self::WhiteSpace => "normal",
            Self::TextIndent => "0px",
            Self::HangingPunctuation => "none",
            Self::TextTransform => "none",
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
            Self::LineBreak => "auto",
            Self::WrapInside => "auto",
            Self::Contain
            | Self::ContainIntrinsicSize
            | Self::ContainIntrinsicInlineSize
            | Self::ContainIntrinsicBlockSize => "none",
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
            Self::TransformStyle => "flat",
            Self::TransformOrigin => "50% 50%",
            Self::WillChange => "auto",
            Self::Translate => "none",
            Self::Rotate => "none",
            Self::Scale => "none",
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
            Self::WritingMode => "horizontal-tb",
            Self::RowGap | Self::ColumnGap => "normal",
            Self::FlexGrow => "0",
            Self::ClipPath => "none",
            Self::VerticalAlign => "baseline",
            Self::RuleWidth | Self::RowRuleWidth | Self::ColumnRuleWidth => "medium",
            Self::RuleStyle | Self::RowRuleStyle | Self::ColumnRuleStyle => "none",
            Self::RuleColor | Self::RowRuleColor | Self::ColumnRuleColor => "black",
            Self::RuleBreak | Self::RowRuleBreak | Self::ColumnRuleBreak => "normal",
            Self::RowRuleInsetStart
            | Self::RowRuleInsetEnd
            | Self::ColumnRuleInsetStart
            | Self::ColumnRuleInsetEnd
            | Self::RowRuleInsetCapStart
            | Self::RowRuleInsetCapEnd
            | Self::RowRuleInsetJunctionStart
            | Self::RowRuleInsetJunctionEnd
            | Self::ColumnRuleInsetCapStart
            | Self::ColumnRuleInsetCapEnd
            | Self::ColumnRuleInsetJunctionStart
            | Self::ColumnRuleInsetJunctionEnd => "0px",
            Self::RuleOverlap => "row-over-column",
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
            Self::ColumnCount | Self::ColumnWidth => "auto",
            Self::ColumnFill => "balance",
            Self::TextWrap => "wrap",
            Self::UnicodeBidi => "normal",
            Self::BackgroundImage2 => "none",
            Self::BackgroundRepeat2 => "repeat",
            Self::BackgroundPosition2 => "0% 0%",
            Self::BackgroundSize2 => "auto",
            Self::BackgroundClip2 => "border-box",
            Self::ObjectFit => "fill",
            Self::ObjectPosition => "50% 50%",
            Self::ListStyleImage => "none",
            Self::BorderImageSource => "none",
            Self::MaskImage => "none",
            Self::LinkParameters => "none",
        }
    }

    /// Returns the index of the property in a computed style array.
    pub const fn index(self) -> usize {
        self as usize
    }
}

impl PropertyId {
    /// Number of known properties.
    pub const COUNT: usize = 169;
}
