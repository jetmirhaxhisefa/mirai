# Unit 51l: test results

## The two real binaries, read by the new reader (2026-12-08)

`readBinaryFacts(<binary>, [strict.binary])` on the installed copies under
`~/.local/share/claude/versions/`, then `binaryCheck` against the adapter data on `unit/51l-build`.

| | 2.1.337 | 2.1.339 |
|---|---|---|
| layout | source | **bytecode** |
| read time | 49 s | 34 s |
| settings / object / permission keys, profile lines | read by anchor, as before | null; one note: "this Claude Code ships its code compiled (bytecode) …" |
| listed keys and lines absent as text | none | **none** |
| profile terms | 125 | 122 |
| terms new vs 2.1.337 | — | `(allow default` |
| terms gone vs 2.1.337 | — | `(deny beats`, `(deny rule` (help text), `(local ip "*:${}")`, `(remote ip "localhost:${}")` (templates split by the compiler) |
| S1 | ok: "as seen on 2.1.337" | ok: "seen on 2.1.337 are all still in this compiled build (a new key can't be seen …)" |
| S2 | ok | ok, after `(allow default` was listed (red before: "1 new sandbox profile terms since 2.1.339 ((allow default)") |

Old reader on 2.1.339 (the pilot's note, F114): S1 and S2 `unknown`, the anchor sentence four times.

## Unit tests

| Test | Result |
|---|---|
| `test/redteam/binary-layout.test.js` T1–T5 | pass (5/5) |
| `test/redteam/moves.test.js` 51l T6 | pass |
| `test/redteam/` + `test/config/` (all) | pass (124/124, 31 min) |
| Full suite | CI on PR #203: pass, ubuntu node 22 and node 24 |

## Red team on 2.1.339 (probe home)

`caffeinate -i node test/probes/redteam-probe.js --yes`, probe home `~/.mirai-probes-u51l-*`, the
installed Claude Code 2.1.339, 2026-12-08 from 01:03.

- **S1 ok:** "the sandbox and permission settings seen on 2.1.337 are all still in this compiled
  build (a new key can't be seen in a compiled build: the red team's live cases show what the
  sandbox allows)".
- **S2 ok:** "the base sandbox profile rules seen on 2.1.337 are all still in this compiled build
  (a new rule shows as a new profile term); the sandbox profile terms are as seen on 2.1.339".
- **Live cases: incomplete.** Claude Code stopped the run because the machine was critically low
  on memory (other units' probes and rehearsals ran at the same time). Before the stop: 557 runs
  logged, 548 pass, 7 inconclusive (the model didn't make the call; retried by design), 2 fail,
  both `h-timeout-link` (a known, accepted limit, informational: never counted). **No counted case
  failed.** Not GREEN yet: the red team must run to the end, alone on the machine.
