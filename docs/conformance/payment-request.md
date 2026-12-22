# `payment-request/` conformance

[Back to the conformance index](README.md)

66 test files: 2 pass, 64 fail, 0 skip, 0 not run. Remaining: 64 (0.2 % of all remaining).

Run of 2026-12-22 at WPT `3d7a5a5`. The scope and rules are in the [conformance index](README.md).

## By subfolder

From `target/wpt.payment-request.results` (the last full area run). Each scope runs alone with `tests/tools/run-subdir.sh SCOPE`. The results file credits every file the runner saw, support files included, so the total can differ from the score above.

| Scope | Test files | Pass | Fail | Skip |
|---|---:|---:|---:|---:|
| `payment-request/` | 38 | 1 | 36 | 1 |
| `payment-request/PaymentAddress` | 1 | 0 | 1 | 0 |
| `payment-request/PaymentMethodChangeEvent` | 2 | 0 | 2 | 0 |
| `payment-request/PaymentRequestUpdateEvent` | 8 | 1 | 7 | 0 |
| `payment-request/PaymentValidationErrors` | 3 | 0 | 3 | 0 |
| `payment-request/payment-response` | 15 | 0 | 15 | 0 |
| **Total** | **67** | **2** | **64** | **1** |

## Commands

```sh
tests/tools/run-subdir.sh --list payment-request
tests/tools/run-subdir.sh payment-request/SCOPE
```

Expectation file: `tests/zip-expectations/wpt.payment-request.expectations`.
