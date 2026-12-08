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
| Full suite | PENDING |

## Red team on 2.1.339 (probe home)

PENDING
