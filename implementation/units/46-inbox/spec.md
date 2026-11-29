---
unit: "46"
name: inbox
status: approved (Jet, 2026-11-28: "approve 156"; interview with Jet 2026-11-28: Q-1 "C" (one unit), Q-2 "A", Q-3 "C", Q-4 "C", Q-5 "C", Q-6 "A and B" (with take-back, two modes), Q-7 "B", Q-8 "B", Q-9 "C"; restatement "yes"; J-1 "B" (`taken-over`), J-2 "A" (`mirai handback`), J-3 "A" (design/13's parks, when a finding was open))
roadmap: design/07-implementation-roadmap.md, row 46; units 22 (commits, branch records), 24a (review, disputes), 25a (proofs), 26a (pre-push, handover.json deferred to 46), 29b (keys: one unlock per inbox batch), 29d (review-mr: send back deferred to 46), 30c (parks), 44 (the document interview), 42b (investigations waiting for a choice), 21f (session commands)
depends_on: ["22", "24a", "25a", "26a", "29b", "29d", "44", "42b"]
---

# Unit 46: the inbox, unpark, send back and handover

## Why

Today a parked ticket can end in a dead end: a loop-guard park ("its 2 rounds are used") can't be
unparked at all (`src/cli/commands/unpark.js:49`), and `unpark` has no re-plan or drop. A built MR
can be merged or left, never sent back (`review-mr.js:48`, "comes with unit 46"). A branch can't be
given to you to finish (`handover.json` is `bad-record` in `gate check`, 26a). And what waits on you
is spread across `mirai status`, `mirai show`, the documents and the investigations.

**Outcome (Jet, 2026-11-28):** nothing MIRAI parks or builds is a dead end, and everything that
waits on you is on one screen.

## Decisions (Jet, 2026-11-28, interview)

1. **One unit** (Q-1, "C"), not split.
2. **A park is an interview first, then a choice** (Q-2, "A"). When a code loop parks with open
   items, MIRAI sorts them, separates what only you can decide, and asks one question at a time with
   its guess. Your answer to each is one of: **your answer**, **"the reviewer is wrong"**, **"not a
   decision, just fix it"**, **"leave it open and accept it"** (44's four, for code). Then the
   choice: **re-plan · retry · drop**, with a note, and MIRAI's suggestion from your answers. A park
   with nothing to ask (budget, environment, rebase-conflict, …) goes straight to the choice.
3. **The inbox walks you through** (Q-3, "C"): first the batch of plans that passed their lint,
   approved with one typed key (signed per plan, the key unlocked once: 29b's row); then everything
   else one item at a time, each opening its own action; stop at any item, the rest stays. In your
   session it's the list only (signing needs your terminal).
4. **Retry's rounds** (Q-4, "C"): MIRAI suggests **1** when every open item got a clear answer, the
   ticket's normal rounds (2, high risk 3) otherwise; you confirm with Enter or type 1–10; signed,
   with your note (`grantRounds`, `src/loop/guard.js:197`).
5. **Send back** (Q-5, "C"): from `review-mr`, you write findings one at a time (what's wrong; file
   and line optional; an empty line ends), **plus** the MR's open host comments, shown and ticked
   by you, each marked "from the host", never as yours. Each becomes one signed finding; Kai gets a
   fix round, Rex reviews again, the MR is updated. GitHub and GitLab.
6. **Handover, and taking it back** (Q-6, Jet's "A and B"): `mirai handover <KEY>` gives you the
   branch (signed `handover.json`, the ticket leaves MIRAI's queue). You can finish it by hand and
   merge on the host (the ticket shows done, "finished by hand, no MIRAI proofs"), **or take it back**
   at any point, in one of two modes:
   - **Kai + Rex:** you did part of it; Kai does the rest; Rex reviews the whole branch;
   - **Rex only:** you did all of it; Rex reviews your commits; tests and proofs as any ticket;
     merged through `mirai merge`.
   Either way your commit range is signed as yours and runs through the gate (secret scan,
   protected paths, tests).
7. **What's left for Kai** (Q-7, "B"): on taking back in the Kai + Rex mode you tick the ticket's
   ACs you finished, plus an optional note. Kai's plan input marks them "done by the owner, commits
   …"; Rex checks your commits cover them (a finding when they don't).
8. **The inbox's width** (Q-8, "B"): "needs a decision" holds everything that waits on you: parked
   tickets, plans, built MRs, documents waiting for approval or with Vera's open questions,
   investigations waiting for a choice (42b), a stale or red red-team result. "FYI": template gaps,
   cleanup due, known baseline failures.
9. **Proof** (Q-9, "C"): P1–P5 on the sample app, P2 and P3 also on gitlab.com, the red team (P6).

## Questions for Jet (from the clash check)

The clash check found three places where the interview's words meet something already built.
Jet answered all three on 2026-11-28; the scope below is written for the answers.

**J-1: The state's name (answered 2026-11-28: "B", `taken-over`).** "handed-over" already means *Kai* handed over his build
(`src/agent/build.js:322`, `review.js:167`, `trace/gate.js:92`).
- **A: `yours`** (recommended): "SAMPLE-7: yours (handed over 2026-11-29)". Short, and says who has it.
- **B: `taken-over`** (Jet's choice): "SAMPLE-7: taken-over (2026-11-29)".
- **C: `handed-over`** anyway, and rename Kai's build outcome to `delivered` (touches 24a, 25a, 43).

**J-2: The take-back command (answered 2026-11-28: "A", `mirai handback`).** `mirai resume` exists and means "continue your last stopped run"
(no ticket argument; `src/cli/commands/resume.js:38`, also a session command).
- **A: `mirai handback <KEY> --kai | --rex-only`** (recommended): pairs with `handover`; nothing
  existing changes.
- **B: `mirai resume <KEY>`**, the run form kept when there's no key (two meanings, one verb).
- **C: `mirai take <KEY>`.**

**J-3: Which parks record a dispute cause (answered 2026-11-28: "A", as design/13, only when a review finding was still open).** Your restatement said disputed parks; `design/13` §2
(the evaluation plan) says every park that involves a review dispute: `disputed`, `cap`, `repeat`
and `bad-verdict` when a finding was still open.
- **A: as `design/13`** (recommended): a cap park after 2 rounds of Rex vs Kai is the same dispute,
  and that's what the evaluation counts.
- **B: `disputed` only.**

## Scope

**In**

1. **Unpark, the full choice list** (`src/cli/commands/unpark.js`, rewritten; flags kept as
   shortcuts):
   - `mirai unpark <KEY>` in a real terminal: shows the park (reason, note, rounds used), then
     the interview (2) when there are open items, then the choice (re-plan · retry · drop) with
     MIRAI's suggestion and a one-line note; each signed (`signHumanMove`);
   - **the loop guard's parks** (`cap`, `repeat`, `no-progress`, `budget`) are unparked by retry
     with a grant (`grantRounds`, its proof the seq of your signed move); the refusal at
     `unpark.js:49` goes;
   - **re-plan** for any park (today only `bad-plan` / `adr-conflict`), with the orchestrator's
     one-re-plan rule (`REPLAN_REASONS`): a second re-plan is refused with "drop or retry";
   - **drop**: `blocked → dropped`, signed, the note kept;
   - `--retry`, `--accept <ids>`, `--accept-deps` stay as shortcuts (their tests unchanged);
     `--replan`, `--drop`, `--rounds <n>` and `--note` are added for scripts; without a choice,
     unpark is refused (the roadmap's acceptance).
2. **The park interview** (`src/unpark/interview.js`):
   - the open items: the review's open findings (`openDisputes`, `acceptedFindings`), the failing
     checks, the plan's open questions; MIRAI (a script, no model) sorts them into "needs you"
     (a disputed finding, a finding whose fix changes an AC or the plan) and "just fix it" (a
     failing test with a clear cause, a finding Kai didn't dispute);
   - one question per "needs you" item, with lettered options, MIRAI's guess and its reason (the
     `mirai-interview` format); answers: your answer (it becomes a signed finding Kai must apply),
     the reviewer is wrong (the finding dismissed, logged as the reviewer's false positive, as
     `--accept` does today), not a decision (a finding Kai must fix), leave it open (accepted as is,
     logged);
   - new journal events `park_question` / `park_answer` (keyed by ticket and park seq, not 44's
     `initiative`/`version`), `answer_type` gains `reviewer-wrong`; the 44 answer types reused;
   - the suggestion: retry with 1 round when all answered and none changes scope; re-plan when an
     answer changes an AC or the plan; the ticket's normal rounds otherwise.
3. **Dispute cause** (J-3; `design/13` §2): for a `disputed`, `cap`, `repeat` or `bad-verdict` park with a review finding still open, the unpark also records
   `dispute_cause` from a fixed list (proposed by a script from the findings' history, accepted
   with one key or changed), the round each open finding was first raised, whether its lines
   changed since round 1, your ruling, whether a test could have decided it, and the document at
   fault if one was. Other parks ask nothing extra. In the journal; `mirai report` counts them.
4. **Send back** (`review-mr`'s `s`, and `mirai send-back <KEY>` for scripts and the inbox):
   - your findings one at a time (text; file and line optional; an empty line ends);
   - the MR's open comments: new host methods `listComments(mr)` on `githubHost` (`gh api`) and
     `gitlabHost` (`glab api`, with `GLAB_CONFIG_DIR` as today), each comment shown through
     `shown()` with its author and line, ticked by you; each ticked one becomes a finding marked
     `source: host` with its author, never signed as your words (you sign that you picked it);
   - `built → in-progress` with your note (exists, `machines.js:70`), one fix round granted, the
     findings in Kai's fix input in the format his fix round takes (`src/agent/fix.js`), then Rex,
     then MIRAI pushes and the MR is updated (`updateMr`);
   - `review-mr`'s test of the stub message is replaced.
   - **unit 48** (2026-11-29) feeds it too: after your one-key marks on Rex's `unnecessary` and
     `test-scope` findings, "send back with the N you agreed with?" starts this send back with
     those findings as yours (each keeps Rex's id and kind); build 46 so a caller can pass findings in.
5. **Handover** (`mirai handover <KEY>`, a real terminal, the key typed back):
   - allowed from `in-progress` (no build running), `in-review`, `blocked`, `built`;
   - MIRAI commits a signed `.mirai/records/<KEY>/handover.json` (ticket, branch, `at_sha`, your
     key, time) as the branch's last MIRAI commit, pushes it, unregisters the branch
     (`clearBranch`) and moves the ticket to `taken-over` (J-1) — human-only, signed;
   - `gate check` / `checkProofs` accept a valid `handover.json` (`src/proofs/check.js:46`);
     `pushScope` and pre-push stop MIRAI's rules **beyond `at_sha`**: your commits after it need no
     trailer, only the secret scan (D-50's update, 04:561); the `mirai-verify` CI check (54) gets
     the same rule: a handed-over branch passes as a human branch;
   - `deriveTicketState`: `taken-over` is allowed with an open MR (`TAKES_OVER_OPEN_MR`); merged
     on the host → `done`, marked "finished by hand, no MIRAI proofs" (`mirai status`, the report);
   - D-50 (04:555) and `design/03` (67, 110) updated for the take-back below.
6. **Taking it back: `mirai handback <KEY> --kai | --rex-only`** (J-2, a real terminal):
   - `--kai`: MIRAI lists the ticket's ACs, you tick the ones you finished, an optional note;
     `--rex-only`: no ticking, Rex reviews;
   - MIRAI fetches the branch, shows your commits since `at_sha`, and you sign a new record
     `.mirai/records/<KEY>/owner-commits.json` (the range `at_sha..head`, their ids, your key);
     the branch is registered again (`registerBranch`), and the pre-push rule becomes: commits
     after the record's head need the trailer again, the signed range doesn't;
   - your range goes through the gate right away: the secret scan, protected paths
     (`gate.code_paths`; a protected path parks `scope` as today), the test levels against the
     baseline;
   - `--kai`: the ticket goes `in-progress`; Kai's input is the plan with your ACs marked "done by
     the owner, commits …" and your note; he builds the rest; Rex reviews the whole branch and
     raises a finding when your commits don't cover a ticked AC;
   - `--rex-only`: the ticket goes `in-review`; Rex reviews the whole branch; then proofs, the MR,
     `mirai merge` as any ticket;
   - the journal: `ticket_handed_back` (What's logged, 5).
7. **`mirai inbox`** (`src/inbox/`, `src/cli/commands/inbox.js`):
   - collects, from the store and the journal (no model): parked tickets, plans waiting at the
     gate, built MRs, documents waiting for approval or with Vera's open questions, investigations
     waiting for a choice, a stale or red red-team result (needs a decision); template gaps
     (`log_event` `template_gap`), cleanup due, known baseline failures (FYI); agent and session
     journal lines shown as theirs (`by: "agent"` with the launch, `by: "session"`), only through
     `shown()`;
   - in a real terminal: (1) the lint-clean plans together (title, size, risk, files), one typed
     key approves them all, one key unlock, one signed approval per plan; you can drop any from the
     batch first; (2) the walk-through: each item opens its action in place (the park → unpark's
     interview and choice; an MR → `review-mr` with merge / send back / later; a document →
     `mirai approve` or its open questions; an investigation → `--decide`; the red team → the
     command to run); "later" or `q` stops; the rest stays;
   - `--json` and the session command `/mirai inbox`: the list only, each line with its command;
   - in the status line of `mirai status`: "inbox: 3 need you, 2 FYI".
8. **Document links**: already built (`hostLink`, `pushedBranchOf`). This unit checks every write,
   change and approval path for its last line (path + host link once pushed) and fixes the ones
   missing (a test lists them).
9. **Session commands** (21f): `inbox` (list), `unpark`, `handover` and `handback` are gates
   (a real terminal): listed in `NOT_FROM_SESSION` with the terminal command to type; adapters for
   Cursor and Codex.
10. **Docs**: `docs/unpark.md` (new), `docs/inbox.md` (new), `docs/review-mr.md`, `docs/pre-push.md`, `docs/tickets.md`,
    `docs/loop-rules.md` ("no command grants rounds yet" goes), `docs/ci.md`, the gates table
    (`design/07` row, `01` §16).

**Out** (Jet's restatement)

- A "last night" summary (unit 55 and `mirai report`).
- Batching merges or MR reviews: one at a time.
- A signer for night-time approvals (55). Touch ID.
- Host comments other than the open ones on the ticket's MR; replying to them on the host.

## What's logged (checked against design/13 §2 and 09 §4, 2026-11-28; Jet: "go")

`design/13` §2 lists what the MVP must log so the review after 20 tickets has its data; `09` §4
row 8 gives unit 46 the dispute cause, and §2 gives it the code loops' decision questions and the
park ruling's links. Each field below is written by this unit, in the journal (signed where it is
your decision).

1. **`park_ruling`** (one per unpark, signed): ticket, park seq, park reason, your choice
   (`replan` · `retry` · `drop`), rounds granted (retry), your note, MIRAI's suggestion and whether
   you took it.
2. **`dispute_cause`** on the ruling, for a `disputed`, `cap`, `repeat` or `bad-verdict` park
   with a review finding still open (J-3): one of `reviewer-wrong`, `valid-not-fixed`,
   `fix-broke-other`, `new-finding-untouched-code`, `spec-unclear`, `scope-or-style`, `other`;
   `proposed` (the script's pick) and `accepted` (one key) or changed. With it, per open finding:
   `first_round` (the round it was first raised), `lines_changed` (whether its cited lines changed
   since round 1), `ruling` (your answer type for it), `test_could_decide` (yes / no, your key),
   and `document_at_fault` (a document path and section, or none). Other parks ask nothing extra.
3. **The code loop's decision questions** (`park_question` / `park_answer`, per ticket): each
   question's `decision_type` (`scope`, `audience`, `money-legal`, `number`, `conflict`,
   `trade-off`, `invented`, `other`, as 44's `DECISION_TYPES`), the finding it came from, your
   answer type (`answered`, `reviewer-wrong`, `not-a-decision`, `left-open`), the rounds used when
   asked, and `repeat_of` (an earlier question on the same finding, by its fingerprint) so repeated
   questions are counted.
4. **Decisions found afterwards:** a park ruling's note can name a decision that should have been
   asked earlier (`missed_decision`: the document or the plan where it belonged); the field is
   optional, its count goes to the review.
5. **The other moves, for the record** (roadmap row 46: the handover "is logged"):
   `ticket_handed_over` (ticket, branch, `at_sha`, the record's hash), `ticket_handed_back`
   (mode `kai` / `rex-only`, the owner range, the ticked ACs), `ticket_sent_back` (your findings'
   ids, the ticked host comments' ids and authors, never their text as yours), `inbox_batch`
   (the plans approved together, one line per batch beside each plan's own signed approval).
6. **`mirai report`** counts parks by reason and by dispute cause, rulings by choice, and
   decision questions by type and answer (30c's park counts extended).

Not here (post-MVP or other units): the review data pack and `mirai retro` (P10, P11), the
per-call agent tool list (56), progress display and notifications (`design/14`, stage 2).

## Tests

- **T1** unpark: each choice on each park kind; loop-guard parks unparked by a grant (the 1–10
  bound, the proof); a second re-plan refused; no choice refused; the old flags unchanged.
- **T2** the park interview: sorting (needs you / just fix it); each of the four answers and what
  it writes; the suggestion; a park with nothing to ask goes straight to the choice.
- **T3** dispute cause and the logged fields (What's logged 1–5): asked only for J-3's parks with an open finding (a `cap` park with none asks nothing); every field written, `repeat_of` set on a repeated question; one key accepts the proposal; the journal fields.
- **T4** send back: your findings, the ticked host comments (marked `host`, never yours), with
  stand-in hosts; the fix round, Rex, `updateMr`; unticked comments go nowhere; a comment with
  control or bidi characters shown escaped.
- **T5** handover: the states it's allowed from; `handover.json` signed and verified; `gate check`
  accepts it; pre-push: no trailer needed beyond `at_sha`, the secret scan still runs; a merge on
  the host → done, "by hand"; a forged or moved `handover.json` refused.
- **T6** `handback`: both modes; the owner-commits record; the range through the gate (a secret,
  a protected path, a failing test each stop it); the ticked ACs in Kai's input; Rex's finding
  for an AC not covered (stand-in Rex); commits after the record need the trailer again.
- **T7** the inbox: each source collected; the batch (one key, one signature per plan, the key
  unlocked once); a plan with lint problems not in the batch; the walk-through opening each action
  (stand-ins); stop leaves the rest; `--json`; agent lines through `shown()`.
- **T8** the docs check (34b), the session list (21f), the adapters, `mirai status`'s inbox line,
  the document-link paths.

## Probes (real)

- **P1** (sample app): a ticket parks on its loop guard after a real dispute; `mirai unpark`: the
  interview, retry with the suggested rounds; it reaches its MR and merges.
- **P2** (sample app, GitHub; then gitlab.com): a built MR; a comment on it on the host; `mirai
  review-mr` → send back with one finding of yours and the ticked comment; Kai's round, Rex, the
  MR updated.
- **P3** (sample app, GitHub; then gitlab.com): `mirai handover`; you commit AC-1 by hand and push;
  CI passes as a human branch; `mirai handback --kai` with AC-1 ticked; Kai does the rest; Rex;
  merged.
- **P4** (sample app): handover, a commit, `mirai handback --rex-only`; Rex; merged through
  `mirai merge`.
- **P5** (sample app): three plans waiting; `mirai inbox` approves them in one batch (one key
  unlock), then walks through a park and an MR.
- **P6** the full red team through the build runner: GREEN (handover and take-back touch
  `src/hooks` and `src/proofs`: the gate's cases run).

## Done when

T1–T8 pass, the full suite through the build runner and CI; P1–P6 pass; the full red team GREEN;
the docs check green; Jet's "approve 46".

## Checked against the other units

- **22 / D-50 (branch records, the trailer rule):** the take-back adds a signed owner range;
  D-50's update is written in this unit (Scope 5, 6).
- **25a / 26a (proofs, pre-push):** `handover.json` and `owner-commits.json` join `branch.json` as
  record kinds `checkProofs` knows.
- **24a (review, disputes):** `--accept` becomes the interview's "the reviewer is wrong"; the
  disputes file is reused.
- **29b (keys):** one unlock per inbox batch, as its row says.
- **29d (review-mr):** send back fills its stub.
- **44 (the document interview):** the answer types reused; ticket parks get their own events.
- **42b (investigations):** listed in the inbox; `--decide` opened from it.
- **54 (CI, not built):** its row gains the handover and take-back rules.
- **55 (night runs, not built):** night parks land in the inbox; its signer is out of scope here.
- The red team: no new template; the gate cases (pre-push, records) run again (P6).
