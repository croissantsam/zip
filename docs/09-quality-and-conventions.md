# 19. Security and Stability

- Restrict `unsafe` to necessary boundary and graphics/runtime integrations.
- Document every unsafe block with `// SAFETY:`.
- Prefer typed errors.
- Avoid `unwrap()` outside tests and explicitly safe contexts.
- Never panic in rendering or navigation paths.
- Validate external input.
- Keep JavaScript execution isolated.
- Apply resource limits.
- Ensure resource cleanup on navigation and page destruction.

# 20. Rust Conventions

- Use stable Rust.
- Run `rustfmt`.
- Run Clippy with `-D warnings`.
- Use meaningful types and names.
- Keep functions focused.
- Prefer explicit error handling.
- Avoid unnecessary dependencies, macros and complex generics.
- Document non-obvious invariants.
- Aim for 200–400 lines per source file.
- Review files approaching 500 lines.
- Split by responsibility, not mechanically.

