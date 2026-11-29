# Unit 47c build notes

One red-team run and one result per repo again. Unit 47's split (commit `2b45340`, recorded in
`d675368`) is reverted; everything else 47 and 47b built stays.

## How it was done

`git revert --no-commit 2b45340`, then the three conflicts resolved by hand:

- `src/redteam/store.js`: pre-47 again, keeping 47b's `RESULT_MAX_BYTES` (read and parse up to 16 MB).
- `src/config/config-schema.js`: `[redteam]` gone (and `redteam.*` from the project layer); 47's
  `[doctor]` and 48's `[review]` stay.
- `src/redteam/split.js`: deleted (a later wording fix to one of its case notes goes with it).

After that, `src/redteam/` and `src/cli/commands/redteam.js` are byte for byte what they were
before `2b45340`, plus 47b's store fix and the 47c additions below.

## What was removed, and where

| Gone | Where it was |
|---|---|
| `split.js`: the scopes, the machine rule, `MACHINE_CASES`, `MOVED_TO_REPO`, the rotating slice, `fullRunReasons` | `src/redteam/split.js` |
| `runRedTeam`'s `part`, `slice` and `release`; the machine and repo results; `combineSides`; `lastRepoResult`; the run's `part`, `gate`, `results` | `src/redteam/run.js` |
| `redTeamStatus`'s `machine`, `repo`, `machine_key`, `full_needed`, `full_reasons`, `full_release_due`, `coverage` (and its `release` option) | `src/redteam/run.js` |
| The result's `part`, `machine_slice`, `machine_failed`, `machine_key`, `machine_parts`, `machine_units`, `full_release`, `full_reasons` | `src/redteam/run.js`, `report.js` |
| `MACHINE_KEY_PARTS`, `REPO_KEY_PARTS`, `machinePartsOf`, `repoPartsOf`; `changedParts`' `names` | `src/redteam/key.js` |
| The `MACHINE` result kind (MIRAI's home, `mirai/redteam-machine/1:machine`), `resultDir`, `identOf`, `statusFor`'s `kind`/`names`/`ident` | `src/redteam/store.js` |
| `pinnedUnder` (machine results keeping a pin) | `src/redteam/pin.js` |
| Each case's `scope`; the session cases' `scope: 'repo'`; the session result's `part: 'repo'` | `src/redteam/cases.js`, `cases-session.js`, `sessions.js` |
| `--machine`, `--repo`, `choosePart`, the "runs what's stale" logic | `src/cli/commands/redteam.js` |
| `[redteam] machine_slice` | `src/config/config-schema.js`, `docs/config.md` |
| "The two parts" section and the key's split | `docs/red-team.md` (47's hunks reverted) |
| `test/redteam/split.test.js` (T5–T7 of 47) | deleted; its one-result cases are in `test/redteam/unsplit.test.js` |
| `test/probes/redteam-split-probe.js` (P4) | deleted; P4's numbers stay in 47's test results |

`test/redteam/redteam.test.js`'s 18g test reads `parts` again (47 had moved it to `machine_parts`).
`test/probes/doctor-probes.js` (47's P2) no longer imports `MACHINE`/`resultDir`: its stand-in cases
lose `scope`, and "the result files as they were" counts the store's results only.

## Kept from 47 and 47b

Doctor's checks, `--night`, `--smoke`, the check before a run (`src/doctor/preflight.js`, wired in
`src/run/drive.js`), the stale red team naming what changed (doctor's Red team item, `changed: …`),
47b's `RESULT_MAX_BYTES` and `problemsDetail`. `src/agent/branch.js` and `src/setup/checklist.js`
only mention the machine *signing* key, not the split: untouched. 47's journal events never had a
red-team `part` field, so there was nothing to take out of the logs.

## Added in 47c

- **47's results** (`src/redteam/store.js`): `fromSplit(r)` (a result with `machine_parts`),
  `wholeParts(r)` (its parts put back together, without `machine_key`), `SPLIT_CHANGE`. `statusFor`
  matches blockers on the whole parts and, when the newest result to compare with is 47's, puts
  `SPLIT_CHANGE` first in `changed`, then the parts that really changed. Such a result is never the
  current one: its file key is 47's repo key, never today's.
- **`mirai redteam show`** (`report.js`) prints a 47 result with its whole parts and the line "from
  unit 47's split (full|repo): it holds only this repo's cases, so it no longer counts".
- **Doctor's one note** (`src/doctor/checks.js`): `oldMachineResults(store)` only lists file names in
  `<MIRAI home>/redteam/machine/`; when there is one, the Red team item's detail ends with "; note: an
  old machine result from unit 47 is no longer used (MIRAI leaves it in its home, redteam/machine/;
  you may delete it)". Once, whatever the count; the item's state is never changed by it.
- **Retired flags** (`src/cli/router.js`): a command may list `retired` flags with a hint. `mirai
  redteam run --machine | --repo` is "unknown option", hint `mirai redteam run`; any other unknown
  flag keeps `see: mirai <command> --help`.
- **Docs:** `docs/red-team.md` "One run, one result per repo (unit 47c)"; `docs/doctor.md`'s Red team
  row; roadmap row 72's note (each service repo gets its own full run); a line under 18a's spec's
  47 update. D-30's 47c update already says what the spec needs: unchanged.

## Tests

- `test/redteam/unsplit.test.js`: T1 + T4 (one run, one result in the store, nothing under
  `redteam/machine/`, no split fields in the result, the run's return or the status; stale names the
  part; red and stale refuse a launch; the kept binary moves on a green full run and not on a red
  one), T3 (47's `repo` and `full` results: read, stale with `SPLIT_CHANGE`, shown whole, their
  blocker seen; a full run makes it green; doctor's note once, state unchanged, the files untouched),
  T2 (`--machine` / `--repo` refused with the hint; another unknown flag keeps the usual hint).
- `test/config/config.test.js`: T2, `[redteam] machine_slice` refused like any unknown table.
- T5: `split.test.js` removed; no other test referred to the split. T6: `test/docs/coverage.test.js`.

## Decided differently from the spec, and why

1. **A `part: 'full'` result from 47 reads, but doesn't count as green (Scope 4, T3).** The spec says it
   "still reads, as a plain result". It can't safely: 47's full run wrote its repo result with **only
   the repo's cases** (`cases: rCases`, `state` the repo side's alone); the machine cases' outcomes went
   only into the machine result under MIRAI's home, which Scope 4 says is left unread. Read as a plain
   result, a 47 full run whose machine cases failed (an escape case, a token read) would show green
   and let agents launch. So it reads (status, show, its blockers), but like a `repo` result it is
   stale until one full run, with "the last result is from unit 47's split and holds only this
   repo's cases" as the reason. The cost: one full run per repo that has only 47 results (about 50
   minutes each). If you'd rather take that risk, it's a small change in `statusFor` (take a `part: 'full'` result whose whole parts match today's key as current).
2. **`[redteam] machine_slice` in the project file says "redteam is a personal setting".** That's how
   the config loader refuses any table it doesn't know in the project file (the layer check answers
   first); in your global file it's an unknown key. "Refused like any other", as the spec says, but
   the wording isn't "unknown key". Not changed: it's the loader's general message, outside 47c.
3. **The flags' hint needed a small router change** (`retired` on a command), since an unknown flag is
   refused by the parser before the command runs.

## For Jet

- **One full red-team run per repo that has only 47 results** (Decided differently, 1): the build
  runner's store, the sample app and its gitlab.com copy. The red team running on your Mac now, if it
  runs 47's code, writes a 47 result: it will read as stale under 47c. P1 (the full run through the
  build runner) and P2 (the sample app) do these runs anyway.
- **The machine results under MIRAI's home** stay; doctor's note says you may delete
  `redteam/machine/` in MIRAI's home once 47c is merged. The probe homes (`~/.mirai-probes-*`) that
  hold 47 results can go, as usual.
- P1 and P2 are not run (no red-team runs or probes in this build).
