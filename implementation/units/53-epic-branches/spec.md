---
unit: "53"
name: epic-branches
status: "Spec for review; not built, not merged. Scope, the epic branch with MIRAI landing proven tickets, Jet's gate on the epic MR, stacking for lone tickets only, and F82 are Jet's decisions of 2026-12-11. Every other choice is mine and marked as such."
roadmap: row 53 (D2, R2-M6, R3-M10, AR3-5; unit 38's decision 2), with findings F79, F82, F132, F133 (triage of 2026-12-10, PR #221; F132 and F133 from 52's rehearsal)
depends_on: ["22", "25a", "27a", "27b", "29b", "29d", "33", "38", "46", "51i", "51k", "52"]
---

# Unit 53: epic branches, MIRAI lands proven tickets, stacking for lone tickets

## Why

Tonight's flow sends every ticket's MR to the integration branch, and only Jet merges. For a night
run of one feature that is the wrong shape. Ticket 2 starts from the integration branch without
ticket 1's code (its MR isn't merged yet), so tickets of one epic that touch the same files
conflict or wait, and by morning most of the night is stuck. Jet's answer (2026-12-11): each epic
gets its own branch; its tickets run one after another, each from the latest epic branch; MIRAI
merges a ticket into the epic branch itself once the checks, Rex and Ivy pass; Jet's gate moves to
one MR per epic, from the epic branch to the integration branch, which only he merges.

> **Any time, not only at night** (Jet, 2026-12-11). "Night" and "morning" in this spec are examples. An unattended run can finish an epic during the day too. Nothing in 53 depends on the clock: landing, the one conflict attempt, the epic sync and the epic MR work the same in any run, at any hour, and no setting limits them to a time window. Requirement 53-40 checks this.


Row 53's stacking (a ticket on another ticket's open branch) stays, scoped to tickets outside an
epic. The pilot added:

- **F82** (2026-12-06). `mirai run` prints `git switch mirai/pilot && git pull --ff-only` instead
  of doing it. Jet: "a user should not do these steps manually".
- **F79** (2026-12-05). Nothing brings the integration branch's new commits into a ticket branch,
  and nothing restarts a built ticket from a clean branch. `docs/qa.md` tells Jet to add test data
  on the integration branch and `unpark --retry`, which doesn't reach the ticket's branch.
- **F132, F133** (52's rehearsal). `mirai status` disagrees with what `mirai run` does: it says
  "its file isn't on the integration branch yet" for a ticket whose file is there, and says a
  stopped run of an unknown ticket "blocks every other run" while `run` gives that run up.

The bar: a 3-ticket epic whose tickets touch the same file builds in one night with no park;
nothing reaches the integration branch without Jet; an epic branch can't change MIRAI's rules;
Jet never types `git switch` or `git pull` before a run.

## What is built already (verified 2026-12-11 on `main`, fb21e27)

These are **not** rebuilt; 53 builds on them.

| Part | Done in | Where (verified) |
|---|---|---|
| A ticket's branch: named by `git.branch_pattern`, made from the trust root's commit, a signed branch record as its first commit, registered; an existing one reused only when every commit is MIRAI's | **22**, 21b | `src/agent/branch.js:46-110` (`prepareBranch`; made at :104 from `trust.baseSha`) |
| The trust root: read from the integration branch's commit (git objects), checked against its lock, sealed outside the project | **12** | `src/trust/snapshot.js:55-77` (`baseCommit` reads `refs/heads/<integration>` and refuses when it differs from `origin/<integration>`) |
| States `waiting` and `integrated`; facts `mergedInto: 'epic'` and `epicMerged`; the move `built → waiting` ("a stacked parent got change requests"); `waiting → blocked` ("rebase conflict"); park reason `rebase-conflict`; an `EPIC` machine (`open → integrating → … → done`) | **04** | `src/status/machines.js:50, 67-86, 117-130`; `src/status/derive.js:40-47, 81-86` |
| `mr_merged` carries `target` and `epic` | **04**, 29a | `src/store/journal.js:59-61`; `ticketFacts` prefers a `target: 'integration'` line (:1054) |
| Ship: push and one MR, always against the integration branch | **27a/27b** | `src/ship/ship.js:120-123, 166` (`openMr({ base: integration })`) |
| Merge: your typed key, signed `approval` kind `merge`, the host merge pinned to the head, then your checkout switched and fast-forwarded (F82's half after `merge`, 51i) | **29d**, 51i | `src/review/merge.js:67-98` |
| The machine key: signs MIRAI's records, never your decisions; its public key committed as `<id>.machine.pub` | **29b** | `src/sign/keys.js:127-157`; `src/store/journal.js:996` (a machine signature never counts as a human line) |
| Send back: a built ticket with an open MR → one fix round, the same drive | **46** | `src/sendback/send-back.js:37-60` |
| The pick order with `after` (a ticket is ready when every `after` ticket is `done`) | **42** | `src/tickets/pick.js:23-35` |
| The host's pinned merge in the stand-in hosts | 29d, 38 | `test/helpers/fake-hosts.js:24, 63-70, 117-123` |

## What the code does today (the parts 53 changes)

- **F82.** `checkStart` (`src/run/drive.js:219-236`) refuses a checkout on another branch and
  prints `git switch <integration> && git pull --ff-only`. `baseCommit` refuses when the local
  integration branch and `origin/<integration>` differ. Only `merge` fetches and fast-forwards.
- **F132, read from the code.** `nextTicket` (`src/tickets/overview.js:85-87`) adds "its file isn't
  on the integration branch yet" when `command === own`. `own` is the ticket's own next command,
  and for a ready ticket that is `mirai run <T>`, which equals `command`. So every ready ticket
  gets the words. The intended test was "own starts with `mirai docs `".
- **F133.** `mirai status` passes `openStoppedRun(store)` to `nextTicket`
  (`src/cli/commands/status.js:160`): any stopped run "blocks every other run". `mirai run` uses
  `blockingStoppedRun` (`src/run/drive.js:263-271`): a run of an unknown ticket is given up, and a
  run waiting at a gate blocks nothing.
- **Epics.** Nothing makes an epic branch. `release: together`'s `feature/<epic>` is row 67's, not
  built. Every ticket starts from the integration branch; its MR targets it.
- **The proof's base.** `checkProofs` and `recordProofs` hash the code from
  `merge-base(integration, head)` (`src/proofs/check.js:33`, `src/proofs/record.js:179`). On an
  epic branch that base would take in every earlier ticket's code.
- **Journal.** Only `by: 'human'` lines carry a signature (`src/store/journal.js:855`). There is no
  signed line for something MIRAI did on its own.
- **`review-mr`** shows a merged MR and stops (`src/cli/commands/review-mr.js:52-53`); send back
  needs an open MR (`src/sendback/send-back.js:47`).

## Reference repos (`~/Projects/mirai-sources`, read-only, 2026-12-11)

| Question | Verdict | Where |
|---|---|---|
| Does a review stay valid after a rebase? | **Supports**: a verdict covers a patch, not commits; compare the patch id at the verdict and at the new head; the change itself still gets fresh checks | `cursor-plugins/pstack/skills/poteto-mode/playbooks/shipping.md:7` |
| Landing a stack: bottom up, retarget the child, `--force-with-lease` pinned | **Supports** 53-30..53-32, including "on GitHub a PR whose base is still its parent's branch merges into that branch, not trunk" (our 53-32 refusal) | same file :4, :8; `autopilot-full.md:12` |
| One branch per unit merged back into a target branch, one at a time | **Supports** the epic flow: `branch_per = "story"`, `target_branch`, merge-back serialized; a failed merge-back keeps the branch and escalates | `bmad-loop/docs/FEATURES.md:309-328`; `docs/escalations-guide.md:340-352` |
| Auto-merge of agent work into the shared trunk | **Contradicts, deliberately**: pstack's owner merges into trunk; ours never does: only Jet merges into the integration branch | `pstack/.../autopilot-full.md:17` |
| Run owners stacked or not | pstack: "never stacked, so each PR lands on its own" | `autopilot-full.md:13`: one reason Q-3 recommends lone stacking post-MVP |

## Scope and decisions

Each requirement has a number (53-1 …) and a "Done when" with its test. Decisions are mine unless
marked "Jet".

### 1. MIRAI brings the integration branch up to date (F82), and status agrees with run (F132, F133)

| # | Requirement | Done when |
|---|---|---|
| 53-1 | **F82 (Jet).** Before a run (`run`, `resume`, the queue), when the checkout isn't where the ticket starts and the work tree is clean, MIRAI fetches the integration branch (and, for an epic ticket, its epic branch) from `origin` through the host's credential helper, as `merge` does, switches to it, and fast-forwards the local branch when it is strictly behind. It prints one note: "switched from feature-x to mirai/pilot and brought it up to date (3 new commits)". A ticket in flight goes to its own branch instead (switch only). Only those refs are fetched, never others. If the host can't be reached, MIRAI uses the local refs with a note, unless they disagree (then `baseCommit`'s refusal stands) | `test/run/run.test.js` with a bare-repo origin: on another branch, clean, origin one commit ahead → switched, fast-forwarded, the note; on the ticket's own branch → no fetch of other refs; no network → the note and the run goes on |
| 53-2 | **What's in the way, said exactly (Jet).** MIRAI never switches or moves anything when: the tree has changes ("3 uncommitted changes: modified: backend/…/HolidayController.php, untracked: x.txt (and 1 more): commit or stash them, then run it again", 52-39's words, up to 5 paths); the local integration branch has commits the host's doesn't ("your mirai/pilot has 2 commits the host's doesn't: push them: git push origin mirai/pilot"); both moved ("…have both moved on: bring them together first", with the two counts). `checkStart` no longer prints `git switch … && git pull` | Same file: one case per refusal, its words, nothing switched (HEAD and refs unchanged) |
| 53-3 | **F132.** `nextTicket` adds "its file isn't on the integration branch yet" only when the ticket's own next command is a `mirai docs` one | `test/tickets/overview.test.js`: a ready ticket with its file on the integration branch → `why` is "ready"; a lone ticket not landed → the words and `mirai docs publish` |
| 53-4 | **F133.** `mirai status` and `nextTicket` use the run's own rule through a read-only `stoppedRunView(store)` (no write): a stopped run of a ticket with no status → "a stopped run of PMT-99 (no such ticket): the next mirai run gives it up"; a run waiting at a gate → "PMT-31 waits for your plan approval; it blocks nothing"; otherwise "blocks every other run" as today | `test/cli/status.test.js`: the three lines; the run state file's bytes unchanged after `status` |

### 2. Which flow a ticket takes, and the epic branch (Jet's decision 2)

| # | Requirement | Done when |
|---|---|---|
| 53-5 | **The flow.** An epic's frontmatter gains `branches: epic` (the default when absent) or `direct` (Jet, unit 38: "on request, ticket branches go straight to the integration branch"). `direct` needs an item under "Decisions for you" with a reason (as `together` does). `release: together` with `branches: direct` is a lint error. A lone ticket (no `epic`, such as a bug) is always `direct` (unit 38). The flow is read from the epic file on the integration branch and fixed in the epic branch record (53-6); changing it after the epic's first ticket started is a lint error naming the branch | `test/lint/epic.test.js`: default `epic`; `direct` without the decision item → error; `together` + `direct` → error; a changed flow after the record → error. `registry/templates/epic.md` and its checklist name the field |
| 53-6 | **The epic branch (Jet).** Named by `git.epic_branch_pattern` (default `epic/{epic}`; it must contain `{epic}`, must not name the integration branch, and must not match `git.branch_pattern` for any ticket key). Made from the trust root's integration commit when the epic's first ticket starts (in `prepareBranch`), with a signed **epic branch record** as its first commit (`.mirai/records/<EPIC>/epic-branch.json`: `epic`, `branch`, `base_sha`, `flow`, `created_at`; signed like a ticket's branch record: your key from your terminal, the machine key unattended), registered in the store with kind `epic`, and pushed by MIRAI at once so ticket MRs can target it. An existing epic branch is used only when registered, its record verifies, and its chain checks (53-21) | `test/agent/branch.test.js`: the name, the record, the registration, the push (stand-in host); a pattern without `{epic}` → refused; a foreign commit on the epic branch → `epic-branch-not-mirai` |
| 53-7 | **Tickets done before 53 stay done.** An epic some of whose tickets were merged into the integration branch already (Thudos's BKT-50) gets its branch when its next ticket starts, from the integration commit that holds them. Nothing is moved | Same file: an epic with one ticket `done` → the branch starts at the integration tip; that ticket stays `done` |

### 3. The trust root and lock always come from the integration branch (Jet's decision 4)

The rule exists (unit 12); an epic branch is the first long-lived branch MIRAI builds on, so 53
checks it end to end.

| # | Requirement | Done when |
|---|---|---|
| 53-8 | **Nothing on an epic branch or a parent ticket branch changes MIRAI's rules.** For every step of a ticket on an epic branch or stacked on a parent, the trust snapshot, the config, the registry, the protection rules, the public keys and revocations, the lock, the strict templates, the red-team key and the gate's `code_paths` come from the integration branch's commit. A guard test lists the call sites of `snapshot(`, `branchKeys(`, `trustedConfig(` and `protectionRules(` in `src/` and fails when one is passed a ref other than the integration branch (or the store's `branch`, which is it) | `test/trust/epic-trust.test.js`: an epic branch whose tip changes `.mirai/config.toml` (drops a `[gate] protected` entry, adds a QA command), adds `.mirai/keys/k-….pub`, edits `.mirai/context/` and `.claude/CLAUDE.md`, with HEAD on a ticket branch built on it: the snapshot's manifest hash equals the integration branch's; the added key isn't in `branchKeys`; the red-team key equals; the protection rules still hold the dropped entry; the guard test over the real `src/` passes and fails on a planted call |
| 53-9 | **The land refuses MIRAI's own files.** A ticket whose diff from its parent touches `.mirai/keys/**`, `.mirai/framework/**`, `.mirai/mirai.lock` or any `auto-run` path is never landed (it parks anyway under D-54; this is a second lock). A `protected` path the approved plan declared (`.mirai/config.toml`, a test config, `package.json`) lands, because Jet approved it in the plan; the epic MR lists every such path under "Protected paths changed" for Jet's gate | `test/run/land.test.js`: a key file in the diff → `land-refused`, no merge call; a declared `package.json` change → lands and is listed in the epic MR body |

### 4. A ticket in an epic: one at a time, from the latest epic branch (Jet's decision 2)

| # | Requirement | Done when |
|---|---|---|
| 53-10 | **One at a time per epic (Jet).** In the pick (`runPick`), a ticket of an `epic`-flow epic is ready when its `after` tickets are `done`, or `integrated` into the same epic branch, **and** no other ticket of that epic is in flight (`in-progress`, `in-review`, `built` not landed, `waiting`). A parked (`blocked`) sibling doesn't hold the others (F112's rule: a waiting ticket blocks nothing); a ticket that names it in `after` waits. `isDependencySatisfied` reads "the same epic branch" instead of "the same `release: together` epic". `mirai show <initiative>` lists the order so | `test/tickets/pick.test.js`: siblings A, B (B after A): B not ready while A is built, ready once A is `integrated`; C (no after) not ready while A is in flight, ready while A is parked |
| 53-11 | **From the latest tip (Jet).** An epic ticket's branch is made from the host's epic branch tip (fetched, 53-1). Its branch record gains `parent: { kind: 'epic', branch, sha }` (schema 2; a schema-1 record reads as parent = the integration base) and keeps `base_sha`, the integration commit of the trust root | `test/agent/branch.test.js`: the record's `parent.sha` is the epic tip, `base_sha` the integration commit |
| 53-12 | **The proof's base is the parent.** The code hash, the review's diff and scope, the diff coverage, the protected-path check and `checkProofs` use the verified record's `parent.sha` (after a rebase, the latest recorded parent, 53-16). The **baseline** stays the integration branch's at `merge-base(integration, head)` (mine): every earlier ticket of the epic passed with no new failure against that baseline, so a failure the current ticket adds is still new; recording a baseline per epic tip would cost a full test run per ticket. A test an earlier ticket fixed and this one breaks again counts as known (said in the gate block as "known on the integration branch") | `test/proofs/check.test.js`: two tickets on one epic branch: the second's hash covers its own diff only; the first's proofs still verify at its landed head; `test/proofs/record.test.js`: the baseline read is the integration merge-base's |
| 53-13 | **Its MR targets the epic branch.** `ship` opens the ticket's MR against the epic branch; its step 5 checks the parent is on the host's epic branch; the body says "MIRAI lands it in epic/BKT-50 once its checks, review and QA pass at its head; the epic's MR to mirai/pilot is yours" | `test/ship/ship.test.js` (GitHub and GitLab stand-ins): `base` is the epic branch; a parent not on the host → `base-not-pushed` naming the epic branch |

### 5. Landing: MIRAI merges a proven head into the epic branch (Jet's decision 2, the safety rule)

| # | Requirement | Done when |
|---|---|---|
| 53-14 | **A new step, `land`, after `ship` for an epic ticket.** It merges only when all of these hold at one head H, MIRAI's last push, which is also the MR's head on the host and the local branch's head: (1) `checkProofs` passes at H with the parent equal to the host's epic tip; (2) the gate proof's `head_sha` is H's code commit (H minus the records-only commit) and its `base_sha` the parent, so the checks ran on that exact code and base; (3) the review proof and the QA proof are PASS with no blocking finding, bound to the same code hash; (4) the host says the MR is open and mergeable, and CI on H isn't failed or pending (a project with no CI: said in the land line); (5) 53-9 passes; (6) the machine key is on this Mac, committed on the integration branch and not revoked. Anything else → no merge, and the step says which condition failed | `test/run/land.test.js`: one case per condition: each failing one → no `mergeMr` call, its words; all holding → one pinned merge |
| 53-15 | **Logged like a signed human move, marked as MIRAI's.** Before the host is asked, MIRAI writes a `landed` journal line `by: 'machine'`, signed with the **machine key** (mine: it is MIRAI's act, and 29b's rule keeps your key for your decisions; a machine signature never counts as yours). The journal gains `by: 'machine'` (signature required, verified against the integration branch's `.machine.pub` keys, `decision: false`). Fields: `ticket`, `epic`, `mr`, `head`, `parent`, `code_hash`, the three proofs' file hashes. Then the host merge pinned to H **with a merge commit** (never squash: the ticket's commits and records stay as proven); `mr_merged` with `target: 'epic'`, `epic`, `head`, `merge_sha`; the ticket derives `integrated`; its branch deleted on the host; the local epic branch fast-forwarded | `test/store/journal.test.js`: a `machine` line verifies with a `.machine.pub` key, is refused with a human key or none, and never satisfies a human check; `test/run/land.test.js`: the order (signed line, merge, `mr_merged`), the merge commit's parents (epic tip, H) |
| 53-16 | **No machine key, no land, said at the start.** For an epic-flow ticket, the run's preflight checks 53-14 (6) before anything starts: "landing into epic/BKT-50 needs the machine key: mirai key new --machine, then commit its .machine.pub on mirai/pilot and push it". Never a fallback to your key | `test/run/run.test.js`: no machine key → refused before the run lock, with those words |
| 53-17 | **CI pending** at land: MIRAI waits, checking every 60 s, up to `[land] ci_wait_minutes` (default 20), then stops `needs-you` with the pending checks. **CI failed**: stop `needs-you` with the failing checks (a check the ticket's own gate passed and CI failed is worth Jet's eyes). Both keep the ticket built | Same file (fake clock) |
| 53-18 | **After a land** the epic MR is opened or updated (53-26), and the run goes on to the next ticket of the queue | Same file: the epic MR's body after each land |

### 6. A moved base or a conflict: one attempt, then a park (Jet's decision 2; F79)

| # | Requirement | Done when |
|---|---|---|
| 53-19 | **Detected at land:** the host's epic tip isn't the ticket's recorded parent (an epic sync, a fix round landed, a commit by hand), or the host says the MR can't be merged | `test/run/land.test.js`: both cases detected; no merge call |
| 53-20 | **A clean rebase.** MIRAI (never an agent) runs `git rebase --onto <new tip> <recorded parent> <branch>`, records the new parent, pushes with `--force-with-lease=<branch>:<its last push>`. Then: the checks run again (a new gate proof at the new head); the review proof stands when the ticket's patch hash is unchanged (the patch-id rule), else Rex reviews again; **QA always runs again** after a moved base (mine: the app under the ticket changed; QA is the only check of behaviour). Then 53-14 at the new head | `test/run/land.test.js`: a moved tip with no overlap → rebased, the lease names the old head, one gate run, no second review launch, one QA launch, landed |
| 53-21 | **A conflict: one attempt (Jet).** MIRAI resets the branch to the new tip, applies the ticket's patch with three-way merge, commits the result with the conflict markers in it, and gives Kai **one** launch: "your change doesn't apply cleanly on the latest epic/BKT-50: resolve these files so the plan's intent holds; the other side's change is in the tip" (the conflicting hunks of both sides in its inputs). Then the checks, Rex's full review (the patch changed) and Ivy's QA. The attempt fails on any of: Kai's handover not green, a red check, a blocking finding, a QA FAIL; no further fix rounds inside it (mine: a night stays bounded). Fail → park `rebase-conflict`, with the step that failed and the files, and the old head kept locally as `refs/mirai/pre-rebase/<ticket>/<n>`. The attempt is granted its own round once per moved base, logged (`rebase_grant`), so a ticket at its round cap still gets it. The attempt's commit stays local: the host keeps MIRAI's pre-rebase push until the attempt passes, and ship or handover then pushes the resolved head with the lease they already allow (56b-6, F160) | `test/run/land.test.js` with stand-in launches: conflict → one Kai launch, then checks, review, QA → landed; a red check after the launch → parked `rebase-conflict` naming `checks`; a second Kai launch never happens; the grant line |
| 53-22 | **F79, bringing new commits in.** Before the next step of a ticket that is resumed or unparked (`unpark --retry` included), when its base moved (the epic tip, or the integration branch for a direct ticket), the branch is rebased onto the latest base as in 53-20/53-21. So test data committed on the integration branch reaches the ticket (through the epic sync, 53-23, for an epic ticket); `docs/qa.md`'s advice becomes true | `test/run/run.test.js`: a parked QA ticket, a commit on the integration branch, `unpark --retry` → the ticket's tree has the commit before QA runs |

### 7. The integration branch moved: the epic sync (Jet asked me to decide)

**Decided (mine): MIRAI merges the integration branch into the epic branch, never rebases the
epic branch.** A rebase would rewrite commits that landed ticket MRs point to, the ones Jet
reviews in the morning, and would need a force push to a shared branch. A merge only adds.

| # | Requirement | Done when |
|---|---|---|
| 53-23 | **When and who.** Before each ticket of the epic starts, and when the epic MR is updated or `review-mr <EPIC>` opens, MIRAI checks whether the host's integration branch has commits the epic branch doesn't. If so, MIRAI merges them in: a merge commit by MIRAI's committer with the trailers `Mirai-Epic: <EPIC>` and `Mirai-Sync: <integration sha>`; a machine-signed `epic_synced` line; a push with the lease set to the epic tip it read. A clean merge needs no agent: the next ticket's checks run on the synced tree; with no next ticket, `review-mr <EPIC>` runs the checks once on the epic tip before Jet can merge | `test/run/sync.test.js`: integration one commit ahead → one merge commit, its trailers, the signed line, the lease; no ahead → nothing |
| 53-24 | **A sync conflict: one attempt, as 53-21.** On a branch `epic/<EPIC>-sync-<n>` from the epic tip with the merge's conflicts committed, Kai gets one launch; then the checks, and Rex reviews the resolution only (`git show --remerge-diff`, git 2.36 or later; doctor checks the version). A pass is a **sync proof** (review and gate) in `.mirai/records/<EPIC>/sync-<n>/`, and MIRAI fast-forwards the epic branch to it. A fail → the epic is `blocked` with reason `sync-conflict` (a new epic state), its next tickets wait, other epics go on. Jet's way out: resolve it on the epic branch himself, push, then `mirai epic sync <EPIC> --accept` (typed key, his signed approval of that merge commit's sha) | Same file: the attempt, the proof, the fast-forward; a fail → `blocked`, the next ticket of that epic not picked, one of another epic picked; `--accept` on a merge whose parents aren't the old tip and an integration commit → refused |
| 53-25 | **The epic chain.** `epicChain(EPIC)` checks every commit in `integration..epic tip`: the epic branch record; a landed ticket's commits up to a head with a `landed` line that verifies; the host's merge commit for a land (parents: the previous tip and that head; its tree equal to `git merge-tree` of the two); a clean sync merge (tree equal to `git merge-tree` of its parents, an integration commit as second parent); a sync proof's commits; a merge Jet accepted (53-24). Anything else is `foreign`: the next land refuses, and `review-mr <EPIC>` can't merge. CI (unit 54) runs the same function | `test/run/chain.test.js`: a clean chain passes; a commit pushed by hand → `foreign` naming it; a land merge commit with an edited tree → `foreign` |

### 8. Jet's review of a landed ticket, and send back as a fix on top (Jet's decision 2)

| # | Requirement | Done when |
|---|---|---|
| 53-26 | **`mirai review-mr <ticket>` on a landed ticket** shows the packet as today, plus "landed in epic/BKT-50 by MIRAI at 03:12 (machine key k-…), merge 4f1a…". In your terminal the decision is `[o]k  [s]end back  [l]ater`: ok is a signed `ticket_reviewed` line (your key, typed confirmation, with the review time 48 logs). The inbox lists landed tickets you haven't reviewed | `test/cli/review-mr.test.js`: the line, the three keys, the signed `ticket_reviewed`; `test/inbox/inbox.test.js`: the list |
| 53-27 | **Send back on a landed ticket = a fix round on top (mine, not a fix ticket).** A fix round keeps the ticket's ACs, plan, rounds and history, and needs no new ticket file or approval; a fix ticket would need Tess, a ticket file on the integration branch and your approval for each send-back. The move: your signed `integrated → in-progress` (new move, with your note); `deriveTicketState` lets a written state after the `mr_merged` with `target: 'epic'` take over (as it does for an open MR). The run: a new branch `<ticket branch>-fix-<n>` from the **latest** epic tip, its record with `round: 'fix-<n>'` and its records in `.mirai/records/<ticket>/fix-<n>/`; one fix round granted (46) with your findings; the checks, Rex, Ivy on the ticket's ACs; an MR "BKT-52 fix 1: <your note>" to the epic branch; land. The original MR stays merged and gets a comment linking the fix MR. The epic branch's history is only added to | `test/sendback/send-back.test.js`: the move, the branch's parent = the latest tip, the records folder, the comment; `git merge-base --is-ancestor <old tip> <new tip>` true |
| 53-28 | Send back is refused once the epic is merged: "BKT-52 is done (epic/BKT-50 is merged into mirai/pilot): a change now is a new ticket" | Same file |

### 9. Jet's gate: one MR per epic (Jet's decision 2)

| # | Requirement | Done when |
|---|---|---|
| 53-29 | **The epic MR.** MIRAI opens it (epic branch → integration branch) after the first land and updates it after each land, sync and fix: title "BKT-50: German public holidays (3 of 5 tickets)"; body: one row per ticket (key, title, its MR link, landed head, the three proofs verified at that head, QA's criteria counts, whether you reviewed it, fix rounds), then "Protected paths changed" (53-9), the sync merges, and the tickets not landed with their state. A draft on the host (GitHub draft PR, GitLab `Draft:`) until every ticket is `integrated` or `dropped`, then ready | `test/ship/epic-mr.test.js` (both stand-ins): the body after 1 and 3 lands; draft → ready |
| 53-30 | **`mirai review-mr <EPIC>` (and `mirai merge <EPIC>`).** The packet: the epic chain (53-25), each ticket's row, the tickets you haven't reviewed, a sync first if the integration branch moved (53-23), the checks on the epic tip (once, 53-23), CI, mergeable. In your terminal, `[m]erge` asks your typed key and writes your signed `approval` kind `epic-merge` (the epic tip and the list of ticket heads), then the host merge pinned to the epic tip with a merge commit; `mr_merged` with `target: 'integration'` and `epic` → every landed ticket derives `done`; the epic `done`; the epic branch deleted on the host; your checkout on the integration branch, fast-forwarded (as `merge`). Refused: a foreign chain, a ticket neither `integrated` nor `dropped` (Q-1), a pending sync, not mergeable, CI failed or pending. Only you merge it: no code path merges an epic MR without your typed key | `test/cli/review-mr.test.js` and `test/review/merge.test.js`: the packet; each refusal; the merge's signed line and pin; the tickets `done`; a guard test that the only caller of the epic merge is your typed decision |
| 53-31 | **Unit 38's rules, restated.** "A person merges every MR" becomes "a person merges every epic into the integration branch". A `direct` ticket and a lone ticket keep their own MR to the integration branch, merged by you (`mirai merge <T>`), as today. Unit 38's personal auto-merge opt-in concerns the integration branch only; it never lands anything (landing is MIRAI's step); whether 53 builds it is Q-4 | `docs/review-mr.md`, `docs/ship.md` say so; `test/review/merge.test.js`: a direct ticket's merge unchanged |
| 53-32 | **Release modes (mine).** Both modes use the epic branch when `branches: epic`. `per-ticket` means each ticket's release record is its own, and the tickets go live when the epic merges. `together`'s final E2E stays row 67's, on this same epic branch; row 67's "you merge each one via the inbox" is replaced by MIRAI's land. Row 67's "no agent merges any code" still holds: MIRAI's script lands, never an agent | design/01 §6 and §12a, roadmap rows 53, 55, 56, 67 updated in the build PR |

### 10. Restart a ticket from a clean branch (F79's second half)

| # | Requirement | Done when |
|---|---|---|
| 53-33 | `mirai restart <T> [--replan]` (your terminal, typed key) for a ticket `in-progress`, `blocked` or `built` (MR open, not landed): the old branch renamed locally to `<branch>-restart-<n>` (kept, never pushed); an open MR closed with a comment "restarted from a clean branch; the next MR replaces this one"; a new branch from the latest base (the epic tip, or the integration branch); the approved plan stands (its frozen block's signed hash is unchanged), or `--replan` sends it back to `ready-for-dev` under the one re-plan rule; one fresh round budget granted and logged, as `unpark --retry` does. The move is your signed `ticket_restarted` line (and `built → in-progress` or `blocked → in-progress` where the state changes) | `test/cli/restart.test.js`: each starting state; the renamed branch; the closed MR and its comment; the new branch's parent; `--replan`; refused for `integrated` (send back instead) and `done` |

### 11. Stacking, for tickets outside an epic only (row 53; Jet's decision 3)

Epic tickets never stack: they start from the latest epic tip, and an `after` on a sibling waits
until it lands (53-10). Stacking is for a **lone** or **direct-flow** ticket whose `after` names
a lone or direct-flow ticket with an open MR.

| # | Requirement | Done when |
|---|---|---|
| 53-34 | **Start.** Ticket B with `after: [A]`, both outside an epic flow, A `built` (MR open, proofs valid, not merged): B starts from A's branch; B's record has `parent: { kind: 'ticket', ticket: A, branch, sha: A's last pushed head }`; B's MR targets A's branch so it shows only B's diff. **At most 2 levels** (A → B → C). A ticket that would be the third level is refused by `mirai run` ("SAMPLE-99 would be the 3rd level of a stack (on SAMPLE-98 on SAMPLE-97 on SAMPLE-96): it starts once SAMPLE-96 merges") and isn't ready in the pick. An `after` from a lone ticket onto an epic ticket waits until that ticket is `done` | `test/agent/branch.test.js`, `test/tickets/pick.test.js`: B's parent and MR base; C at depth 2 allowed; D refused with the words; a lone ticket after an epic ticket not ready until done |
| 53-35 | **The parent's head is re-recorded** every time MIRAI pushes A (`ship`, a fix round, a rebase): the store keeps `stack_parent` per child, updated in the same step as A's `pushed` line | `test/ship/ship.test.js`: A pushed twice → B's recorded parent head is the second |
| 53-36 | **A changes → B `waiting`.** When A goes back to work (a send-back, a QA fail, a rebase), B moves to `waiting` at its next step boundary (new moves `in-progress → waiting` and `in-review → waiting`, by script, beside the existing `built → waiting`). When A's new head is pushed with valid proofs, B is rebased `--onto <A's new head> <B's recorded parent>`, its parent re-recorded, and it goes back to the state it left (new move `waiting → in-progress` or `waiting → in-review`, by script). A conflict → park `rebase-conflict` (row 53; no Kai attempt here) | `test/run/stack.test.js`: A sent back → B `waiting`; A fixed → B rebased and back; a conflict → `blocked`, reason `rebase-conflict` |
| 53-37 | **After A merges** (any method, squash included): `git rebase --onto <integration tip> <B's recorded parent head>`, so A's commits are never replayed. The checks run again; the review and QA proofs stand when B's code hash is unchanged, so no second review. The push: `--force-with-lease=<B>:<B's last push>`. B's MR is retargeted to the integration branch after reading its current target (GitHub and GitLab may have retargeted it already when A's branch was deleted). C, on B, is rebased after B, one level at a time | `test/run/stack.test.js`: A squash-merged → B rebased onto the integration tip, the lease, no review launch, retargeted once (and not again when the host did it); C rebased after B |
| 53-38 | **A child never merges into its parent.** `mirai merge B` and `review-mr B` refuse while B's MR targets anything but the integration branch: "SAMPLE-97's MR targets SAMPLE-96's branch for review only: it merges after SAMPLE-96, retargeted". The host adapters' `mergeMr` takes the expected base and refuses when the MR's base differs, so no MIRAI path can merge a child into a parent | `test/review/merge.test.js`: the refusal; `test/ship/host.test.js`: `mergeMr` with a base mismatch → refused, no API call |

### 12. The hosts

| # | Requirement | Done when |
|---|---|---|
| 53-39 | GitHub and GitLab adapters gain: `openMr({ base, head, title, body, draft })`, `setDraft(number, on)`, `retarget(number, base)` (reads the current base first; no call when equal), `mrState` returns `base`, `mergeMr(number, { head, base })` (53-38), `comment(number, body)`. The stand-in hosts gain the same, a squash merge, and GitHub's retarget of a child PR when its base branch is deleted after a merge. GitLab work, tests and probes use only `GLAB_CONFIG_DIR=~/.config/glab-personal` | `test/ship/host.test.js`, `test/ship/gitlab.test.js`: each verb's CLI call and parsing; the stand-ins' tests |
| 53-40 | **No time-of-day rule** (Jet): landing, the conflict attempt, the epic sync and the epic MR never read the clock or a night window; `[run]` night settings (unit 55) only limit usage, never whether an epic can finish | A test runs the 3-ticket landing with the clock set to 14:00 and to 03:00: the same events, the same result; a grep test finds no hour check in 53's modules |
| 53-41 | **Two laptops on one epic are safe (Jet, 2026-12-11: the MVP is team-ready; several developers run MIRAI on Thudos, each on their own laptop, against one host).** (1) Nothing MIRAI pushes to the host's epic branch is ever forced: the land is the host's merge pinned to the proven head, and the host's epic tip is read again just before it; a tip another laptop moved is 53-19's moved base (a rebase, with 53-21's one attempt), never an overwrite. MIRAI's own pushes of the epic branch are fast-forwards (a sync with a lease). (2) An epic ticket's branch is pushed right after its record commit, so its start is on the host. Before a ticket of an epic starts, MIRAI reads the host's branches (one `git ls-remote --heads`, no paid plan): a sibling's ticket branch that isn't landed in the epic branch, and that this machine doesn't have in flight itself, holds the start: "BKT-51 is in progress on another machine (…): BKT-52 waits" (`epic-busy`). A sibling parked on the other laptop can't be told from one in progress there, so it holds the start too (the safe side). (3) The epic chain (53-25) accounts for a land from the repo alone: the merge's second parent carries signed proofs that pass and start exactly at its first parent. So laptop 2 verifies laptop 1's lands with no journal line of its own, and CI can do the same. Each laptop signs with its own machine key; every committed `.machine.pub` verifies | `test/run/land.test.js`: the tip moved between the check and the merge → `moved`, no merge call, no `landed` line; `test/run/chain.test.js`: a land made on another machine (no journal line here) passes, and one merged onto another tip is foreign; `test/agent/branch.test.js`: a sibling's branch on the host → `epic-busy` with the words; two machine keys committed → both lands verify. Rehearsal R10: two probe stores and work trees against one shared bare remote, two tickets of one epic → one lands, the other waits, then rebases and lands; no force push, no lost commit |

### Moved out and not done

- **Parallel epics in one night** (two epics' tickets interleaved): the pick allows it (one in flight
  per epic), but one checkout runs one ticket at a time (D2); real parallel lanes stay "Later".
- **Branch protection for `epic/*` on the host** (no force push, no direct push by people): a
  `doctor` note is cheap, but setting rules on the host is Jet's; not done (mine). The chain check
  (53-25) catches a foreign commit either way.
- **Lone-ticket stacking** (§11) may move post-MVP: Q-3.
- No folded finding is dropped.

## What's logged

Checked against design/13 §2 and design/09 §4 (rows 2, 7, 8, 9): no MVP field is added or removed.
**Park cause** already lists `rebase-conflict`; 53 is its first writer, and adds `sync-conflict` as
an **epic** state's reason, not a ticket park.

- **Journal, new lines:**
  - `landed` (`by: 'machine'`, signed): `ticket`, `epic`, `mr`, `head`, `parent`, `code_hash`,
    `proofs` (three file hashes).
  - `epic_synced` (`by: 'machine'`, signed): `epic`, `integration_sha`, `merge_sha`, `clean` or
    `sync_proof`.
  - `epic_branch_made` (script): `epic`, `branch`, `base_sha`, `flow`.
  - `rebased` (script): `ticket`, `from_parent`, `to_parent`, `old_head`, `new_head`, `clean`,
    `patch_same` (whether the review stood).
  - `rebase_grant` (script): `ticket`, `round`.
  - `mr_retargeted` (script): `ticket`, `from`, `to`, `by_host` (true when the host had done it).
  - `ticket_reviewed` (human, signed): `ticket`, `mr`, `head`, `answered_after_s`.
  - `ticket_restarted` (human, signed): `ticket`, `old_branch`, `new_branch`, `replan`.
- **Existing lines:** `mr_merged` with `target: 'epic'` and `epic` for a land; the epic merge
  writes one `mr_merged` per ticket with `target: 'integration'` and `epic`, plus your `approval`
  kind `epic-merge`. `mr_opened` for the epic MR carries `item: <EPIC>`.
- **Run log:** `land` lines (`ticket`, `outcome`: `landed`, `refused` with the failed condition,
  `rebased`, `attempt`, `parked`); `ci_wait` (`ticket`, `waited_s`, `state`).
- **Records committed:** the epic branch record; per fix round and per sync, their folder under
  `.mirai/records/`.
- **For 56's morning report:** landed, parked with `rebase-conflict`, `waiting`, and the epic MR's
  "n of m" come from these lines; M1 reads `mr_merged` with `target: 'integration'` only, so a land
  never counts as Jet's merge.

## Tests

The "Done when" of each requirement names its test. Files touched: `test/run/run.test.js`,
`test/run/land.test.js` (new), `test/run/sync.test.js` (new), `test/run/chain.test.js` (new),
`test/run/stack.test.js` (new), `test/agent/branch.test.js`, `test/tickets/pick.test.js`,
`test/tickets/overview.test.js`, `test/cli/status.test.js`, `test/cli/review-mr.test.js`,
`test/cli/restart.test.js` (new), `test/review/merge.test.js`, `test/sendback/send-back.test.js`,
`test/ship/ship.test.js`, `test/ship/epic-mr.test.js` (new), `test/ship/host.test.js`,
`test/ship/gitlab.test.js`, `test/proofs/check.test.js`, `test/proofs/record.test.js`,
`test/store/journal.test.js`, `test/trust/epic-trust.test.js` (new), `test/lint/epic.test.js`,
`test/status/derive.test.js`, `test/inbox/inbox.test.js`, `test/store/logs.test.js` (the pinned
event list). Every new test that needs no Docker, cage or macOS runs on Ubuntu (F131's lesson).

## Done when

1. The touched tests pass locally, CI is green, and the full suite passes under `caffeinate -i` on
   Jet's Mac.
2. **A full probe red team is GREEN** if the cage hash changes (likely: the MCP server imports the
   journal, which gains `by: 'machine'`). The rehearsal's real launches need it.
3. **A sample-app rehearsal, before any Thudos step** (Jet, 2026-12-08). Scripts in
   `test/probes/rehearsal53/`, copied from `test/probes/rehearsal52/` (`prep.mjs`, `seed.mjs`,
   `run.py` for terminal steps through a pty, `sess.mjs` for the session). The host is the
   stand-in `gh` over a bare repo (`test/helpers/fake-hosts.js`), except R9. One probe home
   `~/.mirai-probes-u53-*`, deleted once the results are recorded. A machine key made in the probe
   home and committed on the probe's `main`. **Real agents only in R1's third ticket and R2a**;
   everywhere else stand-in launches that commit a scripted change, with MIRAI's real checks,
   proofs, signatures, land and merges:
   - **R1, a 3-ticket epic, same file.** SAMPLE-E1 with SAMPLE-91, -92, -93; all three change
     `backend/app/Http/Controllers/HolidayController.php`, -92 and -93 on lines -91 touched. -91 and
     -92 stand-in; -93 real (Kai, Rex, Ivy; Sonnet). Run through the queue (`driveQueue`). Pass:
     `epic/SAMPLE-E1` made from `main` at -91's start with its record; each ticket's `parent.sha`
     is the tip after the one before; three `landed` lines that verify with the machine key; three
     MRs merged into the epic branch; **no park**; the epic MR a draft after -91, ready after -93,
     titled "(3 of 3 tickets)"; `main`'s sha unchanged from start to end.
   - **R2, conflicts.** (a) SAMPLE-94 (stand-in build, MR open) and, before its land, a stand-in
     fix round of -92 lands a change on the same lines, so the tip moved and conflicts. Pass: one
     real Kai launch resolves it, the checks, a real Rex review and a real Ivy QA pass, landed;
     `rebased` with `clean: false`; no second Kai launch. (b) The same with SAMPLE-95, whose
     stand-in attempt leaves a red check. Pass: parked `rebase-conflict` naming `checks` and the
     file; the pre-rebase ref kept; SAMPLE-96 (no `after` on -95) still runs and lands.
   - **R3, send back on a landed ticket.** `mirai send-back SAMPLE-91` in the pty with a note; then
     the run. Pass: a branch `…-fix-1` from the **latest** tip; a stand-in fix round; an MR
     "SAMPLE-91 fix 1" to the epic branch; landed; the original MR still merged with the link
     comment; the old tip an ancestor of the new (no rewrite).
   - **R4, the integration branch moved.** A commit pushed to the host's `main` (a file no ticket
     touches). Before the next ticket: one sync merge with its trailers and a signed
     `epic_synced`; that ticket's checks run on the synced tree. A conflicting sync is unit-tested
     only (53-24).
   - **R5, Jet's gate.** A commit pushed by hand to `epic/SAMPLE-E1` → `mirai review-mr SAMPLE-E1`
     says `foreign` and offers no merge; reverted. Then `mirai review-mr SAMPLE-E1` in the pty:
     every ticket's row, its MR, its proofs, "not reviewed by you: SAMPLE-92, -93"; `m`, typed
     key. Pass: merged pinned to the tip; the signed `epic-merge` approval; every landed ticket
     `done`; the epic `done`; the checkout on `main`, fast-forwarded; the epic branch gone on the
     host.
   - **R6, lone stacking.** Lone bugs SAMPLE-97 (built, MR open), SAMPLE-98 (`after: [SAMPLE-97]`)
     and SAMPLE-99 (`after: [SAMPLE-98]`), all stand-in. Pass: -98 starts from -97's branch, its MR
     targets it; -99 at depth 2 starts; SAMPLE-100 (`after: [SAMPLE-99]`) is refused as the 3rd
     level; `mirai merge SAMPLE-98` refused (targets its parent). -97 sent back and fixed → -98
     `waiting`, then rebased and back. -97 **squash-merged** on the host → -98 rebased `--onto
     main`, no review launch, retargeted (by the host first, then MIRAI reads it and skips), **not
     parked**; -99 rebased after -98.
   - **R7, F82, F132, F133.** On `feature-x` with a clean tree and the host's `main` one commit
     ahead: `mirai run SAMPLE-101` switches, fast-forwards, prints the note, reaches the plan gate.
     With an untracked file: refused naming it, nothing switched. With a local `main` commit not
     pushed: refused naming `git push origin main`. `mirai status`: a ready ticket says "ready"
     only; a stopped run of a made-up ticket says the next run gives it up.
   - **R8, the trust root.** A stand-in epic ticket whose declared plan changes
     `.mirai/config.toml` (drops a protected path) lands; the next ticket's trust manifest hash,
     its protection rules and `mirai redteam status` equal `main`'s. A stand-in ticket adding
     `.mirai/keys/k-….pub` → land refused, nothing merged.
   - **R9, real GitHub (no agent tokens).** On Jet's private mirai-sample-app, as 27a's probe does
     (branches under `mirai-probe/`): an epic branch; a ticket PR to it; MIRAI's pinned merge; the
     epic PR as a draft, then ready; a stacked PR retargeted by GitHub after its parent's
     squash-merge and branch delete, and MIRAI's retarget reading it. Everything closed and deleted
     after. GitLab: unit tests and stand-ins only.
   - If any step fails, MIRAI is fixed, not the ticket or the transcript, and the step runs again.
     Results go in `implementation/units/53-epic-branches/test-results.md`.
4. Findings updated: F79, F82, F132, F133 → "fixed in 53".
5. docs: `docs/run.md` (the flow, landing, the switch), `docs/ship.md` (MR targets),
   `docs/review-mr.md` (landed tickets, the epic MR), `docs/tickets.md` (`branches`, the pick, lone
   stacking), `docs/qa.md` (F79), `docs/signing.md` (`by: 'machine'`), `docs/config.md`
   (`git.epic_branch_pattern`, `[land] ci_wait_minutes`); design/01 §6, §12a; roadmap rows 53,
   55, 56, 67.
6. Jet reviews. No release just for 53 (Jet, 2026-12-10); it ships with the next release.

## Thudos impact

No Thudos step in this unit: Thudos is paused until unit 55 (Jet, 2026-12-10). Thudos's pilot
work is one epic, BKT-50 ("German public holidays"), on the integration branch `mirai/pilot`.
What changes when Thudos next updates (at 55, with 52–55's changes):

**The flow.** BKT-50's tickets already merged into `mirai/pilot` stay `done` (53-7). Its next
ticket makes `epic/BKT-50` from `mirai/pilot` and pushes it to the platform repo; each ticket's PR
targets `epic/BKT-50`; MIRAI lands each proven one; Jet merges one PR, `epic/BKT-50` →
`mirai/pilot`, through `mirai review-mr BKT-50` (signed). BKT-59 and any other lone ticket keep
their own PR to `mirai/pilot` (`direct`). The later move of `mirai/pilot` into Thudos's `main`
(Jet, 2026-12-07) is unchanged: `mirai/pilot` stays the integration branch until the MVP is done.

**What Jet needs before the first epic ticket at 55:**
- **The machine key** committed on `mirai/pilot` (53-16). 55 needs it anyway for the automatic
  plan approval; if Thudos has none yet, it is one step (`mirai key new --machine`, commit its
  `.machine.pub`, push), done once for both.
- **The platform repo's rules on GitHub:** if a ruleset requires an approving review on every
  branch, MIRAI's land into `epic/BKT-50` is refused by GitHub and the land says so; the 55 update
  steps include a read-only check (`gh api repos/…/rulesets`) and, if needed, Jet's choice to scope
  the rule to `mirai/pilot` and `main`.

**Files `mirai init --refresh` rewrites:** `.mirai/framework/**` (among them `src/run/*`,
`src/ship/*`, `src/agent/branch.js`, `src/review/*`, `src/proofs/*`, `src/store/journal.js`,
`src/status/*`, `src/tickets/*`, `src/lint/*`), `registry/templates/epic.md` (v4, the `branches`
field) and its document type, the docs, `.mirai/mirai.lock`, the MIRAI block in `AGENTS.md`.
Not touched: `.mirai/config.toml`, `.mirai/context/**`, `.mirai/records/**`, the keys, Thudos's
code. BKT-50's epic file has no `branches` field, so it reads as `epic`; no edit needed.

**The red team goes stale: yes, but it costs nothing extra.** 53 likely changes the cage (the
journal, which the MCP server imports). 52 already makes the 55 update need **one full
`mirai redteam run --kept`, about 75–80 minutes**; 53's changes ride in that same run. Without
52, 53 alone would cost the same full run.

**What changes for Jet day to day:**
- `/mirai run` on the wrong branch or behind the host just goes: no `git switch` or `git pull`.
- A night of BKT-50 tickets lands one after another on `epic/BKT-50`, even when they touch the
  same files; a conflict gets one fix attempt, and only then parks.
- Each morning: the landed tickets' PRs to read (`mirai review-mr BKT-5x`, `o` or `s`), and one PR
  to merge when the epic is complete.
- `mirai status` stops saying a ready ticket's file is missing.

## Open questions

Every mechanical choice above is made and marked "mine". Four product questions:

**Q-1 (53, epic branches) — can Jet merge an epic before all its tickets are in?**
**Decided: A** (Jet, 2026-12-11).
Interview: ~95%. Pick: ~70 (design).
- (A) No: `review-mr <EPIC>` merges only when every ticket is `integrated` or `dropped`. To ship
  part of an epic, drop or move the rest.
- (B) Yes, with a typed confirmation naming the missing tickets; those continue on the same epic
  branch, which stays open after the merge (a second epic MR later).
**Recommended: A.** One merge, one state: the epic is done or not. (B) keeps a merged branch alive
and makes the chain, the epic state and the morning report harder for a case the pilot hasn't
had.

**Q-2 (53, epic branches) — must Jet review every landed ticket before merging the epic?**
**Decided: A** (Jet, 2026-12-11).
Interview: ~95%. Pick: ~70 (design).
- (A) No: the epic packet lists the tickets you haven't marked `ok` or sent back, and the merge
  asks you to type their count to go on.
- (B) Yes: the epic merge is refused until each landed ticket has your `ok`.
- (C) No, and nothing is asked.
**Recommended: A.** The epic MR is your one gate; per-ticket review is how you keep it honest, but
a hard rule would turn a 3-ticket epic into four gates. Typing the count makes skipping a
choice, not an accident, and 56 can measure how often you do.

**Q-3 (53, stacking) — build lone-ticket stacking (§11) now, or move it post-MVP?**
**Decided: B, post-MVP** (Jet, 2026-12-11): recorded as P48 in `design/09-post-mvp-plan.md`. Watched on the next Thudos tickets (unit 55): if lone tickets waiting on an open parent become a real blocker or slow the work a lot, Jet brings it back into the MVP. §11 stays here, ready.
Interview: ~95%. Pick: ~65 (product).
- (A) Build it in 53, as specced (53-34..53-38, R6, R9's stacked PR).
- (B) Move §11 to a post-MVP unit; until then a lone ticket whose `after` ticket is open waits
  until that ticket is merged (as today).
**Recommended: B.** Inside an epic, the epic branch now does what stacking was for. Outside one,
the tickets are bugs and small fixes, rarely chained; no pilot finding (F1–F135) involves a
chained lone ticket. §11 is about a third of 53's git work and its riskiest part (force pushes,
retargets, the squash case), and pstack, the closest reference, avoids stacks on purpose. The cost
of waiting: a chained lone ticket starts a day later. The spec stays here, ready.

**Q-4 (53, unit 38) — does 53 build unit 38's personal auto-merge opt-in?**
**Decided: A, post-MVP** (Jet, 2026-12-11): recorded as P47 in `design/09-post-mvp-plan.md`.
Interview: ~95%. Pick: ~75 (product).
- (A) No: post-MVP. Nothing merges into the integration branch without your typed key.
- (B) Yes: `[merge] auto = true` in your personal config only; while it is on, every MIRAI command
  prints a warning in the warning colour, and MIRAI merges a complete, proven epic MR (and a
  direct ticket's MR) into the integration branch itself, signed with the machine key.
**Recommended: A.** With landing, the nights no longer wait on your merges, which was the reason
for the opt-in. (B) removes your only gate before the integration branch, against the rule you
set for this unit ("nothing reaches the integration branch without Jet"). It stays recorded in
row 53 for later.
