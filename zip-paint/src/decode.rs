//! Decoding raster image files into RGBA canvases.
//!
//! PNG, JPEG and ICO files are read. The decoder is total: a malformed or
//! unsupported file returns `None`, so a page paints no image instead of
//! failing. The pixels stay 8-bit sRGB with straight alpha, the format of
//! [`RgbaImage`].

use crate::RgbaImage;

/// Decodes one image file into an RGBA canvas.
///
/// The format is read from the bytes: PNG by its signature, JPEG by its
/// marker, and ICO by its directory header. An unsupported or malformed file
/// returns `None`.
#[must_use]
pub fn decode_image(data: &[u8]) -> Option<RgbaImage> {
    if data.starts_with(b"\x89PNG\r\n\x1a\n") {
        decode_png(data)
    } else if data.starts_with(&[0xff, 0xd8]) {
        decode_jpeg(data)
    } else if data.len() >= 6 && data[0] == 0 && data[1] == 0 && data[2] == 1 && data[3] == 0 {
        decode_ico(data)
    } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        decode_gif(data)
    } else {
        None
    }
}

/// Decodes the first frame of one GIF file into an RGBA canvas.
///
/// The logical screen is the canvas, with a transparent background. The first
/// image block paints its pixels, which may come with a local color table and
/// a transparent index. A malformed file returns `None`.
fn decode_gif(data: &[u8]) -> Option<RgbaImage> {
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

/// Decodes one PNG file.
fn decode_png(data: &[u8]) -> Option<RgbaImage> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(data));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut buffer = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buffer).ok()?;
    let bytes = buffer.get(..info.buffer_size())?;
    let mut pixels = Vec::with_capacity(
        (info.width as usize)
            .checked_mul(info.height as usize)?
            .checked_mul(4)?,
    );
    match info.color_type {
        png::ColorType::Rgba => pixels.extend_from_slice(bytes),
        png::ColorType::Rgb => {
            for pixel in bytes.chunks_exact(3) {
                pixels.extend_from_slice(pixel);
                pixels.push(255);
            }
        }
        png::ColorType::Grayscale => {
            for value in bytes {
                pixels.extend_from_slice(&[*value, *value, *value, 255]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            for pixel in bytes.chunks_exact(2) {
                pixels.extend_from_slice(&[pixel[0], pixel[0], pixel[0], pixel[1]]);
            }
        }
        png::ColorType::Indexed => return None,
    }
    RgbaImage::from_pixels(info.width, info.height, pixels)
}

/// Decodes one JPEG file into RGBA pixels.
fn decode_jpeg(data: &[u8]) -> Option<RgbaImage> {
    use zune_jpeg::JpegDecoder;
    use zune_jpeg::zune_core::bytestream::ZCursor;
    use zune_jpeg::zune_core::colorspace::ColorSpace;
    use zune_jpeg::zune_core::options::DecoderOptions;

    let options = DecoderOptions::default().jpeg_set_out_colorspace(ColorSpace::RGBA);
    let mut decoder = JpegDecoder::new_with_options(ZCursor::new(data), options);
    let pixels = decoder.decode().ok()?;
    let info = decoder.info()?;
    RgbaImage::from_pixels(u32::from(info.width), u32::from(info.height), pixels)
}

/// Reads one little-endian `u16` at `offset`.
fn u16_at(data: &[u8], offset: usize) -> Option<u16> {
    let bytes = data.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([bytes[0], bytes[1]]))
}

/// Reads one little-endian `u32` at `offset`.
fn u32_at(data: &[u8], offset: usize) -> Option<u32> {
    let bytes = data.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

/// Decodes one ICO file, choosing the largest entry that this reader supports.
fn decode_ico(data: &[u8]) -> Option<RgbaImage> {
    let count = usize::from(u16_at(data, 4)?);
    let mut best: Option<(u32, usize, usize)> = None;
    for index in 0..count {
        let offset = 6 + index * 16;
        let width = u32::from(data.get(offset).copied()?.max(1));
        let width = if data.get(offset).copied()? == 0 {
            256
        } else {
            width
        };
        let height = u32::from(data.get(offset + 1).copied()?.max(1));
        let height = if data.get(offset + 1).copied()? == 0 {
            256
        } else {
            height
        };
        let size = u32_at(data, offset + 8)? as usize;
        let start = u32_at(data, offset + 12)? as usize;
        let area = width.saturating_mul(height);
        if best.is_none_or(|(best_area, _, _)| area > best_area) {
            best = Some((area, start, size));
        }
    }
    let (_, start, size) = best?;
    let entry = data.get(start..start.checked_add(size)?)?;
    if entry.starts_with(b"\x89PNG\r\n\x1a\n") {
        return decode_png(entry);
    }
    decode_ico_bmp(data.get(start..)?)
}

/// Decodes the BMP payload of an ICO directory entry.
fn decode_ico_bmp(data: &[u8]) -> Option<RgbaImage> {
    let header = u32_at(data, 0)?;
    if header < 40 {
        return None;
    }
    let width = i32::try_from(u32_at(data, 4)?).ok()?;
    let raw_height = i32::try_from(u32_at(data, 8)?).ok()?;
    let height = raw_height.abs() / 2;
    if width <= 0 || height <= 0 {
        return None;
    }
    let bpp = u32_at(data, 14)?;
    let compression = u32_at(data, 16)?;
    if compression != 0 && compression != 3 {
        return None;
    }
    let width = width as u32;
    let height = height as u32;
    let palette_offset = 14 + usize::try_from(header).ok()?;
    let palette_entries = if bpp <= 8 { 1usize << bpp } else { 0 };
    let palette_bytes = palette_entries.checked_mul(4)?;
    let mut pixel_offset = palette_offset.checked_add(palette_bytes)?;
    // A bitfields header carries three color masks after the 40 byte header.
    if compression == 3 && header == 40 {
        pixel_offset = pixel_offset.checked_add(12)?;
    }
    let stride = ((width as usize)
        .checked_mul(bpp as usize)?
        .checked_add(31)?
        / 32)
        * 4;
    let needed = stride
        .checked_mul(height as usize)?
        .checked_add(pixel_offset)?;
    if data.len() < needed {
        return None;
    }
    let palette = data
        .get(palette_offset..palette_offset + palette_bytes)
        .unwrap_or(&[]);
    let mut pixels = vec![0_u8; (width as usize) * (height as usize) * 4];
    let mut any_alpha = false;
    for row in 0..height as usize {
        let source_row = (height as usize) - 1 - row;
        let line = &data[pixel_offset + source_row * stride..];
        for column in 0..width as usize {
            let rgba = match bpp {
                32 => {
                    let offset = column * 4;
                    let [blue, green, red, alpha] = [
                        line[offset],
                        line[offset + 1],
                        line[offset + 2],
                        line[offset + 3],
                    ];
                    if alpha != 0 {
                        any_alpha = true;
                    }
                    [red, green, blue, alpha]
                }
                24 => {
                    let offset = column * 3;
                    [line[offset + 2], line[offset + 1], line[offset], 255]
                }
                8 | 4 | 1 => {
                    let per_byte = 8 / bpp as usize;
                    let byte = line[column / per_byte];
                    let shift = 8 - bpp as usize * (column % per_byte + 1);
                    let index = usize::from((byte >> shift) & ((1 << bpp) - 1) as u8);
                    let entry = palette.get(index * 4..index * 4 + 4)?;
                    [entry[2], entry[1], entry[0], 255]
                }
                _ => return None,
            };
            let target = (row * width as usize + column) * 4;
            pixels[target..target + 4].copy_from_slice(&rgba);
        }
    }
    if bpp == 32 && !any_alpha {
        for pixel in pixels.chunks_exact_mut(4) {
            pixel[3] = 255;
        }
    }
    RgbaImage::from_pixels(width, height, pixels)
}
