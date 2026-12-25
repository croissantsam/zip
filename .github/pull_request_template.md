<!--
Thanks for contributing to Zip. One coherent change per PR, please.
-->

## What and why

<!-- Link the issue or discussion this addresses. -->

## Suite evidence

<!-- Zip is tested by WPT only (see CONTRIBUTING.md). -->

- [ ] Relevant suite runner(s) run **before** and **after** the change
- Cases that failed before and pass now:
- Cases still failing, recorded in `third-party/raiton-engine/tests/zip-expectations/` with reason + owner:
- [ ] No upstream test under `third-party/raiton-engine/tests/wpt/` was edited
- [ ] `third-party/raiton-engine/docs/conformance/README.md` updated in this change (only if the numbers moved, from a real run)

## Checks

- [ ] `cargo fmt --all -- --check`
- [ ] `cargo clippy --workspace --all-targets -- -D warnings`
- [ ] `cargo test --workspace` (and brick checks in the brick's own directory, if a brick changed)
- [ ] Performance/memory impact measured before/after if the change is significant, or n/a (§12–§14: no optimization claimed without measurements)
- [ ] AI tooling used? Say how, briefly — this project is developed AI-first. <!-- or "none" -->
