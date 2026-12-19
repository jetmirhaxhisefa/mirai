# Unit 57 test results (Phase 1a after check 2)

Branch `unit/57-build` (draft PR #254, https://github.com/jetmirhaxhisefa/mirai/pull/254), from
`main` 341acf6f.

The R2 section, the full suite and CI get filled in after R2.

## Unit tests

- **Thrice** (`scripts/thrice.mjs` at 23bb3b34): all 20 new or changed test files passed 3 times out of 3
  (60 of 60 runs). Added after that run: `test/calibration/rehearsal57.test.js` and the u57 case in
  `test/calibration/rehearsal-r7.test.js` (22 tests, green); they get their 3 runs with the full suite.

## Rehearsal (spec A.4)

| Part | Home | Launches | Result |
|---|---|---|---|
| R1 (stand-ins) | `~/.mirai-probes-u57-r1-tESzOf` (deleted on pass), J2's `u57-r1c-*` (deleted on pass) | 0 | **pass** 18/18. Two tries before this failed on the harness only: the stand-in ship wrote no `mr_opened`, so the shadow saw `ship` where it expected `opened` (fixed: the stand-in records the push and the MR, as the real ship does); and the note check didn't allow the park note's "Evidence: <path>" tail, which every park note has (fixed). Results: `~/.mirai-probe-results/u57-r1/2026-12-19T14-56-32-290Z/`, `~/.mirai-probe-results/u57-r1c/2026-12-19T14-56-30-326Z/` |
| R3 (seeded store) | `~/.mirai-probes-u57-r3-fmsMmp` (deleted on pass) | 0 | **pass** 11/11: 8 sections; BKT-2 excluded in no number; the byte search; `--from` the same; the session argv. Results: `~/.mirai-probe-results/u57-r3/2026-12-19T14-50-59-512Z/` |
| R4 (F189) | a forced failing `u57-r4-*` home, removed after the check | 0 | **pass** 7/7: no R1, R1c or R3 home left; their results kept; a failing step keeps its home and prints "probe home kept (a step failed): <path>" |
| R2 (real) | `/Users/jetmir.haxhisefa/.mirai-probes-u57-r2-I5XDCG` (prep `--kind u57` at 23bb3b34, seeded: old `docs/mirai` removed) | — | waits for Jet: publish, gh login, token |

## Cage and placement notes

- Cage files touched besides the spec's list: `src/agent/inputs.js`, `src/mcp/tools/commands.js`,
  `src/store/journal.js`, `src/trust/snapshot.js`, `src/adapters/claude-code.js`.
- Tests placed in files other than the spec names: inputs, the inbox and the approve Next →
  `test/store/lone-docs.test.js`; the host merge (F193) → `test/review/review-mr.test.js`; the
  send-back split → `ivyTakes` in `test/review/send-back.test.js`.
