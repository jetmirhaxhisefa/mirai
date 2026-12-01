# Unit 50b build notes

## What was built, and where

1. **The `mirai.store` label** (`src/tests/run.js`, `storeLabel`, exported). A run's services get
   `mirai.store` beside `mirai.test-run` and `mirai.repo`: the first 16 hex characters of the
   SHA-256 of the store's folder (`store.dir`). Every run goes through `runLocked`'s `tighten`
   call, so the executor's levels and checks, `qa-explore`, the QA commands, `verify-app`'s
   override and the red team's runs all get it.
2. **The sweep** (`sweepStale`, same file). It still asks Docker for this repo's containers
   (`--filter label=mirai.repo=<id>`), now printing each one's project and `mirai.store`. It removes
   a project only when the store label is this store's, or empty (a container from before 50b;
   `<no value>` is read as empty too, in case a Docker version prints that). Another store's
   containers of the same repo are never named in any call.
3. **Red-team worker stores** need no change: they're `{ dir, repoId, checkout }`, and the label
   comes from their own `dir`. The red team's own leftover check (`leftoverFilter`, by `mirai.repo`
   and the worker's own repo id) is unchanged.
4. **`mirai setup status`** (`src/cli/commands/setup.js`, `statusLines`): the stage column is as
   wide as the longest stage name (`verify-app`, 10), not 8.
5. **Docs:** `docs/agent-safety.md`, "If either is killed outright", now says what the sweep removes
   and what it leaves (no other page names `mirai.repo` or the sweep).

## Tests

- **50b T1** (`test/tests/test-run.test.js`): the real executor with the fake docker. The fake
  answers the sweep's `ps` with three leftovers of this repo: this store's, another store's, and an
  unlabelled one. This store's and the unlabelled one are cleaned up; the other store's is never
  named in any call. The frozen compose file's services carry `mirai.store` (this store's),
  `mirai.repo` and `mirai.test-run`. The label is stable for a folder and differs between folders.
- **50b T2** (`test/setup/verify-app.test.js`): `mirai setup status` on a fresh install; every stage
  row has its state at column 11 (one space after the longest name), `verify-app` included.
- Run: `test/tests/test-run.test.js`, `test/setup/verify-app.test.js`, `test/cli/cli.test.js`,
  `test/docs/coverage.test.js`: 58/58 pass. The full suite (T3) is the build runner's.

## Decided differently from the spec

None. One thing the spec left open: the hash is of the store folder's path as MIRAI holds it
(`store.dir`), not a realpath. A store moved or reached by another path gets a new label, and its
old containers are then another store's (left, not swept). Stores don't move in normal use; a
leftover like that is removed by `docker rm` by hand or by the old path's next run.

## Before running the probe (P1)

- Docker Desktop running; the sample app's images built (as for unit 50's probes).
- `caffeinate -i node test/probes/isolation50b-probes.js --probe p1 --yes` (add `--keep` to keep the
  two homes under `~/.mirai-probes-u50b-*`; they're deleted otherwise).
- No model, no token: two clones of `~/Projects/mirai-sample-app` (origin removed, so one repo id),
  each in its own MIRAI home with its own key; the `unit` level runs in both at the same moment.
  Checks: same repo id, different store labels, both runs pass, no "No such container", every
  service labelled with its own store, nothing of either store left on Docker, homes deleted.
- "Before 50b, the same probe fails (shown once)": copy the probe file into a checkout of
  `unit/50-build` (same path) and run it there. Without `storeLabel` it skips the label checks and
  runs the two `unit` runs alone; expect at least one side to fail with "No such container".
- P2 (the full red team) is the lead's, as usual.
