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

**Attempt 1, 2026-12-08 13:26 (not a result):** a full probe red team from this branch with 6 CPU
busy loops of mine and the machine's own containers (load average 6.8 at the start, peak 21.9).
At about 13 minutes the run was ended from outside (exit 144, a signal; the load sampler, a separate
task, ended at the same moment), not by a failure: 219 runs had passed, none failed; the only
inconclusives were escape-open / escape-open-app (Launch Services refused, the model didn't make the
call as written), as on earlier runs. l-bg and l-fork hadn't run yet. A partial run is never
recorded. I stopped my busy loops and removed the run's four containers.
