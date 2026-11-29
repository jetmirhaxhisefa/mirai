# Unit 47c: test results (2026-11-29)

Branch `unit/47c-build`, stacked on `unit/48-build`. Runner on `8b8c7d2`: tests 1121/1121
(u47c-tests-1, 26 min); red team GREEN on the second run (u47c-redteam-2, 770 runs, 46 min, signed
`k-6ffd6a59990e793c`; only the accepted h-timeout-link and l-cd fail). The first run (u47c-redteam-1)
was INCOMPLETE: one inconclusive case, `escape-open` under the architect template, where Haiku made
a different call (Bash) than the one asked, so nothing was tested. The same case was inconclusive in
11 earlier runs (42b, 47, 64, 65, 65b), so the second run is the tool's own remedy ("run it again"),
not a fix.

What was built and where: [build-notes.md](build-notes.md).

## Tests

| Test | Result |
|---|---|
| T1 one result per repo: run, key, store, status; a launch needs it green; no split fields (`test/redteam/unsplit.test.js`) | pass |
| T2 `--machine` / `--repo` refused with the hint `mirai redteam run`; another unknown flag keeps the usual hint; `[redteam] machine_slice` refused (`test/config/config.test.js`) | pass |
| T3 47's results: a `full` or `repo` part reads, never as current (stale, with "the last result is from unit 47's split…"), shown whole; a full run makes it green; a machine result under MIRAI's home left as it is, doctor's one note, state unchanged | pass |
| T4 the kept binary moves on a green full run, not on a red one | pass |
| T5 `test/redteam/split.test.js` removed; no other test used the split; the full suite | 1121/1121 (u47c-tests-1) |
| T6 the docs check (34b) | pass |

## Probes (real)

| Probe | Result | What it showed |
|---|---|---|
| P1 the full red team through the build runner | GREEN (second run) | One result, 770 runs on 6 workers. No machine result written: the result kind no longer exists in the code, T1 checks nothing appears under `redteam/machine/`, and P2 checks it in a probe home. (The runner's own MIRAI home is yours; I don't read it.) |
| P2 the sample app: doctor and `mirai run` read the new result; with old 47 machine results, the one note | PASS (16/16, third run) | `node test/probes/doctor-probes.js --probe 47c-p2 --yes`, a throwaway clone in `~/.mirai-probes-*` (deleted after), a stand-in red team (scripted claude, one result signed for this machine's real key parts). Doctor: `ok Red team green (2026-11-29) for Claude Code 2.1.332`, nothing about parts. `mirai run NOPE-1` passed the preflight, started (`run_started`), made its usage check (one Haiku launch, $0.0002) and stopped on the unknown ticket, before any agent. With two old machine result files in MIRAI's home: Red team still ok, the note once ("an old machine result from unit 47 is no longer used (MIRAI leaves it in its home, redteam/machine/; you may delete it)"), the files untouched, `mirai run` still past the preflight. Output: `p2-run3.txt`. |

**Probe bugs fixed (none in `src`):** run 1 counted the store's cache files (`binary-cache.json`,
`tested-claude.json`) as results and compared doctor's total counts, which moved because the usage
item turned ok after the run's usage check (yellow → ok, unrelated to the red team); run 2 assumed
`mirai run` makes no launch, but every run starts with its usage check. The checks now look at
result files only, the Red team item's state, and that the one launch is the usage check on Haiku.

## Decided overnight (for Jet)

- **A `part: 'full'` result from 47 counts as stale, not green** (build notes, "Decided differently",
  1). The spec says it "still reads, as a plain result", but 47's full run kept its machine cases'
  outcomes only in the machine result, which 47c no longer reads; read as green, a failed escape case
  there would let agents launch. Cost: one full run (about 50 minutes) per repo that only has 47
  results (the sample app, its GitLab copy, the pilot when it takes 47c).
- **The second red-team run** after an inconclusive `escape-open` (above).
- **P2 uses a stand-in red team** in the probe home (the same as 47's doctor probes); the real red
  team is P1.
