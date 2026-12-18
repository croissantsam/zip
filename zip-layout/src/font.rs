//! Real fonts of a page: their metrics and their glyph outlines.
//!
//! A host registers font files on a page, and the layout and paint passes read
//! them. A font is a TrueType or OpenType file, parsed with `ttf-parser`; the
//! engine itself ships no font data. Ahem, the test font of WPT, keeps its
//! synthetic square glyphs and needs no file.
//!
//! This module exposes only what layout and paint need: the advance of a
//! character in pixels, the ascent of the face as a share of the em, and the
//! contours of a glyph outline in pixels around the pen position on the
//! baseline. Curves are flattened into line segments here, so the painter reads
//! polygons.

use std::fmt;
use ttf_parser::{Face, GlyphId, OutlineBuilder};

/// Number of segments a quadratic curve is flattened into.
const QUAD_STEPS: usize = 8;
/// Number of segments a cubic curve is flattened into.
const CUBIC_STEPS: usize = 12;

/// One parsed font face.
#[derive(Clone)]
struct FaceFont {
    /// The font file, kept because every query reads it again.
    data: Vec<u8>,
    /// Font units per em of the face.
    units_per_em: f32,
    /// Ascender as a share of the em, clamped to a sensible range.
    ascent: f32,
    /// Descender as a positive share of the em.
    descent: f32,
}

/// The fonts a page can draw text with.
///
/// An empty set means the page draws only the synthetic Ahem glyphs. Once a
/// default font is set, text that names no font uses it.
#[derive(Clone, Default)]
pub struct FontSet {
    faces: Vec<FaceFont>,
    families: Vec<(String, u16)>,
    default: Option<u16>,
}

impl FontSet {
    /// Returns an empty set.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers `data` as the default font and returns true when it parses.
    ///
    /// The bytes must be a TrueType or OpenType file. A file that does not
    /// parse leaves the set unchanged and returns false.
    pub fn set_default(&mut self, data: &[u8]) -> bool {
        match self.push_face(data) {
            Some(id) => {
                self.default = Some(id);
                true
            }
            None => false,
        }
    }

    /// Registers `data` as the face of one `@font-face` family.
    ///
    /// The bytes must be a TrueType or OpenType file. A file that does not
    /// parse leaves the set unchanged and returns false.
    pub fn add_face(&mut self, family: &str, data: &[u8]) -> bool {
        let Some(id) = self.push_face(data) else {
            return false;
        };
        let family = family
            .trim()
            .trim_matches(['"', '\''])
            .trim()
            .to_ascii_lowercase();
        if !family.is_empty() {
            self.families.retain(|(existing, _)| existing != &family);
            self.families.push((family, id));
        }
        true
    }

    /// Parses one face and stores it, returning its id.
    fn push_face(&mut self, data: &[u8]) -> Option<u16> {
        let decoded;
        let data = if data.starts_with(b"wOFF") {
            decoded = crate::woff::decode(data)?;
            decoded.as_slice()
        } else {
            data
        };
        let face = Face::parse(data, 0).ok()?;
        if self.faces.len() >= usize::from(u16::MAX) {
            return None;
        }
        let units = f32::from(face.units_per_em().max(1));
        let ascent = (f32::from(face.ascender()) / units).clamp(0.5, 1.5);
        let descent = (-f32::from(face.descender()) / units).clamp(0.0, 1.0);
        let id = u16::try_from(self.faces.len()).ok()?;
        self.faces.push(FaceFont {
            data: data.to_vec(),
            units_per_em: units,
            ascent,
            descent,
        });
        Some(id)
    }

    /// Returns the face registered for a family name, when one exists.
    #[must_use]
    pub fn face_for_family(&self, family: &str) -> Option<u16> {
        let family = family
            .trim()
            .trim_matches(['"', '\''])
            .trim()
            .to_ascii_lowercase();
        self.families
            .iter()
            .find(|(existing, _)| existing == &family)
            .map(|(_, id)| *id)
    }

    /// Returns the id of the default font, when one is registered.
    #[must_use]
    pub fn default_font(&self) -> Option<u16> {
        self.default
    }

    /// Reports whether the set holds no font at all.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.faces.is_empty()
    }

    /// Reports whether `character` has a glyph in the given face.
    #[must_use]
    pub fn has_glyph(&self, font: u16, character: char) -> bool {
        let Some(entry) = self.faces.get(usize::from(font)) else {
            return false;
        };
        let Ok(face) = Face::parse(&entry.data, 0) else {
            return false;
        };
        face.glyph_index(character).is_some()
    }

    /// Returns the advance of `character` in CSS pixels.
    ///
    /// A character the font has no glyph for uses glyph zero, as a browser
    /// does, so its advance is never a guess. An unknown face gives zero.
    #[must_use]
    pub fn advance(&self, font: u16, character: char, font_size: f32) -> f32 {
        let Some(entry) = self.faces.get(usize::from(font)) else {
            return 0.0;
        };
        let Ok(face) = Face::parse(&entry.data, 0) else {
            return 0.0;
        };
        let glyph = face.glyph_index(character).unwrap_or(GlyphId(0));
        let advance = face.glyph_hor_advance(glyph).unwrap_or(0);
        f32::from(advance) * font_size / entry.units_per_em
    }

    /// Returns the ascent of a face as a share of the em.
    ///
    /// An unknown face gives the Ahem ratio of 0.8.
    #[must_use]
    pub fn ascent_ratio(&self, font: u16) -> f32 {
        self.faces
            .get(usize::from(font))
            .map_or(0.8, |entry| entry.ascent)
    }

    /// Returns the ascent plus descent of a face as a share of the em.
    ///
    /// That sum is the height of the content area a glyph of the face
    /// occupies. An unknown face gives 1.0, the Ahem em.
    #[must_use]
    pub fn line_height_ratio(&self, font: u16) -> f32 {
        self.faces
            .get(usize::from(font))
            .map_or(1.0, |entry| (entry.ascent + entry.descent).clamp(0.8, 2.0))
    }

    /// Returns the fraction of the content area above the baseline.
    ///
    /// A text run of a real font is as tall as the content area of its face,
    /// so its baseline sits this share of the run height below its top. An
    /// unknown face gives 0.8, the Ahem baseline.
    #[must_use]
    pub fn baseline_ratio(&self, font: u16) -> f32 {
        self.faces.get(usize::from(font)).map_or(0.8, |entry| {
            let total = entry.ascent + entry.descent;
            if total > 0.0 {
                entry.ascent / total
            } else {
                0.8
            }
        })
    }

    /// Returns the contours of a glyph in pixels, relative to the pen position
    /// on the baseline, with the y axis pointing down.
    ///
    /// A glyph with no outline, such as a space, returns `None`. An unknown
    /// face returns `None`.
    #[must_use]
    pub fn outline(
        &self,
        font: u16,
        character: char,
        font_size: f32,
    ) -> Option<Vec<Vec<[f32; 2]>>> {
        let entry = self.faces.get(usize::from(font))?;
        let face = Face::parse(&entry.data, 0).ok()?;
        let glyph = face.glyph_index(character)?;
        let mut builder = Contours {
            scale: font_size / entry.units_per_em,
            contours: Vec::new(),
            current: Vec::new(),
            last: None,
        };
        face.outline_glyph(glyph, &mut builder)?;
        builder.finish();
        if builder.contours.is_empty() {
            None
        } else {
            Some(builder.contours)
        }
    }
}

impl fmt::Debug for FontSet {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("FontSet")
            .field("faces", &self.faces.len())
            .field("default", &self.default)
            .finish()
    }
}

/// Builds the flattened contours of one glyph.
struct Contours {
    /// Pixels per font unit.
    scale: f32,
    /// Completed contours.
    contours: Vec<Vec<[f32; 2]>>,
    /// Contour being built.
    current: Vec<[f32; 2]>,
    /// Last point of the contour, in pixels.
    last: Option<[f32; 2]>,
}

impl Contours {
    /// Converts one point from font units to pixels.
    fn point(&self, x: f32, y: f32) -> [f32; 2] {
        [x * self.scale, -y * self.scale]
    }

    /// Moves the open contour into the completed list.
    fn flush(&mut self) {
        if !self.current.is_empty() {
            let contour = std::mem::take(&mut self.current);
            self.contours.push(contour);
        }
        self.last = None;
    }

    /// Pushes the final contour, dropping a contour without area.
    fn finish(&mut self) {
        self.flush();
        self.contours.retain(|contour| contour.len() >= 3);
    }
}

impl OutlineBuilder for Contours {
    fn move_to(&mut self, x: f32, y: f32) {
        self.flush();
        let point = self.point(x, y);
        self.current.push(point);
        self.last = Some(point);
    }

    fn line_to(&mut self, x: f32, y: f32) {
        let point = self.point(x, y);
        self.current.push(point);
        self.last = Some(point);
    }

    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let Some(start) = self.last else {
            self.move_to(x, y);
            return;
        };
        let control = self.point(x1, y1);
        let end = self.point(x, y);
        for step in 1..=QUAD_STEPS {
            let t = step as f32 / QUAD_STEPS as f32;
            let u = 1.0 - t;
            let x = u * u * start[0] + 2.0 * u * t * control[0] + t * t * end[0];
            let y = u * u * start[1] + 2.0 * u * t * control[1] + t * t * end[1];
            self.current.push([x, y]);
        }
        self.last = Some(end);
    }

    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        let Some(start) = self.last else {
            self.move_to(x, y);
            return;
        };
        let first = self.point(x1, y1);
        let second = self.point(x2, y2);
        let end = self.point(x, y);
        for step in 1..=CUBIC_STEPS {
            let t = step as f32 / CUBIC_STEPS as f32;
            let u = 1.0 - t;
            let x = u * u * u * start[0]
                + 3.0 * u * u * t * first[0]
                + 3.0 * u * t * t * second[0]
                + t * t * t * end[0];
            let y = u * u * u * start[1]
                + 3.0 * u * u * t * first[1]
                + 3.0 * u * t * t * second[1]
                + t * t * t * end[1];
            self.current.push([x, y]);
        }
        self.last = Some(end);
    }

    fn close(&mut self) {
        self.flush();
    }
}
