//! Temporary pixel dump.
use std::env;
use std::fs;
use zip_engine::{Page, RgbaImage, ViewportSize};

fn main() {
    let path = env::args().nth(1).unwrap();
    let mut html = fs::read_to_string(&path).unwrap();
    if let Some(start) = html.find("<link rel=\"stylesheet\"") {
        if let Some(end) = html[start..].find('>') {
            html.replace_range(start..start + end + 1, "");
        }
    }
    let viewport = ViewportSize::new(800, 600);
    let image: RgbaImage = Page::from_html(&html, viewport).render().unwrap();
    let mut colors: Vec<[u8; 4]> = Vec::new();
    for y in 0..130 {
        let mut line = String::new();
        for x in 0..130 {
            let p = image.pixel(x, y).unwrap();
            let i = match colors.iter().position(|c| *c == p) {
                Some(i) => i,
                None => {
                    colors.push(p);
                    colors.len() - 1
                }
            };
            line.push(
                ".#abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
                    .chars()
                    .nth(i.min(63))
                    .unwrap(),
            );
        }
        println!("{y:3} {line}");
    }
    println!("colors: {colors:?}");
}
