---
unit: "48"
name: review-refinements
status: approved (Jet, 2026-11-29: "approve 160"; interview with Jet 2026-11-29: Q-1 "B", Q-2 "B", Q-3 "B", Q-4 "B"; restatement "yes")
roadmap: design/07-implementation-roadmap.md, row 48; D-60 (unnecessary code is reported, never blocks); design/13 §2 ("Unnecessary code"), §3 (the audits); 09 §4 row 2; units 24a/24b (Rex, the lenses), 29d (review-mr), 46 (send back), 56 (the morning report)
depends_on: ["24a", "24b", "29d", "46"]
---

# Unit 48: review refinements and your review time

## Why

Two things the review after 20 tickets needs don't exist yet:

- **Whether Kai writes more than a ticket needs.** Outside MIRAI, Claude tends to write far more
  code than a task asks for (D-60). Rex has no way to say so: a finding without an AC or ADR
  behind it is a plain `should-fix`, and nothing records whether you agreed.
- **Your active review time per MR**, the measure behind the B checkpoint's pass mark ("under 15
  minutes per shipped ticket", `design/07`). Nothing measures it.

Since row 48 was written, you review inside MIRAI (`mirai review-mr`, 29d), and `mirai review` is
Rex's step (24a), so the row's planned `mirai review` / `mirai open` timer isn't needed.

**Outcome (Jet, 2026-11-29):** Rex reports code and tests with no reason to be there; you judge
each with one key; MIRAI measures your real review time per MR.

## Decisions (Jet, 2026-11-29, interview)

1. **Review time is measured inside `review-mr`** (Q-1, "B"): the timer runs while the screen is
   open and stops at your decision; a gap over 5 minutes without a key is idle and not counted;
   sessions add up until the merge. Review on the host isn't timed.
2. **Your "agree" can send back** (Q-2, "B"): after your marks, MIRAI offers "send back with the N
   you agreed with? [y/N]"; on yes they become your signed findings in 46's send back (Kai's round,
   Rex again, the MR updated). Rex alone never sends anything back (D-60).
3. **`test-scope` works like `unnecessary`** (Q-3, "B"): a category with a kind, the same block,
   the same marks and offer.
4. **Proof** (Q-4, "B"): P1–P4 on the sample app.

## Scope

**In**

1. **Two categories, with a kind** (`registry/schemas/review-verdict.json`, `src/findings/verdicts.js`,
   `registry/agents/mirai-reviewer.md`):
   - `unnecessary`, kind `unused` · `outside-plan` · `speculative` · `defensive` · `unrelated`;
   - `test-scope`, kind `level-too-high` (a test at a slower level than what it proves needs, for
     example an E2E test for a unit's logic) · `unchanged-code` (a test of code the ticket didn't
     change);
   - the finding gains an optional field `kind` (beside the existing `basis.kind`, which it doesn't
     touch); `checkReviewVerdict` refuses a `kind` on any other category, a kind not in its
     category's list, and a missing kind on these two;
   - Rex's prompt names both categories, each kind with a one-line example, and says they are
     never blocking.
2. **Never blocking, by rule** (D-60): `triage` (`src/findings/findings.js`) turns any `unnecessary`
   or `test-scope` finding marked `blocking` into `should-fix`, with `downgrade_reason:
   "never-blocking"`; the lens merge (`src/review/lenses.js`) can't raise them; they never reach
   Kai's fix input or `prior-findings.json` (only blocking findings do today, `review.js:178, 317`).
   A test seeds a blocking `unnecessary` finding with a valid basis and checks the ticket isn't
   sent back.
3. **High-risk lenses** (24b): only the `intent` lens is asked for these two categories (the others'
   prompts say not to raise them); any that appear in another lens are merged by file, line and
   kind, so one finding isn't listed once per lens.
4. **`review-mr`'s block** (`src/review/packet.js`, `src/cli/commands/review-mr.js`):
   - the packet keeps each follow-up as a structured finding (id, fingerprint, category, kind, file,
     line, claim), not only its claim; `--json` gives them;
   - the terminal shows "Unnecessary code" and "Test scope" as their own block, one finding per
     line, each with its kind, file and line;
   - you mark each one `a` (agree) or `d` (disagree) with one key, `s` skips; then, when you agreed
     with any: "send back with the N you agreed with? [y/N]";
   - on yes: 46's send back with those findings as yours (signed, each carrying Rex's id and kind),
     your other findings and host comments can be added as 46 allows; then the usual merge / send
     back / later prompt for anything else.
5. **One-key input and the timer** (`src/cli/tty.js`): a raw keypress reader (a real terminal
   only), each key with its time; the review screen's session runs from opening `review-mr` to your
   decision (or `q`); a gap over 5 minutes between keys is idle (`[review] idle_minutes`, default
   5) and not counted.
6. **What's logged** (below) and **`mirai report`**: each ticket's review time (summed sessions,
   until `mr_merged`), with the number of sessions; a ticket still open shows "so far". The M1
   report (`--m1`) gains the review time per merged MR.
7. **Docs**: `docs/review-mr.md` (the block, the keys, the timer, the offer), `docs/agents.md`
   (Rex's two categories), `docs/report.md`.

**Out** (Jet's restatement)

- The morning report showing these findings (unit 56).
- Timing a review on the host.
- Making any kind blocking (decided after the 20-ticket review, D-60).
- Rex suggesting the lower test level for `level-too-high`.

## What's logged (checked against design/13 §2 and 09 §4, 2026-11-29)

`design/13` §2's "Unnecessary code" row and `09` §4 row 2 give this unit:

1. **Rex's finding** (the run log's `finding` event, `src/store/run-log.js:98`): gains `kind`; it
   already has ticket, file, line, claim and category. A finding of these two categories without a
   file is logged anyway (today `logFindings` skips those, `review.js:497`), with `file: null`.
2. **`finding_mark`** (journal, `human: true`, signed with the review's session): ticket, the
   finding's id and fingerprint, category, kind, `agree` or `disagree`, the review round, and
   `sent_back` (true when it went into a send back).
3. **`review_time`** (journal, by MIRAI): ticket, MR number, the head it was reviewed at, active
   seconds, idle seconds left out, keys pressed, and how the session ended (merge, send back,
   later, quit).
4. A field that isn't there is "incomplete", never zero (`design/13` §3, P10): a ticket reviewed
   before 48 has no review time, not 0 minutes.

`test-scope` and the review time aren't in §2 or `09` §4: they're logged the same way so the
review can use them. The metrics log of these findings (`09` §4 row 9) is unit 56's.

## Tests

- **T1** the schema and `checkReviewVerdict`: both categories with each kind pass; a missing,
  wrong or misplaced `kind` is refused.
- **T2** never blocking: a blocking `unnecessary` or `test-scope` finding with a valid basis is
  turned into `should-fix`; the ticket isn't sent back; not in Kai's input or the prior findings;
  the lens merge doesn't raise it and doesn't repeat it per lens.
- **T3** `review-mr`: the block, the marks (`a`, `d`, `s`), the offer, a yes into a stand-in send
  back with the agreed findings as signed findings; `--json`.
- **T4** the timer: sessions from a scripted key stream with times; a gap over 5 minutes left out;
  sums across sessions until the merge; "so far" for an open MR.
- **T5** the journal events and the run log's `kind`; a finding without a file logged.
- **T6** `mirai report` and `--m1`: review time per ticket; "incomplete" for a ticket without one.
- **T7** the docs check (34b), the session list (21f: `review-mr` from the session stays the list;
  the marks need your terminal).

## Probes (real)

- **P1** (sample app): a ticket whose build has a seeded unused helper and a seeded change outside
  the plan: Rex reports both as `unnecessary` with `unused` and `outside-plan`; the ticket isn't
  sent back.
- **P2** (sample app): a seeded test of an unchanged function and a seeded E2E test of unit-level
  logic: flagged as `test-scope`, `unchanged-code` and `level-too-high`.
- **P3** (sample app): a real `review-mr` session with a pause over 5 minutes: the logged active
  time leaves the pause out.
- **P4** (sample app): you agree with two findings and say yes to the offer: Kai's round, Rex
  again, the MR updated (needs 46's send back).
- **P5** the full red team through the build runner: GREEN (Rex's prompt and schema change; no new
  template).

## Done when

T1–T7 pass, the full suite through the build runner and CI; P1–P5 pass; the docs check green;
Jet's "approve 48".

## Checked against the other units

- **24a / 24b** (Rex, the lenses): categories added; blocking stays tied to severity plus citation
  plus basis, with these two categories excluded by rule; only the intent lens raises them.
- **29d** (review-mr): it writes for the first time (the marks, the review time), still asks your
  decision last.
- **46** (send back): the agreed findings join its send back as your findings; 46's spec gains a
  note (its Scope 4 takes findings from 48's offer).
- **56** (the morning report, the metrics log): shows and aggregates these; not here.
- **Build order:** after 46 (send back) and 47.
