//! GIF decoding into the first frame of an RGBA canvas.

use super::u16_at;
use crate::RgbaImage;

/// Decodes the first frame of one GIF file into an RGBA canvas.
///
/// The logical screen is the canvas, with a transparent background. The first
/// image block paints its pixels, which may come with a local color table and
/// a transparent index. A malformed file returns `None`.
pub(super) fn decode_gif(data: &[u8]) -> Option<RgbaImage> {
    if data.len() < 13 {
        return None;
    }
    let screen_width = usize::from(u16_at(data, 6)?);
    let screen_height = usize::from(u16_at(data, 8)?);
    if screen_width == 0 || screen_height == 0 {
        return None;
    }
    let packed = *data.get(10)?;
    let mut offset = 13;
    let mut global = Vec::new();
    if packed & 0x80 != 0 {
        let entries = 1usize << (usize::from(packed & 0x07) + 1);
        global = read_palette(data, &mut offset, entries)?;
    }
    let mut transparent = None;
    loop {
        let block = *data.get(offset)?;
        offset += 1;
        match block {
            0x3B => return None,
            0x21 => {
                let label = *data.get(offset)?;
                offset += 1;
                if label == 0xF9 {
                    let size = usize::from(*data.get(offset)?);
                    let flags = *data.get(offset + 1)?;
                    if flags & 0x01 != 0 {
                        transparent = Some(*data.get(offset + 4)?);
                    }
                    offset += 1 + size;
                    skip_sub_blocks(data, &mut offset)?;
                } else {
                    skip_sub_blocks(data, &mut offset)?;
                }
            }
            0x2C => {
                let left = usize::from(u16_at(data, offset)?);
                let top = usize::from(u16_at(data, offset + 2)?);
                let width = usize::from(u16_at(data, offset + 4)?);
                let height = usize::from(u16_at(data, offset + 6)?);
                let flags = *data.get(offset + 8)?;
                offset += 9;
                let mut palette = global.clone();
                if flags & 0x80 != 0 {
                    let entries = 1usize << (usize::from(flags & 0x07) + 1);
                    palette = read_palette(data, &mut offset, entries)?;
                }
                let interlaced = flags & 0x40 != 0;
                let min_code = usize::from(*data.get(offset)?);
                offset += 1;
                let mut lzw = Vec::new();
                loop {
                    let size = usize::from(*data.get(offset)?);
                    offset += 1;
                    if size == 0 {
                        break;
                    }
                    let chunk = data.get(offset..offset + size)?;
                    lzw.extend_from_slice(chunk);
                    offset += size;
                }
                if width == 0 || height == 0 || !(2..=11).contains(&min_code) {
                    return None;
                }
                let indices = gif_lzw(&lzw, min_code, width * height)?;
                let rows = gif_rows(height, interlaced);
                let mut pixels = vec![0_u8; screen_width * screen_height * 4];
                for (row, source_row) in rows.iter().enumerate() {
                    let y = top + row;
                    if y >= screen_height {
                        continue;
                    }
                    for column in 0..width {
                        let x = left + column;
                        if x >= screen_width {
                            continue;
                        }
                        let index = usize::from(*indices.get(source_row * width + column)?);
                        if transparent == Some(index as u8) {
                            continue;
                        }
                        let entry = palette.get(index * 4..index * 4 + 4)?;
                        let target = (y * screen_width + x) * 4;
                        pixels[target..target + 4].copy_from_slice(entry);
                    }
                }
                return RgbaImage::from_pixels(
                    u32::try_from(screen_width).ok()?,
                    u32::try_from(screen_height).ok()?,
                    pixels,
                );
            }
            _ => return None,
        }
    }
}

/// Reads one RGB palette as RGBA entries and moves `offset` past it.
fn read_palette(data: &[u8], offset: &mut usize, entries: usize) -> Option<Vec<u8>> {
    let bytes = data.get(*offset..*offset + entries * 3)?;
    *offset += entries * 3;
    let mut palette = Vec::with_capacity(entries * 4);
    for entry in bytes.chunks_exact(3) {
        palette.extend_from_slice(&[entry[0], entry[1], entry[2], 255]);
    }
    Some(palette)
}

/// Moves `offset` past a chain of GIF sub-blocks.
fn skip_sub_blocks(data: &[u8], offset: &mut usize) -> Option<()> {
    loop {
        let size = usize::from(*data.get(*offset)?);
        *offset += 1;
        if size == 0 {
            return Some(());
        }
        *offset += size;
        if *offset > data.len() {
            return None;
        }
    }
}

/// Returns the source rows of a frame in the order they are stored.
fn gif_rows(height: usize, interlaced: bool) -> Vec<usize> {
    if !interlaced {
        return (0..height).collect();
    }
    let mut rows = Vec::with_capacity(height);
    for (start, step) in [(0, 8), (4, 8), (2, 4), (1, 2)] {
        let mut row = start;
        while row < height {
            rows.push(row);
            row += step;
        }
    }
    rows
}

/// Decodes the LZW stream of one GIF frame into color indices.
fn gif_lzw(data: &[u8], min_code: usize, pixels: usize) -> Option<Vec<u8>> {
    let clear = 1usize << min_code;
    let end = clear + 1;
    let mut table: Vec<Vec<u8>> = Vec::with_capacity(4096);
    let reset = |table: &mut Vec<Vec<u8>>| {
        table.clear();
        for index in 0..clear {
            table.push(vec![index as u8]);
        }
        table.push(Vec::new());
        table.push(Vec::new());
    };
    reset(&mut table);
    let mut code_size = min_code + 1;
    let mut next = clear + 2;
    let mut previous: Option<Vec<u8>> = None;
    let mut out = Vec::with_capacity(pixels);
    let mut bits = 0_usize;
    let mut buffer = 0_u32;
    let mut position = 0_usize;
    while out.len() < pixels {
        while bits < code_size {
            let byte = *data.get(position)?;
            position += 1;
            buffer |= u32::from(byte) << bits;
            bits += 8;
        }
        let code = (buffer & ((1_u32 << code_size) - 1)) as usize;
        buffer >>= code_size;
        bits -= code_size;
        if code == clear {
            reset(&mut table);
            code_size = min_code + 1;
            next = clear + 2;
            previous = None;
            continue;
        }
        if code == end {
            break;
        }
        let entry = if code < table.len() {
            table[code].clone()
        } else if code == next {
            let mut entry = previous.clone()?;
            entry.push(*entry.first()?);
            entry
        } else {
            return None;
        };
        out.extend_from_slice(&entry);
        if let Some(previous) = previous.take() {
            if next < 4096 {
                let mut added = previous;
                added.push(*entry.first()?);
                table.push(added);
                next += 1;
                if next == usize::from(1_u16 << code_size) && code_size < 12 {
                    code_size += 1;
                }
            }
        }
        previous = Some(entry);
    }
    out.truncate(pixels);
    Some(out)
}
