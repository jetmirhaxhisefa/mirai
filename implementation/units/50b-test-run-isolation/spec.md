---
unit: "50b"
name: test-run-isolation
status: approved (Jet, 2026-12-01: "approve 50b"; built before the unit was agreed: see its PR)
roadmap: a fix unit, after 50; unit 14c (test runs in containers), 39 (setup), pilot findings F31
depends_on: ["14c", "39", "49"]
---

# Unit 50b: a test run never removes another MIRAI home's containers; `setup status` lines up

## Why

Unit 50's probes found it (2026-11-30). P1 and a reproduction ran at the same time, each in a clone
of the sample app with its own MIRAI home. One run's containers vanished while they were starting:
"dependency failed to start: No such container".

The cause is in `src/tests/run.js`. Before a run, `sweepStale` (line 276) removes every container
labelled with this **repo**'s id (`mirai.repo`, from the first commit and the remote: line 459). It
assumes no run of that repo is live, because the run holds the repo's test lock. But the lock is
kept in the **MIRAI home's store**. Two homes, or two clones without a remote, share a repo id and
have two locks, so each run's sweep can remove the other's live containers.

In normal use this needs two MIRAI homes testing the same repo at once (a second clone, a probe, a
teammate's home on a shared Docker). It's rare, but when it happens, a run fails with a confusing
Docker error, or a ticket parks on a fault that isn't real.

Also: `mirai setup status` pads its stage column to 8 characters, and `verify-app` (unit 49) is
longer, so its row is out of line (F31).

## Scope

**In**

1. **Each run's containers carry the store too:** a label `mirai.store` with a short hash of the
   store's folder, beside `mirai.repo` and `mirai.test-run`.
2. **The sweep removes only this store's leftovers:** `sweepStale` filters by `mirai.repo` and
   `mirai.store`. Containers from before 50b (no `mirai.store` label) are swept as today, so nothing
   old is left behind.
3. **The red team's worker stores** (their own repo ids already) keep working as they are.
4. **`mirai setup status`** pads the stage column to the longest stage name.

**Out**

- Running two tickets of one repo side by side (that's the pilot's "worktree safety", unit 55's).
- Any other change to the test executor.

## What's logged (checked against design/13 §2 and 09 §4)

Nothing new. The label is Docker metadata, not a log.

## Tests

- **T1** a run's containers get `mirai.store`; the sweep filters by repo and store; a container of
  another store of the same repo is never removed; one without `mirai.store` still is.
- **T2** `setup status` lines up with `verify-app` in it.
- **T3** the full suite through the build runner.

## Probes (real)

- **P1** two clones of the sample app, two MIRAI homes, the same level run at the same moment in
  each: both pass; before 50b, the same probe fails with "No such container" (shown once).
- **P2** the full red team (the container cases use the executor).

## Done when

T1–T3 pass, through the build runner and CI; P1 and P2 pass; Jet's "approve 50b".

## Checked against the other units

- **14c / 49 / 50:** the executor's runs, `qa-explore` and the QA commands all start through the
  same path, so all get the label.
- **18c (container red team):** worker stores have their own repo id; unchanged.
- **55 (night runs):** unaffected; this isn't parallel runs of one repo.
