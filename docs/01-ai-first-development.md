# 1. AI-First Development Philosophy

**Zip is an AI-developed software project. Its architecture, codebase, documentation, testing infrastructure, and development workflow must be designed primarily for AI agents.**

AI agents are the primary developers of this project. The codebase must make it possible for them to understand, implement, debug, optimize, test, and maintain complex browser-engine components efficiently.

This is not a traditional software project where AI is merely an optional coding assistant.

AI-driven development is a fundamental architectural requirement.

Every architectural and implementation decision must consider how effectively an AI agent can work with the code.

## 1.1 AI agents are the primary developers

All code must be written with AI-assisted development as the default workflow.

Requirements:

- Make code easy for AI agents to understand without loading the entire repository.
- Keep responsibilities explicit and narrowly scoped.
- Prefer predictable patterns over clever implementations.
- Make dependencies and data flow easy to identify.
- Keep functions and modules independently understandable.
- Avoid hidden side effects and implicit behavior.
- Provide clear interfaces between components.
- Keep implementation changes small and localized.
- Make debugging possible through focused tests and useful diagnostics.
- Document architectural decisions and important invariants.

Do not optimize the codebase solely for human reading preferences. Optimize it for reliable, efficient AI-driven development while keeping the resulting software maintainable for humans.

## 1.2 Optimize the repository for AI context efficiency

AI context is a development resource and must be treated carefully.

An agent should not need to understand the entire browser engine to implement a feature in one subsystem.

Requirements:

- Keep source files focused.
- Avoid enormous files containing unrelated functionality.
- Keep root instructions concise.
- Use local `AGENTS.md` files for subsystem-specific rules.
- Keep documentation close to the code it describes.
- Avoid duplicating architectural explanations.
- Make important types and interfaces easy to discover.
- Keep tests close to the implementation.
- Use predictable naming and directory structures.
- Avoid unnecessary abstraction layers.

For a localized task, an agent should ideally need only:

1. Root project instructions.
2. Relevant subsystem instructions.
3. The target module.
4. Its direct dependencies.
5. Relevant tests.

Do not require agents to inspect unrelated crates or load the entire repository.

## 1.3 Architecture must support independent AI work

The project must be modular enough for multiple AI agents to work on different subsystems with minimal conflicts.

Requirements:

- Define clear ownership boundaries between modules.
- Minimize shared mutable state.
- Keep public interfaces explicit.
- Avoid unnecessary cross-crate dependencies.
- Define contracts between subsystems.
- Make components independently testable.
- Avoid large changes spanning unrelated modules.
- Keep integration points limited and documented.

Parallel AI development must be possible without multiple agents constantly modifying the same files.

Before parallelizing work, identify the files and interfaces each task owns.

Do not allow multiple agents to modify the same module simultaneously without an explicit coordination strategy.

## 1.4 AI-friendly implementation rules

Prefer:

- Small functions with clear inputs and outputs.
- Explicit structs and enums.
- Predictable error handling.
- Straightforward control flow.
- Strong typing.
- Local invariants.
- Deterministic tests.
- Explicit ownership and lifetimes.
- Reusable, well-defined interfaces.

Avoid:

- Overly clever implementations.
- Unnecessary macros.
- Deep inheritance-like trait hierarchies.
- Generic abstractions without a clear benefit.
- Hidden global state.
- Implicit initialization requirements.
- Excessive indirection.
- Unnecessary code generation.
- Duplicated implementations of the same behavior.

The objective is to minimize the reasoning required to understand and safely modify code.

## 1.5 AI agents must verify their own work

Never assume that generated code is correct.

Every implementation must be validated.

AI agents must:

- Inspect existing code before modifying it.
- Follow established architecture and conventions.
- Run the WPT case that covers the behavior before the change and after it
  (§16).
- When no suite case covers the behavior, record the gap in
  `third-party/raiton-engine/docs/conformance/README.md`; do not write a test of your own.
- Run tests for modified modules and affected crates.
- Run relevant WPT tests for browser behavior changes.
- Run Clippy for affected crates.
- Check performance and memory implications.
- Review their own changes for unrelated modifications.
- Report tests that were not executed.

Never claim that a feature works without appropriate validation.

Never silently ignore failing tests.

## 1.6 Documentation is part of the implementation

Documentation is essential for AI agents.

Every subsystem must explain:

- Its responsibility.
- Its public interfaces.
- Its dependencies.
- Its important invariants.
- Its data ownership rules.
- Its testing commands.
- Its performance constraints.
- Its memory constraints.

Update documentation when implementation changes invalidate existing explanations.

Do not create excessive documentation that repeats source code or existing instructions.

Prefer concise, actionable documentation.

## 1.7 AI development must not compromise software quality

AI-first does not mean accepting lower engineering standards.

All generated and modified code must follow the same requirements as manually written production code.

- Correctness is mandatory.
- Performance is measurable.
- Memory usage matters.
- Security is mandatory.
- Tests are required.
- Architecture must remain coherent.
- Zip is in development: a missing feature or a failing conformance case is work in progress, not technical debt. Record it in the conformance record.

**The codebase must be optimized for AI development, but the resulting browser engine must be optimized for real-world execution.**

