---
unit: "51l"
name: cc-2-1-339
status: "Jet: \"51l ok\" 2026-12-08 (build). Built; waiting for review. Not merged."
roadmap: none (fix from the pilot; finding F114)
depends_on: ["18a", "18b", "18h"]
---

# Unit 51l: MIRAI reads a compiled Claude Code (2.1.339)

## Why

Claude Code updated itself to 2.1.339 on the pilot machine. MIRAI's no-model checks (S1: the
sandbox and permission settings keys; S2: the base sandbox profile) found none of their anchors,
so agents stay on the tested 2.1.337, and **new tickets stop starting in 7 days (~2026-12-15)**
unless a red team passes on the installed version. The launch note repeated the same anchor
sentence four times (F114).

## What changed in 2.1.339 (read 2026-12-08, the installed binaries, read-only)

| | 2.1.337 | 2.1.339 |
|---|---|---|
| Size | 412 MB | 307 MB |
| Main module | readable JavaScript (`// @bun @bun-cjs`, with a bytecode cache beside it) | `// @bun @bytecode` only: no source in the file |
| `["(version 1)",` (profile anchor) | 1 | 0 |
| `{allowedDomains:` (settings anchor) | 14 | 0 |
| `failIfUnavailable` as text | 26 | 7 |
| Strings | inside the code, quoted | packed one after another, nothing between them (`…turnsSandboxOnfailIfUnavailablegetSandboxRestartWarning…`) |

So this isn't a moved anchor: **the code is no longer in the file**. No anchor, sturdier or not,
can rebuild the settings schema's objects or the profile's array from a bytecode string pool. What
still holds in both layouts is that every string is there as text.

Tried and ruled out:
- **Catch the profile at run time.** Claude Code runs `/usr/bin/sandbox-exec -p '<profile>' …` by
  its absolute path; `CLAUDE_CODE_SHELL_PREFIX` and a `CLAUDE_CODE_SHELL` stand-in both receive
  only the inner command (tested on 2.1.339); `sandbox-exec` replaces itself with the command, so
  `ps` never shows the profile.
- **A published schema or changelog.** The npm package (2.1.339) holds only the native binary, a
  wrapper, README and SDK tool types; no settings schema, no changelog. The binary exports no
  settings schema (`claude --help`, `claude config`).
- Reference repos (`~/Projects/mirai-sources`): none reads a Claude Code binary.

## Scope and decisions

Each decision is mine unless marked; change any at review.

### 1. Tell the layouts apart

| Decision | Trade-off |
|---|---|
| A binary with none of the three anchors and the `// @bun @bytecode` mark is `layout: 'bytecode'`; anything else is read as before | A future layout change shows as "found 0 times", as today |
| Each list that can't be read says why in `why`, and a check says each reason **once** (parts unread for one reason are named together) | |

### 2. S1 on a compiled build: every listed key still there (D-1, for Jet)

| Decision | Trade-off |
|---|---|
| Every listed settings key, settings-object key and permission key is looked for as text in the whole file; one that's gone is `unknown`, as before | — |
| **A new key can't be seen in a compiled build.** S1 is `ok` when nothing listed is gone, and its note says so; the red team's live cases (S4: the floor holds in every template; the escape cases) are what show the sandbox still holds | **Weaker than before:** a new settings key whose default loosens the sandbox isn't flagged by S1. The live cases catch a loosening that affects MIRAI's templates; one that needs a setting MIRAI doesn't write is off by default (Claude Code's sandbox keys loosen only when set). The alternative, S1 `unknown` for every compiled build, stops every move and every ticket from ~2026-12-15, with no MIRAI update able to fix it |

### 3. S2 on both layouts: no new profile term

| Decision | Trade-off |
|---|---|
| The profile's **terms** are read from the whole file in both layouts: each operation an `allow`/`deny` names (`(allow file-read*`) and each filter with one plain argument (`(literal "/dev/null")`, `(global-name "…")`); a template's `${x}` is `${}`; text with an unprintable byte is no term | Coarser than the profile's lines: a new filter with two arguments, or a new argument inside an existing nested filter, isn't seen |
| A new term is **red** (both layouts) until someone reads it and the adapter data lists it (`profile_terms`, `terms_seen_on`); a term gone is no finding (a compiled build splits templates, so `${}` forms disappear) | Strings that happen to sit next to each other in the pool can make a term that's new by accident: that's a red a person clears, never a pass |
| Every listed profile line's literal parts (between its `${}`) are looked for as text; a `version` or `deny` line gone is red, any other line gone `unknown`, as before | |
| `profile_terms` seeded from 2.1.337 (125, the binary the lists were read from); 2.1.339's one new term, `(allow default`, read and listed with a comment (below) | |

**`(allow default` (new in 2.1.339).** A `"(version 1)"` then `"(allow default)"` profile string.
The compiled build can't show where it's used. Its neighbours in the string pool and the new
strings about the code-review eval's sandbox trial ("macOS's sandbox-exec didn't start here, as
happens inside another sandbox", "bubblewrap's trial exited") suggest a check that `sandbox-exec`
can start at all, not the profile agents' commands get. The red team on 2.1.339 is the evidence
that sandboxed commands still get the strict profile (S4, the escape and write cases). **Jet
decides at review** whether that's enough to list it.

### 4. Callers

`readBinaryFacts(path, expect)` takes the adapter data (for the text lookups); `mirai redteam run`,
`mirai redteam status` and the move at a ticket's start pass it.

Not done: any S1 way to see new keys in a compiled build (none found; candidates for later: ask
Anthropic for a settings schema export, or a red-team case per settings key that matters).

## What's logged

Checked against design/13 §2 and design/09 §4: no MVP field changes. The red-team result's S1/S2
check notes change wording (one reason once; the compiled-build note); `redteam status` shows the
same.

## Tests

`test/redteam/binary-layout.test.js` (T1–T5): the two layouts told apart from fixtures shaped like
each (not Anthropic's code); one reason once; terms read alike in both; S1/S2 on a compiled build
(nothing gone: ok; a key gone: unknown; a `version` line gone: red; a new term: red; adapter data
without terms: unknown); the terms check on a source build; the registry loads the terms.
`test/redteam/moves.test.js` 51l T6: a compiled build moves at a ticket's start when nothing is
gone or new, and waits for a person on a new term; the reader gets the adapter data. The real
2.1.337 and 2.1.339 binaries read by the new reader (test-results.md). The full suite.

## Done when

The suite is green, **the red team on 2.1.339 is GREEN** in a probe home (S1/S2 ok on the compiled
build, the live cases pass), Jet reviews (D-1 and `(allow default`); then release 0.4.6 with the
update steps and `caffeinate -i mirai redteam run` on Thudos.
