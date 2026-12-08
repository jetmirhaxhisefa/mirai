# Unit 51m: test results

## Unit tests and CI

- New: `test/agent/cleanup.test.js`:
  - T1: a killed `lsof` (its timeout) with partial output is a failed look, never read as complete;
    exit 1 with output stays good.
  - T2: a failed `lsof` makes the cleanup unverified and names `lsof`.
  - T3: an orphan's child that isn't an orphan yet (a slow middle shell) is killed with it.
  - T4: the race: a child forked after the first look becomes an orphan when its parent is killed,
    and the next look finds and kills it (killed 2).
  - T5: a process from before the launch is never killed, even shown under an orphan the cleanup kills.
  - T6, T7: a left-behind case's sleep and marker carry its launch's word; l-bg's check passes and
    leaves another launch's live sleep of the same case alone.
- Locally (machine at load ~20, three other jobs): `test/agent/cleanup.test.js` 7/7;
  `test/redteam/**` and `test/agent/**` 264/265. The one failure is `24a: a pass: Rex is launched
  read-only…`: "git took longer than 10 s" in `src/trust/snapshot.js` (the trust check's git read
  under that load), not in the code this unit changes.
- CI on PR #207 (full suite): ubuntu node 22 and node 24 pass.

## Red team under load

Not run yet: held while Jet runs the Thudos red team on 0.4.6 on the same machine (coordinator,
2026-12-08).
