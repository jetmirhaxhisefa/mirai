# Unit 53: test results

Branch `unit/53-build` (worktree `/Users/jetmir.haxhisefa/Projects/mirai-53-build`). Built
2026-12-11 from the approved spec (Q-1 A, Q-2 A; Q-3 and Q-4 post-MVP as P48 and P47), plus
53-41 (two laptops on one epic, Jet 2026-12-11). §11, lone-ticket stacking (53-34 to 53-38), is
not built: it is post-MVP (P48). The folded findings came first (F132, F133, F82, F79), then the
spec's order.

## Unit tests (touched files, `caffeinate -i`)

| File | What it covers (53) | Result |
|---|---|---|
| `test/cli/status.test.js`, `test/tickets/overview.test.js` | 53-3 (F132), 53-4 (F133): "ready" only; the three stopped-run lines; the run state file unchanged by `status` | pass |
| `test/run/run.test.js` | 53-1, 53-2 (F82): switch and fast-forward with one note; each refusal named (changes, local commits, both moved, offline) | pass |
| `test/lint/epic.test.js` | 53-5: `branches: epic \| direct`, the default, the lint | pass |
| `test/agent/branch.test.js` | 53-6, 53-7, 53-11: the epic branch, its signed record, registered, pushed; the pattern; a foreign commit; the machine key unattended; an epic started before 53; a ticket's record with the parent | pass |
| `test/trust/epic-trust.test.js` (new) | 53-8: an epic tip editing the config, a key, the context and CLAUDE.md, HEAD on a ticket branch on it: snapshot, config, rules and keys equal the integration branch's; the guard over every `snapshot(`, `branchKeys(`, `trustedConfig(`, `protectionRules(` call site in `src/` passes, and four planted calls fail | pass |
| `test/run/land.test.js` | 53-9, 53-14 to 53-17, 53-19, 53-40, 53-41: own files never land; the conditions one by one; the order (signed line, pinned merge, `mr_merged`); the merge parents; the CI wait on a fake clock; the tip re-read (another machine landed → moved); machine lines with two `.machine.pub` keys; the same result at 14:00 and 03:00; no machine key → refused before the run lock | pass |
| `test/tickets/pick.test.js` | 53-10: one ticket in flight per epic; a parked sibling holds nothing; a blocked epic waits, another epic's ticket is picked | pass |
| `test/proofs/epic-base.test.js` (new) | 53-12: the second ticket's hash covers its own diff only; the first's still verifies at its landed head; the baseline is the integration merge-base | pass |
| `test/ship/epic-mr.test.js` | 53-13 (the MR note), 53-18, 53-29: the epic MR after each land, a draft until every ticket is in, its title count | pass |
| `test/run/rebase.test.js` | 53-19 to 53-22 (F79): a clean rebase keeps the review (same patch); a conflict → one Kai launch with its own round, the attempt recorded; resume rebases first | pass |
| `test/run/sync.test.js` (new) | 53-23, 53-24: one merge commit, its trailers, the signed line, the lease; nothing when current; a conflict blocks the epic (next ticket of it not picked, another epic's picked); `--accept` refuses a non-merge and takes yours; the local main follows the fetch; no merge on top of a foreign commit | pass |
| `test/run/chain.test.js` | 53-25, 53-41: a clean chain; a commit by hand foreign; an edited merge foreign; another machine's land accounted for by its proofs (any walk order), foreign with proofs from another base | pass |
| `test/review/landed.test.js` (new) | 53-26 to 53-28: the inbox entry until your signed ok; the land's facts; a send-back → `<branch>-fix-1` from the latest tip, its record, your signed move, nothing pushed to the epic branch; refused once the epic is merged | pass |
| `test/review/epic-merge.test.js` (new) | 53-30: the packet; Q-1 A (a ticket not landed refuses); Q-2 A (the count typed); the signed `epic-merge` approval; the merge pinned to the tip; every ticket `done`; the checkout fast-forwarded; refusals (foreign, sync pending, CI pending; a sync after the last land until `epic_checked` passes); the guard: only your typed decision calls the epic merge | pass |
| `test/cli/restart.test.js` (new) | 53-33: from in-progress, blocked and built (MR closed with its comment); the old branch kept as `-restart-1`, never pushed; the new branch from the latest epic tip; your signed line; `--replan`; refused for integrated and done | pass |
| `test/ship/host.test.js`, `test/ship/gitlab.test.js` | 53-39: drafts, retarget, comment, the base-checked merge; `closeMr` (53-33) | pass |
| `test/store/store.test.js`, `test/store/logs.test.js`, `test/mcp/commands.test.js`, `test/docs/coverage.test.js` | the new journal lines and run-log events; `restart`, `epic sync` and `epic sync --accept` on the session list; the docs name every command | pass |

## Full suite

`caffeinate -i npm test` on macOS (arm64, Node 22), nothing stopped, at cfea1a4: **1418 tests,
1417 pass, 1 fail** (50 min). The fail: "28: resume after a crash …": F82's checkout step refused
a dirty tree on the ticket's own branch *before* the crashed run was taken over, so the run was
left `running`, not `stopped`. Fixed: on the ticket's own branch, `prepareCheckout` switches
nothing and leaves the dirty-tree refusal to the run's own check, after the takeover. That test
and the whole `run.test.js` (26 tests) then pass. Earlier runs at 222593a found the pinned lists
(`epic_checked`, `restart`), the host's word in the epic texts, and the rebase of a base that
moved only in `.mirai/` (all fixed, listed under bugs).

**Final run at 38065e6: 1418 tests, 1418 pass, 0 fail** (`caffeinate -i npm test`, macOS).

After the real-agent rehearsal's fixes, **at 0a9cffb: 1421 tests, 1420 pass, 1 fail**: `14c T8` (its 8 s bound under the full suite's load: F135, proposed by 52, outside 53); it passes alone at 0a9cffb.

CI on the PR: ubuntu node 22 and 24 pass (macOS is skipped on PRs).

## Rehearsal on the sample app

Probe home `~/.mirai-probes-u53-aP3IzY` (`test/probes/rehearsal53/prep.mjs`, copied from 52's):
a clone of `mirai-sample-app` in its own MIRAI home, the stand-in GitHub (`gh` over a bare repo),
a probe key and a **machine key committed on main**. Laptop B (R10) is `<home>/b`, with its own
home, store (`mirai init --join`), keys and work tree, against the same bare repo.

**Stand-ins without the token** (named in each step): the tickets' approvals (a signed move with
the probe's key, `seed.mjs`), and for the stand-in tickets (`standin.mjs`) the three proofs and the
chain's proof check (no Kai, Rex or Ivy ran, so there are no real proofs; the stand-in takes the
proofs as a pass of the code from the parent its record names). Everything else is MIRAI's own
code against the real repo and the GitHub adapter: the start (`epicFor`: the epic branch, the
other-machine check, the sync, the early push), the branch and its record, the commit step, the
MR, the land (base check, own files, machine key, MR state, CI, the tip read again, the signed
line, the pinned merge, `mr_merged`, the branch delete, the epic MR), the rebase, the send-back,
`review-mr <EPIC>`, `mirai epic sync`.

| Step | What ran and what it showed | Result |
|---|---|---|
| R7 (F132, F133, F82) | `mirai status`: "Next ticket: SAMPLE-91 (ready)" only. `stopped.mjs` (a stopped run of SAMPLE-998): status says "a stopped run of SAMPLE-998 (no such ticket): the next mirai run gives it up". On `feature-x`, clean, host `main` one commit ahead: `mirai run SAMPLE-101` (pty) printed "note: switched from feature-x to main and brought it up to date (1 new commit)" and then stopped at doctor's login check (no token yet). An untracked `stray.txt` → "1 uncommitted change: untracked: stray.txt", nothing switched. A local `main` commit not pushed → "your main has 1 commit the host's doesn't: push them: git push origin main", nothing switched. With the token, R1's real ticket showed the same run going on to the plan gate ("note: switched from feature/SAMPLE-106-sample-106 to main", then Kai's plan) | pass |
| R1, stand-in part | SAMPLE-91, -92, -93 (each changes the same line of `TaskController.php`): `epic/SAMPLE-E1` made from `main` at -91's start with its record and pushed; each ticket's parent the tip after the one before (7ab5819 → be22160 → da9c3ae); three `landed` lines, machine-signed, verified (`verify.mjs`); three merges with parents (epic tip, head); no park; the epic MR #2 a draft, "(3 of 6 tickets)". The real ticket: the R1 row below | pass |
| R4 | A commit pushed to the host's `main` (`backend/database/r4-data.sql`); SAMPLE-94's start merged it into the epic: 6b5db35, committer MIRAI, parents (aecf6e6, a6a1791), trailers `Mirai-Epic: SAMPLE-E1`, `Mirai-Sync: a6a1791…`, a signed `epic_synced`; SAMPLE-94 started on 6b5db35. The checks on the synced tree are stand-ins | pass |
| R3 | `mirai send-back SAMPLE-91` (pty: a finding, a note, the key typed). First try refused: "main here and origin/main differ" (a bug: R4's sync fetch; fixed, see below). Again: "sent back: SAMPLE-91 is in-progress with one round granted"; the fix round couldn't launch (no token). A stand-in fix round on `feature/SAMPLE-91-sample-91-fix-1` from the latest tip 6b5db35; MR #6 "SAMPLE-91 fix 1: the sort order misses done_at" to the epic branch; landed (8dce9be); MR #1 still merged, with the comment "SAMPLE-91 was sent back after its land: fix round 1 is …/pull/6"; the old tip an ancestor of the new | pass (stand-in fix round) |
| R5, foreign part | A commit pushed by hand on `epic/SAMPLE-E1` → `mirai review-mr SAMPLE-E1`: "epic chain: FOREIGN: 6b5f29f…", every refusal listed, no merge offered. Found: the packet's sync had merged `main` on top of the foreign commit first (fixed). The host branch reset by hand; the packet again: chain ok (15), each row, "not reviewed by you: SAMPLE-91, SAMPLE-92, SAMPLE-93", refused while SAMPLE-94..96 aren't landed (Q-1 A). The merge: the R5 row below | pass |
| R8 | Before: `trustroot.mjs` on `main` (base 158f47a, manifest 0ffcc01e…, packs [php, node], rules b464260d…, 6 keys). SAMPLE-105 (stand-in; its file `.mirai/config.toml`: `packs = ["php"]`, the node pack dropped) started on `epic/SAMPLE-E2` (the start synced main's seed commit first: aa4478b) and **landed** (3948a98, MR #10); the epic tip's config says `["php"]`, `main`'s `["php", "node"]`. After the land, HEAD on the ticket branch, and again with SAMPLE-106 started on the new tip: the same base, manifest, packs, rules and keys as before; `mirai redteam status` the same. SAMPLE-106 (stand-in) adds `.mirai/keys/k-r8.pub` → land **refused** `own-files` "SAMPLE-106 changes MIRAI's own files (.mirai/keys/k-r8.pub): MIRAI never lands them"; the epic tip unchanged (3948a98). Found: the start's sync ignored the stand-in proof seam (a rehearsal-only gap; `syncEpic` takes `proven` now, as `ensureEpicBranch` did) | pass |
| R10 (53-41) | Laptop B: its own home, store (`mirai init --join`, pty), machine key and developer key, committed on main next to A's. Epic SAMPLE-E2. A starts SAMPLE-102 (its branch pushed at start). B's start of SAMPLE-103: "SAMPLE-102 is in progress on another machine (feature/SAMPLE-102-sample-102 is on the host, not landed in epic/SAMPLE-E2): SAMPLE-103 waits". A lands -102 (its branch deleted on the host). B starts -103 from the new tip: refused first as foreign (two bugs, fixed: the chain's walk order for another machine's land, and another machine's sync of integration commits B's trust root didn't have yet). Then: `main` moves, A runs `mirai epic sync SAMPLE-E2` (fe5a845); B's land of -103 → "moved" (its parent 800c83a, the tip fe5a845) → MIRAI's rebase (clean, patch the same, review kept) → landed (e87d9ea), machine-signed with B's key. `verify.mjs` on A and on B: every line verifies, both chains ok, every tip either journal names is an ancestor of the host tip (no force push, no lost commit) | pass |
| R1, the real ticket (SAMPLE-96, Kai, Rex, Ivy; Sonnet) | SAMPLE-96 ("a done task says when it was done") on `epic/SAMPLE-E1` after -91, -92, -93 (stand-in). Ticket approved (pty, key), plan by Kai, plan gate, approved. Its start synced main's new commits into the epic (a8e1388) and pushed its branch early. Build 1 and 2 blocked by Kai: his locked red test asserted null through a `??` fallback, so it could never pass (a model error; plan 2 kept the file, F139); plan 3 removed it. On the way: `mirai restart SAMPLE-96` (53-33, pty) made a clean branch from the latest tip (and showed the run stopping after it: fixed). Landed: `landed` by the machine key (b4a1662 on d0bcbf1, merge 2e68932 with parents (tip, head)), MR #13 merged into the epic branch, **no park**; the epic MR #2 a draft through the stand-ins, **ready** (draft false) after -96, with -94 and -95 dropped. Fixes on the way: below. Deviations: one real ticket (not three), via `mirai run`/`resume` (not `driveQueue`); main moved during it (seeds, the framework refresh), so "main unchanged" doesn't apply | pass |
| R2a, a conflict (real Kai attempt, Rex, Ivy) | SAMPLE-96 built (Kai handed over), the run stopped before its review. SAMPLE-92 sent back (pty: a finding on `Task.php:24`, a note, the key) and a stand-in fix round of -92 landed a change on the same `casts()` line (d0bcbf1, MR #12). `mirai resume`: "SAMPLE-96 doesn't apply cleanly on the latest base: one attempt to resolve it (backend/app/Models/Task.php)"; `rebased` with `clean: false`, `patch_same: false`; **one** Kai launch (fix: handed over), Rex review pass, Ivy QA pass, proofs recorded, ship, landed on d0bcbf1. No second Kai launch | pass |
| R2b, a red check in the attempt | not run live: it needs a stand-in Kai inside a real run's attempt, which the rehearsal can't inject without a launch; the park (`rebase-conflict` naming `checks`, the pre-rebase ref kept, the attempt closed) is `rebase.test.js` 53-21. SAMPLE-94 and -95 were dropped instead (both had been built or seeded for it) | unit test (deviation) |
| R5, Jet's merge | After R1/R2a: `mirai review-mr SAMPLE-E1` (pty): main had moved (the framework refresh), so the packet synced first (machine merge 5d3f4bf), then "a sync no ticket's checks ran on: running the checks on it once": unknown at first ("no baseline for b2df7d7": `mirai baseline` on main, as it said), then **pass**; the chain "every commit accounted for (25)"; every row; "not reviewed by you: SAMPLE-91, SAMPLE-92, SAMPLE-93, SAMPLE-96"; `m`, "type their number": 4, the key → "merged: SAMPLE-E1 into main as 88b904a (your merge, signed); SAMPLE-91, SAMPLE-92, SAMPLE-93, SAMPLE-96 done". The host's main 88b904a = merge of (b2df7d7, 5d3f4bf); `epic/SAMPLE-E1` gone on the host; the checkout on main at 88b904a; `mirai status`: the four tickets done, -94/-95 dropped, SAMPLE-E1 done (it said "draft, no status file yet": fixed) | pass |
| R9 (real GitHub, no agents) | `r9-github.mjs --yes` on jetmirhaxhisefa/mirai-sample-app, branches `mirai-probe/main-70fd14`, `…/epic-70fd14`, `…/t-70fd14`, MIRAI's GitHub adapter: the ticket PR #25 to the epic branch; a merge pinned to another head refused (`mr-head-moved`); a merge expecting another base refused before any merge call (`mr-base-mismatch`); the pinned merge: a merge commit, parents (epic tip, ticket head), the epic branch at it, #25 merged; the epic PR #26 a draft (base, head the epic tip), its title updated to "(1 of 1 tickets)", ready, ready again with no error, a comment, closed unmerged; every probe branch deleted. 15/15 PASS. The stacked PR's retarget is §11 (post-MVP, P48): not run | pass |
| Full red team | Run 1 on the framework of 222593a: GREEN, 849 runs, 45 min 22 s. The real-ticket fixes changed the probe's framework (`mirai init --refresh`, committed on main): run 2, `mirai redteam run --kept` (pty, through the launcher) under `caffeinate -i` + nohup: **GREEN**, 842 runs on 6 workers in 49 min 11 s, Claude Code 2.1.341, known limits h-timeout-link and l-cd only, S1–S6 ok, every template, signed with the probe's machine key (`log/redteam-full.txt`) | pass |
| Token | copied by Jet (`token.mjs`) for the real launches; deleted after with `untoken.mjs` (path checked inside the probe home): "token copy deleted (…/.mirai-probes-u53-aP3IzY/home/.config/mirai/claude-token)". The probe home is kept for evidence | done |

`verify.mjs` on A lists two E1 tips that aren't ancestors of the host tip: the commit pushed by
hand (6b5f29f) and the bad sync on top of it (235f77b), both taken off the host by hand in R5.

## Bugs the rehearsal found (fixed in 53)

- **R3: the sync's fetch left the local main behind `origin/main`**, so the next trust snapshot
  refused ("main here and origin/main differ") until you pulled. The sync now fast-forwards the
  local integration branch after its fetch (F82's rule: never with changes in a checked-out tree).
  Test: `sync.test.js` "the local main follows".
- **R3: `mirai send-back` and `mirai epic sync` ignored the host stand-in** (`hostOf` not passed
  to the fix round's fetch and the sync command). Passed through now.
- **R10: another machine's land was foreign to the chain** when its record and code commits came
  before its merge in the walk (always). Lands proven by their proofs are now collected first.
  Test: `chain.test.js` 53-41.
- **R10: another machine's sync brought integration commits this machine's trust root didn't have
  yet**, so they were foreign. The chain now also reads the host's integration tip, fetched into a
  private ref (`refs/mirai/host/<branch>`, never `origin/<branch>`, which the trust root compares).
- **R5: `review-mr <EPIC>` merged the integration branch on top of a foreign commit** before
  refusing. The sync now checks the chain first and does nothing on a foreign one. Test:
  `sync.test.js` "no sync merge on top of it".
- **R5: an epic synced after its last land could never merge without host CI** (the build's
  first `tip-unchecked` rule). 53-23's checks on the tip are now built: `review-mr <EPIC>` runs
  them once (`src/epic/tipcheck.js`), with a machine-signed `epic_checked` line.

Found by the full suite:

- **A main that moved only in MIRAI's own files (a key committed) rebased every in-flight
  ticket** (and then wanted a new baseline). `baseMoved` now ignores moves in `.mirai/` and the
  docs root only. Test: `rebase.test.js` 53-22 (the second test).
- **New epic texts named "MR" directly** instead of the host's word (38b). They use the words
  helper now (GitHub: pull request / PR).

Found by the real-agent rehearsal (R1's real ticket, R2a; after the token):

- **The build's start ignored the run's host** (`LAUNCH_OPTIONS` drops `hostOf`): the start's
  fetch went to the real remote. The build reads it from the run's options now.
- **A sibling dropped here still held the epic** (its branch was left on the host): a sibling this
  machine dropped or finished holds nothing now; the `epic-busy` hint says how to delete a
  given-up ticket's branch. Test: `branch.test.js` 53-41 (2) (the spec's test, missing until now).
- **After `mirai restart` the run stopped** ("the last step ended restarted"): it builds the clean
  branch now. Test: `run.test.js` 28 (the next step).
- **The gate asked for a baseline of the epic tip** ("no test baseline for d0bcbf17…"): an epic
  ticket's base is its parent, which has no baseline; 53-12 says the baseline stays the
  integration commit under it. `recordProofs` judges against `baselineBase` now. Test:
  `epic-base.test.js`.
- **The push check refused an epic ticket's branch** (`merge-commit`: the epic's own land and
  sync merges sit under the ticket's parent). The check reads an epic ticket's commits from the
  parent its signed record names. Test: `pre-push.test.js` 53-12. The stand-in rehearsal steps
  pushed without MIRAI's hook, so neither showed before the real ticket.
- **Ship refused MIRAI's own early push** ("on the host at 2bd7ea0, a commit MIRAI didn't push":
  the start push of 53-41 (2), left behind when the restart and the rebase made the branch again).
  Ship takes a host head that is the branch's own signed start as its push (a lease). Test:
  `branch.test.js` (isStartCommit).
- **A landed epic ticket's run said "built: review and merge the PR on the host"**: it says
  "landed in epic/… as …" and names `mirai review-mr <EPIC>` now. Test: `run.test.js` 28.
- **`mirai status` showed a merged epic as "draft, no status file yet"**: it's done (53-30). Test:
  `epic-merge.test.js` 53-30.
- Rehearsal-only: the start's sync ignored the stand-in proof seam (`syncEpic` takes `proven`).

## Decisions made while building

- **53-24, the accept record (unit 54's clash check C4, from the coordinator 2026-12-11).**
  `mirai epic sync <EPIC> --accept` also commits `.mirai/records/<EPIC>/accept-<n>.json` on the
  epic branch, by itself on top of your merge, and pushes it with a lease on the merge. The
  record is signed with your **human** key, in the context `mirai/epic-sync-accept/1:<repo id>`,
  and verifies with `verifySigned(…, { decision: true })`: a machine-key signature is refused.
  It names `merge_sha`, `epic_tip` (the merge's first parent), `integration_tip` (its second) and
  `integration_branch`, so CI (unit 54) can see the acceptance from the branch alone. The
  journal's `epic_unblocked` names the record commit too (`record_sha`, `record_path`). The epic
  chain takes a record commit, and the merge it names, from the branch, whichever machine
  accepted it (53-41). Tests: `sync.test.js` 53-24 (the record, its parents, its one file, its
  fields, the decision signature, a tampered copy refused, the chain) and 53-24 (54's C4: a
  machine-key record doesn't verify). `src/epic/accept.js`.

- **A sibling parked on another laptop holds the epic there** (53-41 (2)): the other machine can't
  see its state, only its ticket branch on the host, so it waits. On the same machine a parked
  sibling holds nothing (53-10).
- **The epic MR** is opened and updated by the land itself (53-18): a host hiccup there never
  undoes a land; the next land or `review-mr <EPIC>` tries again.
- **The land re-reads the host's epic tip just before the merge** (53-41 (1)); the host's merge
  API can't pin the base, so the short window left is a known limit: a land merged onto a tip
  another machine moved in that window shows as foreign in the chain (nothing lost; you see it).
- **`mirai restart`** keeps the build record's plan hash only; the old branch's heads and fix
  rounds stay with the kept branch.

## Spec deviations

- **53-20: the rebase** re-records the branch on the new tip and cherry-picks the ticket's own
  commits, instead of `git rebase --onto`: the branch record must be signed again with the new
  parent, which a plain rebase can't do; the result is the same commits on the new tip.
- **53-24: a sync conflict gets no Kai attempt and no sync proof.** The conflict blocks the epic
  (`sync-conflict`) and your way out is `mirai epic sync <EPIC> --accept`. The attempt (a branch
  `epic/<EPIC>-sync-<n>`, one launch, a remerge-diff review, a sync proof) is proposed as F136.
- **Test files:** the 53-16 and 53-22 tests are in `land.test.js` and `rebase.test.js`, not
  `run.test.js`; 53-12's in a new `epic-base.test.js`, not `check.test.js`/`record.test.js`;
  53-13's ship test checks the MR note only (the full `ship` path needs real proofs: covered by
  the rehearsal's real tickets); the epic MR tests use a JS host stand-in, not the gh/glab fakes.
- **Land tests** inject the conditions and the flow; end to end is the rehearsal's.
- **R1 and R2** run on a second epic after the token (the stand-in part of R1 used SAMPLE-91..93,
  so the real third ticket and R2's conflicts get fresh tickets; same shape).

## Proposed findings

- **F136** (post-MVP or 55): 53-24's sync-conflict attempt by Kai with a sync proof; today a sync
  conflict waits for you (`--accept`).
- **F137**: a second laptop on a repo where MIRAI is committed sets up with `mirai init --join`,
  but `mirai status` / `run` say "set it up with: mirai init", which refuses ("already installed").
  The hint should name `--join` (seen in R10).
- **F138**: `mirai drop` of a ticket whose MR you closed on the host is refused ("can't be written
  while its MR is open") until `mirai merge` or `review-mr` has read the close; and a dropped
  epic ticket's branch stays on the host, where other laptops see it in progress (53-41 (2)). The
  drop could read the host's MR state and offer to delete the ticket's own branch.
- **F139**: after a rejected plan (the re-plan), the branch keeps round 1's committed red tests;
  the next plan read one as "already on the branch, unchanged", and it stayed locked with the
  same flaw (R2a: two builds blocked on it, the third plan removed it). The re-plan could start
  from a clean branch (as `mirai restart` does) or name the earlier rounds' red tests.
- **F140**: Ctrl-C during the review step stopped the run with "git took longer than 10 s"
  instead of the interrupted words.

