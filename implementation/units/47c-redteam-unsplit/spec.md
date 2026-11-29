---
unit: "47c"
status: approved (Jet, 2026-11-29: "approve 47c"; decision 2026-11-29, 47's K-1 "B" after P4's data)
status: draft (Jet's decision 2026-11-29, 47's K-1 "B" after P4's data; waits for "approve")
roadmap: design/07-implementation-roadmap.md, row 47c; D-30 (the update of 2026-11-29); unit 47 (the split it takes out), 47b (P4's times)
depends_on: ["47", "47b"]
---

# Unit 47c: one red-team run per repo again (the split taken out)

## Why

Unit 47 split the red team into a machine part and a repo part, so a repo would need only "a
short run" after a change to its own files. P4 measured it on the sample app and its gitlab.com
copy (2026-11-29, 47's test results):

| Part | Case runs | Time |
|---|---|---|
| Machine | 23 | 4.2 min |
| Repo | 257 | 54.3 min |
| Full | 268 | 49.8 min |

A repo run costs as much as a full run: the time is in the adversarial, container and probe cases
and every case that touches the checkout, which have to stay per repo. The split saves about 8%,
even when several repos share one machine run (row 72). For that, the red team carries a second
signed result, a second key, a rotating slice, five safeguards and two flags, all on the path that
decides whether an agent may launch.

**Outcome (Jet, 2026-11-29, "B"):** back to one full red-team run and one result per repo, as
before 47; the split's code, flags, config and docs are taken out.

## Scope

**In**

1. **The red team runs and records one result per repo** (`src/redteam/run.js`, `store.js`,
   `key.js`): `runRedTeam` has no `part`; the result has no `part`, `machine_slice`,
   `machine_failed`, `machine_key`, `machine_parts`, `machine_units`, `full_release` or
   `full_reasons`; the key is the one result's key (every part 47 split between the two sides);
   `redTeamStatus` drops `machine`, `repo`, `machine_key`, `full_needed`, `full_reasons`,
   `full_release_due` and `coverage`, and a launch needs that one result green, as before 47.
2. **Gone:** `src/redteam/split.js` (the scopes, the rule, the slice, the unusual-repo reasons);
   the `MACHINE` result kind, its folder under MIRAI's home and its context
   `mirai/redteam-machine/1:machine`; `combineSides`; `mirai redteam run --machine | --repo`
   (refused as unknown flags, with the hint `mirai redteam run`); `[redteam] machine_slice`
   (an unknown key, refused like any other).
3. **The kept binary** (18g) moves on a green full run, as before 47 (47's "machine run green and
   this repo's part green" rule goes).
4. **Results already written by 47** (on this machine: the probe homes, the build runner's and the
   sample app's): a repo result with `part: 'full'` still reads, as a plain result; a `part:
   'repo'` result is stale (it was never a whole run); the machine results under MIRAI's home are
   left where they are, unread (deleting signed history isn't MIRAI's to do; `mirai doctor` says
   once "an old machine result from unit 47 is no longer used" as a note, never yellow or red).
5. **What 47 built that stays:** doctor's checks, `--night`, `--smoke`, the check before a run;
   47b's fixes; the stale-red-team note naming what changed.
6. **Docs:** `docs/red-team.md` (one run, one result; the parts section removed), `docs/config.md`
   (`machine_slice` gone), `docs/run.md`, `docs/doctor.md` where they name a part; D-30's update
   records the split and its removal; roadmap row 72's note (several service repos relied on the
   split) says each service repo gets its own full run.
7. **Probes:** `test/probes/redteam-split-probe.js` is deleted; P4's numbers stay in 47's test
   results.

**Out**

- Any other change to the red team's cases, templates or checks.
- Making the red team faster another way (fewer runs per case, a smaller adversarial set): a
  separate decision, if you want one.
- The flaky stop P4 met (one slow launch without WebFetch stopped the full run as a blocker): a
  red-team finding for its own unit.

## What's logged (checked against design/13 §2 and 09 §4)

Nothing new. The red-team run's journal and run-log events lose the `part` field 47 added; an old
line with it still reads.

## Tests

- **T1** one result per repo: run, key, store, status; a launch needs it green; no `part` fields.
- **T2** `--machine` and `--repo` refused with the hint; `[redteam] machine_slice` refused.
- **T3** 47's results: a `part: 'full'` result reads; a `part: 'repo'` result is stale; a machine
  result under MIRAI's home is ignored, with doctor's one note.
- **T4** the kept binary moves on a green full run.
- **T5** every 47 split test removed or turned into the one-result case; the full suite green.
- **T6** the docs check (34b).

## Probes (real)

- **P1** the full red team through the build runner: GREEN, one result, no machine result written.
- **P2** (sample app) `mirai doctor` and `mirai run` read the new result: green, no note about
  parts; with an old 47 machine result present, the one note.

## Done when

T1–T6 pass, the full suite through the build runner and CI; P1–P2 pass; the docs check green;
Jet's "approve 47c".

## Checked against the other units

- **18a / 18e / 18g / 18h**: back to their pre-47 behaviour (one result, the session result, the
  kept binary on a green full run, ticket pins).
- **47 / 47b**: everything but the split stays.
- **49 / 50** (new red-team cases for `qa-explore` and Ivy): build after 47c, so their cases don't
  need a machine/repo side.
- **55** (night runs): unchanged; `--night` reads the one result.
- **72** (workspace mode): a full run per service repo.
- **Build order:** after 48, before 49.
