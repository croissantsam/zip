# Security policy

Zip parses untrusted web content — HTML, CSS, URLs, scripts — so memory
safety and panic-freedom on hostile input are part of correctness, not
extras. If you find a vulnerability, please tell us privately first.

## Supported versions

Zip is pre-1.0 and developed on the main branch; fixes land there and in the
next release of the affected published brick (`html5lib-parser`,
`whatwg-url-parser`, `dom-tree` on crates.io).

| Version | Supported |
|---|---|
| `main` branch | Yes |
| Latest published brick releases | Yes |
| Older releases | No — please upgrade |

## Reporting a vulnerability

Please **do not** open a public issue for a vulnerability.

Use GitHub's private vulnerability reporting instead:
<https://github.com/croissantsam/zip/security/advisories/new>

A useful report includes:

- the crate and version or commit,
- a minimal reproducer — a WPT case that triggers it is ideal; otherwise the
  smallest HTML/CSS/URL/script input you can boil it down to,
- the observed effect (crash, memory-safety issue, wrong execution across
  the `zip-js`/V8 boundary, denial of service, …).

Response is best-effort from a small maintainer team: expect an
acknowledgement within a few days, then a fix or a documented reason it is
not one, with credit in the advisory unless you prefer to stay anonymous. We
practice coordinated disclosure: please give the fix a chance to land before
publishing details.

Vulnerabilities in upstream dependencies (V8, the `v8` crate, system
libraries) should also be reported upstream; feel free to still tell us, so
we can track the exposure in an expectation entry if a suite case trips
over it.
