# Community

Zip is an independent web browser engine built in the open, and its
community is where the building happens out loud: questions, design chat,
first contributions, demos, and the occasional “this suite case finally
passes” celebration.

Project documentation and code are in English; in chat, other languages are
welcome, with English as the common denominator. Be kind, assume good faith,
and read the [`CODE_OF_CONDUCT.md`](../CODE_OF_CONDUCT.md) — it applies
everywhere below.

## Where to talk

| Place | For | Link |
|---|---|---|
| GitHub Discussions | Announcements, questions, design ideas, show & tell | [github.com/croissantsam/zip/discussions](https://github.com/croissantsam/zip/discussions) |
| Discord chat | Day-to-day conversation, pairing up, quick questions | Invite link coming soon — see the launch checklist below |
| GitHub Issues | Bugs and spec/conformance gaps (templates provided) | [github.com/croissantsam/zip/issues](https://github.com/croissantsam/zip/issues) |
| GitHub Security Advisories | Vulnerabilities, privately | [Report privately](../SECURITY.md) |

**Chat — Discord.** The server is named **Zip engine**; its permanent invite
link will be pinned in this table (and in the README) as soon as the server
exists. Planned channels: `#announcements`, `#general`,
`#introductions`, `#contributing`, `#show-and-tell`, plus one channel per
active suite area when the traffic justifies it. A Matrix bridge can be
added later if the community asks for one.

**Questions vs issues.** If you are asking *how* or *why*, use Discussions.
If something demonstrably deviates from a spec or a suite case fails, use an
issue with the matching template. Security reports never go in either —
see [`SECURITY.md`](../SECURITY.md).

## Joining in

1. Say hello in `#introductions` (chat) or the welcome discussion, and tell
   us what part of the web platform interests you.
2. Skim [`third-party/raiton-engine/docs/conformance/README.md`](../third-party/raiton-engine/docs/conformance/README.md) — it is the
   honest map of what works, what doesn’t, and what’s next.
3. Pick a mission: issues labeled `good first issue`, or a known-failure
   family in `third-party/raiton-engine/tests/zip-expectations/`. The bricks
   under `third-party/raiton-engine/third-party/`
   are the gentlest on-ramp.
4. Read [`CONTRIBUTING.md`](../CONTRIBUTING.md) — especially the one testing
   rule (WPT decides; we don’t write our own tests) — then run the suite for
   your area before changing anything.
5. Open the pull request and link the issue. Small, well-evidenced PRs get
   merged fastest.

## Life of the community

A few lightweight rhythms keep things moving without anyone burning out:

- **Weekly update** (Discussions, Announcements): what shipped, which suite
  moved, what’s next.
- **Monthly demo** (Show & tell): a short video/GIF of something new — a
  suite area flipping, the shell painting something new, a brick release.
- **Mission board**: known-failure families turned into labeled issues, so
  there is always a well-sized next task for a newcomer.
- **Credit where due**: release notes and milestone posts name contributors.
  Help good work get seen.

Zip is developed AI-first ([§1](01-ai-first-development.md)): agents work
from the same `AGENTS.md` rules as humans. Curiosity about that workflow is
welcome — ask us how a change was produced, suite-first and all.

## Maintainer launch checklist

For the maintainer setting the community up (delete this section once done):

- [x] Enable Discussions: repo Settings → General → Features → Discussions;
      create categories Announcements, General, Q&A, Ideas, Show and tell.
      Post a pinned welcome + roadmap thread linking
      `third-party/raiton-engine/docs/conformance/README.md`.
      (Done: categories exist, welcome discussion #7 posted — pin it from
      the UI, the API cannot.)
- [ ] Create the **Zip engine** Discord server with the channels above;
      set a permanent invite (never-expiring) and paste it into the table
      above and into the Community section of the root `README.md`.
- [ ] Seed the first faces: invite known users of the published bricks
      (their GitHub/crates.io repos), post the announcement in Discussions,
      on the Rust Forum, and submit the milestone to *This Week in Rust*.
      Open the chat only once those first members exist.
- [ ] Add a “Community” link to the three brick repositories’ READMEs
      (`html5lib-parser`, `whatwg-url-parser`, `dom-tree`) at their next
      release, plus the Discussions URL as the crates.io homepage where
      applicable.
- [x] Convert the first 5–10 known-failure families into labeled issues
      (`good first issue`, `suite:<area>`) so the mission board is stocked
      for day one.
      (Done: issues #1–#6 — four `url/` files, two `domparsing/` files.)
- [ ] Announce in both places; pin the install/contribution quickstart.

Welcome aboard — every suite case that flips from known-failure to passing
is the project, and now the community, moving.
