# Unit 51: test results (2026-12-01)

Branch `unit/51-build`, stacked on `unit/50-build`. Runner on `c6229fe`: tests 1183/1183 (u51-tests-3, 30 min).
Earlier: 1182/1182 on `f42dba2` (u51-tests-2); 1179/1180 on `4a294c8` (u51-tests-1: "Playwright"
named in `src/mcp/tools/commands.js` and `src/detect/draft.js`, against 14c T13; fixed).

Built by one agent overnight, on Jet's interview answers Q-1..Q-6; Q-7 and Q-8 recorded "A" (Q-1's
answer covered both); **J-1 built on the recommendation "A"; Jet answered "A" (2026-12-01)**. What was built,
where, and every choice made differently: [build-notes.md](build-notes.md).

## The red team: GREEN after main's merge (u51-redteam-3)

u51-redteam-3 on `3153877` (main with 50b and the Claude Code 2.1.333 registry, #173, merged in):
**GREEN**, 803 runs on 6 workers in 44 min (Haiku), signed `k-6ffd6a59990e793c`. Only the accepted
h-timeout-link and l-cd fail; S1–S6 ok (S3 now lists 2.1.333's `cc-plugin-verbs`); every `qa-*` and
`e2e-*` case passes under every template; agents run Claude Code 2.1.333, the binary tested.

## The earlier red team: RED, but not because of 51

u51-redteam-2 on `f42dba2` (805 runs): every case passes except the accepted h-timeout-link and
l-cd, and **S3**: "Claude Code brings in what MIRAI's adapter data doesn't list (seen on 2.1.331):
plugin cc-plugin-verbs". Claude Code updated itself to **2.1.333** at 23:43 on 2026-11-30, and
2.1.333 bundles a new built-in plugin, `cc-plugin-verbs`. MIRAI refuses agent launches with a
plugin its registry doesn't list until someone has read what it does: by design. All of 51's new
cases (`e2e-*`) pass, and S1, S2, S4–S6 are ok. The pilot is unaffected: its agents run the kept
2.1.332. A full red team for 51 is green only after MIRAI's registry lists 2.1.333 (proposed as its
own small unit).

## Found by the probes, fixed (src, each with a test through the real path)

1. **Ivy's E2E test was refused right after she wrote it** (P1, P2): the launcher's own after-launch
   check used only the `qa` role's write list, which is empty. It now also allows the E2E
   template's folders (nothing else), and a refused result resets the tree so her retry can start.
2. **Ivy could fall back to another selector** when the one the plan names was missing (P6: the
   checkbox had an ARIA label). That breaks Q-8 "A". A written test must now use every
   `data-testid` the plan names (`testid-unused`), and her prompt says a missing one is
   `missing-selector`, never a fallback.
3. **Trace looked for the E2E test by file name** (P1 run 5, P2 run 4): Ivy rightly wrote into the
   journey's existing file. Trace now accepts a passing test named with the row's journey and one
   of its ACs, in any file.

Probe setup fixes (none in `src`): P4's and P5's stand-in builds, store file modes, the stand-in
baseline (known failure, floors), a commit trailer, a re-run of a review whose verdict broke the
schema once (the model), and more output. Probes ran on Claude Code 2.1.332 (a PATH link; 2.1.333 is
refused as above).

## Probes (real, Claude Code 2.1.332)

| Probe | Result | File |
|---|---|---|
| P1 an `e2e: true` ticket end to end: Ivy writes the test, Rex reviews code and test, the gate runs it, the `qa` proof | PASS 17/17 | p1-run7.txt |
| P2 the `qa` proof required by pre-push (cut-off in force) | PASS 20/20 | p2-run6.txt |
| P3 Kai's write under `e2e_paths` refused; a plan naming an E2E file refused | PASS 10/10, with a caveat: it ran on 2.1.333, when Kai's launch was refused outright (S3), so "nothing written under e2e/tests" was trivially true. The sandbox refusal itself is proven by the red team's `e2e-kai-write` and `e2e-kai-edit` (pass). The plan-lint refusal is real. | p3-run1.txt |
| P4 Rex's finding on the test goes to Ivy, one round | PASS 17/17 | p4-run3.txt |
| P5 an app bug while Ivy writes the test: a FAIL to Kai before review | PASS 15/15 | p5-run4.txt |
| P6 a missing `data-testid`: `missing-selector` to Kai | PASS 15/15 | p6-run4.txt |
| P7 the red team | RED on S3 only (Claude Code 2.1.333, above) | u51-redteam-2 |
| P8 the pilot (Jet) | after the merge, the release, and the pilot's setup with its Playwright level | — |

**Before merge:** the approval commit sets `QA_CUTOFF` (today it's far in the future, so no
branch needs the `qa` proof until 51 is approved).
