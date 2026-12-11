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

FULL_SUITE_RESULTS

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

REHEARSAL_TABLE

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

## Decisions made while building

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
