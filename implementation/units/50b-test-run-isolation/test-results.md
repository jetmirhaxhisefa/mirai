# Unit 50b: test results (2026-11-30)

Branch `unit/50b-build` (stacked on `unit/50-build`). Runner on `bf2cbc0`: tests 1158/1158
(u50b-tests-1, 31 min); red team GREEN (u50b-redteam-1, 811 runs, 47 min, signed
`k-6ffd6a59990e793c`; only the accepted h-timeout-link and l-cd fail). What was built and where:
[build-notes.md](build-notes.md).

## Tests

| Test | Result |
|---|---|
| T1 every run's services carry `mirai.store` beside `mirai.repo` and `mirai.test-run`; the sweep removes this store's leftovers and pre-50b unlabelled ones, never another store's of the same repo (the real executor, the fake Docker) | pass (`test/tests/test-run.test.js`) |
| T2 `mirai setup status`: every stage's state in one column, `verify-app` included | pass (`test/setup/verify-app.test.js`) |
| T3 the full suite | 1158/1158 (u50b-tests-1) |

## Probes (real)

| Probe | Result | What it showed |
|---|---|---|
| P1 two clones of the sample app, two MIRAI homes, the same repo id, the `unit` level at the same moment | PASS (12/12, run 2) | Different `mirai.store` labels; both runs' tests ran to the end (the sample app's seeded known failure, `KnownFailureSeedTest`, as always); no "No such container"; each run's services carry their own store's label; nothing of either left on Docker. Run 1 counted the seeded known failure as a failed run (a probe check, fixed). The bug itself showed in unit 50's probes (P1 run 1 and a reproduction at once), so it isn't shown again here. |
| P2 the full red team | GREEN (u50b-redteam-1) | The container cases go through the same executor. |
