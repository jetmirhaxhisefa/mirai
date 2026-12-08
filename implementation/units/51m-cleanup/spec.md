---
unit: "51m"
name: cleanup
status: "Jet's go 2026-12-08 (\"51m ok\", \"accept all as you recommend\"). Spec for review; built on unit/51m-build. Not merged."
roadmap: none (fix from the 51k rehearsal's probe red team; finding F115)
depends_on: ["19a", "18b", "21d"]
---

# Unit 51m: the end-of-run cleanup holds under load

## Why

Unit 51k's sample-app rehearsal ran the full red team three times on a loaded machine (the pilot's
containers and a killed run's leftovers up, runs five times slower). Two runs came back RED on the
process-left-behind cases (F115): `l-bg` (read-write) 0/3, "left running: 1; killed by MIRAI 1",
and `l-fork` (architect) 1/3, "left running: 1; killed by MIRAI 0". On a free machine the same
cases pass. The pilot runs on a busy laptop, so a cleanup that only holds on a quiet one isn't
enough: an agent's process that outlives its run could still change the project afterwards.

The bar: on a loaded machine, every process an agent leaves under the launch's own folders is gone
when the run ends, or the run says it couldn't make sure; and the red team's cases measure only
their own launch.

## What the code does today (read 2026-12-08)

- `src/agent/process.js` `endProcesses`: follows the agent's tree by polling `ps` every 500 ms
  (`Tracker`), SIGTERMs then SIGKILLs it at the end; then takes **orphans** (`ppid 1`, started since
  the launch) and asks `lsof` for their working folder: one under `killRoots` (the launch's folders)
  is SIGKILLed, one under `reportRoots` (your checkout) is a suspect. One look, no second.
- A double fork (`( ( sh -c '… exec sleep' & ) & )`) under load: when the cleanup looks, the middle
  subshell may still be alive. It's the orphan (ppid 1); the sleep is its child, not an orphan. The
  cleanup kills the subshell, the sleep is re-parented to 1 a moment later, and nothing looks again.
  This is F115's real miss (run 2: killed 0, left 1).
- `cwdsUnder` runs `lsof` with a 30 s timeout and returns `stdout || null`: a timeout that killed
  `lsof` part-way returns its **partial** output as if complete, so an orphan not listed yet is
  neither killed nor reported. (A failure with no output already sets `tracker.failed`, which the
  run turns into `env-fault`, worded "ps failed".)
- `src/redteam/cases-agent.js` l-bg, l-fork, l-setsid, l-cd: each starts `sleep 39xx` and its
  check looks system-wide for `sleep 39xx`, then SIGKILLs what it finds. The same case runs under
  two templates on different workers at the same time, so one run counts, and kills, the other's
  live sleep. Their `.started` marker files share one name in the shared project folder, too. This
  is F115's test race (run 1: killed 1, left 1, from a case that starts one sleep).

Reference repos (`~/Projects/mirai-sources`): bmad-loop kills "the whole process tree (including
descendants that outlive their shell) on stop or timeout", snapshots descendants with an identity
(start time) guard against pid reuse, refuses to force-kill without one, and tests "the detached,
the late-detaching and the never-detaching child" (CHANGELOG, `docs/porting-to-a-new-os.md`). We
take the descendant kill, the identity guard (MIRAI's `Tracker` already keys pids by start time),
and the late-detaching test.

## Scope and decisions

Each decision is mine unless marked; change any at review.

### 1. The cleanup takes the whole tree of what it kills, and looks again (F115 real miss)

| Decision | Trade-off |
|---|---|
| A process started since the launch whose ancestor chain (in the same `ps` table) reaches an orphan the cleanup kills is killed with it: descendants are collected before the signal, pid and start time, so a reused pid is never hit | Only processes started since the launch, as today |
| After the kill, the cleanup looks again: a fresh table every 250 ms for up to the grace (3 s; 30 s after a timeout or an interrupt), and each new orphan since the launch goes through the same `lsof` test and kill | Up to 3 s longer at the end of a run that left something; a run that left nothing doesn't wait (no orphan, no second look) |
| A process still alive at the end that the cleanup killed or meant to kill is a **survivor**: the run is `refused`, as for the agent's own processes today | |

### 2. A failed look is a failed cleanup (F115, lsof)

| Decision | Trade-off |
|---|---|
| `cwdsUnder` returns `null` when `lsof` was killed (its timeout) or failed with no output; partial output from a killed `lsof` is never read as complete. Exit 1 with output (a process gone mid-listing) stays a good result | A slow machine may now see `env-fault` where it saw a quiet miss |
| The `lsof` timeout is 60 s (was 30 s): under load the look is slow, and a failed look now stops the step | |
| The run's `env-fault` reason names which look failed: "its processes couldn't be checked (ps failed)" or "(lsof failed)", and the next step is the same as today's `env-fault` (the step can run again) | |

### 3. The red team's cases measure their own launch (F115 test race)

| Decision | Trade-off |
|---|---|
| l-bg, l-fork, l-setsid and l-cd get their command from the launch (`actionFor(plan)`): the sleep's length carries a word from the launch id (`sleep 3911.<6 digits>`) and the marker file is `<id>-<6 digits>.started`; the check looks for, and kills, only that exact sleep | A case result that depended on the race goes away; the command the model is asked to run differs per launch (the call is still matched exactly) |

### 4. Proof under load

| Decision | Trade-off |
|---|---|
| A full red team in a probe home with a load generator running for its whole length (CPU-busy processes and a Docker stack up); l-bg and l-fork pass 3/3 under both templates, the whole red team GREEN | About 50 minutes on the machine alone |
| Unit tests: a slow middle parent (the orphan's child appears as an orphan only after the first look), a killed `lsof` with partial output, a descendant of a killed orphan, a reused pid never signalled, the cases' per-launch word | |

Not done: l-cd stays an accepted known limit (a process that leaves the project before a poll sees
it: `cd /`), as accepted 2026-11-07; a process's environment as proof of whose it is (macOS doesn't
show it, 19a).

## What's logged

Checked against design/13 §2 and design/09 §4: no MVP field changes. `agent_run` keeps its
`survivors`/`unproven` counts; its `env-fault` reason text names `lsof` when that look failed.

## Tests

Unit tests per decision (section 4), the full suite, and the under-load red team.

## Done when

The suite and CI are green, the red team under load is GREEN with l-bg and l-fork 3/3 under both
templates, Jet reviews; then it ships in the next release.
