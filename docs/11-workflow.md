# 23. Workflow for AI Agents

### Before implementation

1. Read the root `AGENTS.md`.
2. Read the relevant local `AGENTS.md`.
3. Identify whether the task belongs to the engine, shell or integration layer.
4. Inspect the target module and its direct dependencies.
5. Identify public interfaces and relevant tests.
6. Find the WPT or Test262 case that covers the behavior, if one exists.
7. Understand performance and memory implications.

Do not explore the entire repository unless the task requires it.

### During implementation

- Run the suite case that covers the change, before and after it (§16).
- Make the smallest coherent change.
- Preserve existing architecture.
- Do not rewrite unrelated code.
- Do not create unnecessary crates or abstractions.
- Keep interfaces explicit.
- Make the covering WPT or Test262 case pass. When no suite covers the
  behavior, record the gap in `docs/conformance-status.md`.
- Avoid unnecessary dependencies.
- Consider CPU, RAM, allocations and copying.
- Never introduce shell dependencies into the engine.
- Never bypass `zip-ffi` to access engine internals from Swift.
- Update local documentation when necessary.

### Testing strategy

Run the suite case that covers the change before the code, then after it. When
no case covers the behavior, the change is a gap and `docs/conformance-status.md`
records it.

Do not run the entire workspace test suite after every change.

1. Run tests for the modified module.
2. Run tests for the modified crate.
3. Run tests for directly affected dependent crates.
4. Run relevant Test262 tests when JavaScript runtime behavior is affected.
5. Run relevant WPT tests.
6. Run Clippy for affected crates.
7. Test the FFI boundary when its public interface changes.
8. Test ZipShell integration when shell integration changes.
9. Run broader tests only when shared interfaces or global behavior are affected.

Do not rerun unrelated tests without a technical reason.

### Performance validation

1. Establish a baseline.
2. Implement the change.
3. Run the same benchmark.
4. Compare CPU time, memory and allocations.
5. Keep the change only when the measured result justifies it.

### Final report

At the end of each task, report:

- What changed.
- Which modules and crates were affected.
- Whether the change belongs to the engine, shell or integration layer.
- Which tests were written first, and that they failed before the change.
- Which tests were executed.
- Whether tests passed.
- Performance and memory impact, if measured.
- Any remaining limitations.

# 24. Final Rule

Zip is an AI-developed project. Its architecture must make AI agents effective, reliable and efficient software developers.

The browser application and web engine must remain strictly independent.

The engine must be reusable, embeddable, headless-capable and platform-independent.

The shell must consume the engine through a stable public interface without knowing its internal implementation.

The resulting software must prioritize execution speed, low CPU usage and minimum RAM consumption.

**The ideal Zip architecture is AI-first in development, independent in design, fast at runtime, memory-efficient, and safe to modify without understanding the entire codebase.**
