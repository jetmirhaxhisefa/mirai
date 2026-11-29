# Unit 48 build notes

## What was built, and where

| Scope | What | Where |
|---|---|---|
| 1 | `unnecessary` (kinds `unused`, `outside-plan`, `speculative`, `defensive`, `unrelated`) and `test-scope` (kinds `level-too-high`, `unchanged-code`); the finding's optional `kind` | `registry/schemas/review-verdict.json` (the `kind` enum), `src/findings/findings.js` (`NEVER_BLOCKING`, `isNeverBlocking`), `src/findings/verdicts.js` (`checkReviewVerdict`: a missing kind on these two, a kind outside its category's list, a kind on any other category, each refused) |
| 1 | Rex's prompt: both categories, each kind with a one-line example, never blocking | `registry/agents/mirai-reviewer.md`, "Code and tests with no reason to be there" |
| 2 | Never blocking: triage turns a blocking one into `should-fix` with `downgrade_reason: "never-blocking"`, before every other rule (so in round 2 too) | `src/findings/findings.js` `triage` |
| 3 | Only the intent lens is asked; the other lenses' prompts say not to raise them; the merge keys these by category, file, line and kind, never raises their severity, and never lets them make the merged verdict `changes` | `src/review/lenses.js` (`lensPrompt`, `mergeLenses`) |
| 4 | The packet keeps each follow-up as a finding (`id`, `fingerprint`, `category`, `kind`, `file`, `line`, `claim`, and your `mark` and `sent_back` once marked); the "Unnecessary code" and "Test scope" blocks, one finding per line with kind, file and line | `src/review/packet.js` (`packetData`, `packetText`, `scopedLine`) |
| 4 | The marks (`a`, `d`, `s`, and `q` to leave), the offer "send back with the N you agreed with? [y/N]", a yes into 46's send back with those findings as `source: reviewer` (Rex's id and kind kept) | `src/cli/commands/review-mr.js` (`decide`), `src/cli/commands/send-back.js` (`sendBackDecided`: `reviewer`, `afterMove`), `src/sendback/send-back.js` (`sendBack`: `afterMove`) |
| 5 | The one-key reader: raw in a real terminal (the prompter's line reader set aside for the key and given back, with anything typed past it); one line per key elsewhere; Ctrl-C and Ctrl-D stop | `src/cli/tty.js` (`readKey`, the prompter's `key`) |
| 5 | The timer: a session from opening `review-mr` to your decision or `q`; a gap over `[review] idle_minutes` (default 5) between keys is idle, left out whole | `src/review/review-time.js` (`sessionTime`, `reviewClock`), `src/config/config-schema.js` (`review.idle_minutes`, project layer), `docs/config.md` |
| 6 | The journal: `finding_mark` (yours, signed) and `review_time` (MIRAI's); the run log's `finding` gains `kind`, and a file-less finding of these two is logged with `file: null` | `src/store/journal.js`, `src/store/run-log.js`, `src/agent/review.js` (`logFindings`), `src/review/review-time.js` (`logReviewTime`, `logMarks`) |
| 6 | `mirai report`: each ticket with an MR shows its review time (summed sessions until `mr_merged`, with their count; "so far" while not merged; "incomplete" with none). `--m1`: each merged MR's review time (`null` when none) | `src/review/review-time.js` (`reviewTimeOf`), `src/reports/run-report.js`, `src/reports/render.js` (`reviewTimeLine`, the input schema's `review_time`), `src/reports/m1.js`, `src/cli/commands/report.js` |
| 7 | Docs | `docs/review-mr.md` (the block, the keys, the offer, the timer), `docs/agents.md` ("Rex: unnecessary code and test scope"), `docs/report.md` ("Your review time"), `docs/config.md` (`[review]`) |

**Tests:**

| Test | Where |
|---|---|
| T1 | `test/findings/findings.test.js` ("48 T1") |
| T2 | `test/findings/findings.test.js` ("48 T2", triage), `test/review/lenses.test.js` (the prompts, the merge), `test/agent/review.test.js` (a blocking `unnecessary` finding with a valid basis: the ticket passes and isn't sent back; beside a real blocking finding, it's in neither Kai's `findings.json` nor round 2's `prior-findings.json`) |
| T3 | `test/review/review-time.test.js` (the block, `--json`, the session showing it without asking; a, d, s and yes into a stand-in drive after the real signed send-back; no, the marks signed, the usual decision; a second session doesn't ask again) |
| T4 | `test/review/review-time.test.js` (scripted key times; the clock; the sums until the merge; "so far"; the one-key reader on a fake raw terminal) |
| T5 | `test/review/review-time.test.js` (the two journal events, every field required), `test/agent/review.test.js` (the run log's `kind`, a test-scope finding without a file logged with `file: null`) |
| T6 | `test/reports/m1.test.js`, `test/reports/render.test.js`, and the report's data after a real merge in `test/review/review-time.test.js` |
| T7 | the docs check (`test/docs/`, real docs green), `test/review/review-time.test.js` (`review-mr` on the session list, unchanged), `test/store/store.test.js` (the event list pinned with the two new types) |

## Decided differently from the spec, and why

1. **A pass carrying a blocking `unnecessary` or `test-scope` finding is accepted.** `checkReviewVerdict`
   refuses a pass with a blocking finding; for these two it doesn't, because triage turns them into
   `should-fix` anyway. Refusing would throw away a whole review (agent-failed, a park at night) over
   a severity MIRAI ignores.
2. **The lens merge key is category, file, line and kind** (the spec says file, line and kind). With
   the category in it, an `unnecessary` and a `test-scope` finding on the same line stay two. Ones
   without a file and line are never merged, like every uncited finding before.
3. **When your marks are signed** (Jet's K-1 and K-2). `finding_mark` is a signed line and needs
   your key once. It uses your decision's own confirmation:
   - **a send-back** (the offer's yes, or `s` at the decision): the marks are signed with the
     send-back's key right after its signed move (`afterMove`), `sent_back` true for the agreed ones
     when they went into it (the offer), false otherwise;
   - **merge:** signed with the merge's key as soon as it's confirmed, before the merge
     (`mergeDecided`'s `onSigner`), so a merge costs no extra prompt;
   - **later and `q`:** they sign nothing else, so one confirmation for the marks alone (the ticket
     key typed, or your passphrase);
   - **a merge or send-back abandoned before its signature** (a wrong key typed, no note, nothing
     to send): MIRAI asks for one confirmation for the marks alone (`sent_back: false`); refused
     too, it says the marks weren't kept.
4. **`finding_mark` also carries `review`** (the review's number) beside `round`. A mark has to be
   tied to one review so it isn't asked again, and an incomplete review can share a round with the
   next one.
5. **`review_time` also carries `idle_minutes`** (the limit the session was measured with), so a
   changed setting doesn't make old sessions unreadable. It's required.
6. **The session's line is written at your decision key, before the decision runs.** A merge's
   `mr_merged` then always comes after its session, so "until the merge" is a seq comparison. A
   merge you start and then refuse (a wrong key typed) still ends that session as `merge`.
7. **The clock starts when the command starts,** before the packet is built and the host is asked.
   That time counts as active (it's under the idle limit, and you're waiting on the screen).
8. **`s` skips for this session only.** A skipped finding is asked again next time; a marked one
   isn't (the packet shows `[you: agree]`). The offer counts only the findings you agreed with in
   this session.
9. **On yes, there's no decision prompt after the send-back.** The ticket is in-progress after it,
   so merge and later don't apply. I read the spec's "then the usual merge / send back / later
   prompt for anything else" as the path after no.
10. **The decision is one key too** (Jet's K-3): `m`, `s`, `l`, `q`, without Enter in a real
    terminal; merge and send back keep their own confirmation. `q` ends the session as `quit`, `l`
    as `later`; any other key is ignored. 29d's test and `docs/review-mr.md` say `[q]uit` now.
11. **Without a raw terminal, one key is one line** (its first character): piped input, the tests'
    streams, a terminal without raw mode. From your session nothing is asked at all.
12. **`review.idle_minutes` is project-layer only** (team policy, like `redteam.*`): it's the measure
    behind the B checkpoint's pass mark, so one value per project.
13. **The packet's `review.followups` are objects now,** not strings. `--json` users see the change;
    nothing in MIRAI read the old strings except the packet text.
14. **The fingerprint is unchanged.** Two file-level `unnecessary` findings with no symbol and no
    basis share a fingerprint (file + symbol + basis). Marks are therefore matched by review and id,
    and the fingerprint is only logged.
15. **The report shows a review time only for a ticket with an MR,** and `--m1` only on merged rows
    (a closed MR has no "until the merge").
16. **A test hook:** `io.drive` replaces the run after a send-back's signed move, so T3 checks the
    real signed send-back without a fix round.

## For Jet (decisions the build can't make)

1. **One more confirmation when you mark and don't send back.** Signing the marks after "N" costs
   a typed ticket key (or your passphrase when the key isn't held). The alternative: sign them with
   the decision's own key (the merge's or the send-back's), which saves the prompt on merge but
   still needs one on later and q. Keep it as built, or switch?
2. **Marks lost when a "yes" send-back is abandoned** before you sign it. Should MIRAI then ask to
   sign the marks alone (sent_back false), or is losing them fine?
3. **The decision prompt takes Enter.** Make `m`, `s`, `l` one key too, like the marks? It changes
   29d's screen and its tests, so I left it.
4. **`review.idle_minutes` per project only.** Allow it in your personal file too?
5. **P4** needs 46's whole send back (Kai's round, Rex again, the MR updated) on the sample app.
   T3 checks the signed send-back and the marks with a stand-in drive only.

### Jet's answers (2026-11-29)

- **K-1 "B"** (For Jet 1): the marks are signed with your decision's own confirmation (the merge's
  or the send-back's), so a merge costs no extra prompt; "later" and `q` still take one
  confirmation, since they sign nothing else. **Built** (`src/cli/commands/review-mr.js`,
  `mergeDecided`'s `onSigner`; test "48 K-1").
- **K-2 "B"** (For Jet 2): a "yes" send-back abandoned before you sign it doesn't lose your marks:
  MIRAI asks for one confirmation to sign them on their own (`sent_back: false`), as "later" and
  `q` do; refused too, they're lost. **Built** (test "48 K-2").
- **K-3 "B"** (For Jet 3): the decision is one key too (`m`, `s`, `l`, `q`), in a real terminal;
  merge and send back keep their own confirmation. 29d's tests and `docs/review-mr.md` change.
  **Built** (test "48 K-3", on a raw terminal stand-in).
- **K-4 "A"** (For Jet 4): `review.idle_minutes` stays project-layer only: one measure per project
  behind the B checkpoint's pass mark. As built.
- **K-5 "A"** (P2 found Rex filing a test file's scope problem as `unnecessary`): one line in
  Rex's prompt: a test file's scope problem is always `test-scope` (`unchanged-code` or
  `level-too-high`), never `unnecessary`; P2 re-run three times. If it still misses, the hard rule
  (B) comes back to Jet before it's built.
  **Built** (`registry/agents/mirai-reviewer.md`, the intent lens's prompt in `src/review/lenses.js`,
  pinned in `test/review/lenses.test.js`; `docs/agents.md`). P2 run 3 (the first with it):
  `unchanged-code` and `level-too-high` both right, but the e2e spec was also filed a second time
  as `unnecessary/outside-plan` (not in the plan's Test list), so the re-runs stopped there, as
  asked. Back to Jet.

## Found by the probes (2026-11-29)

Probes: `test/probes/review48-probes.js --yes --probe p1|p2|p3|p4` (each wrapped in
`caffeinate -i`, one at a time; each probe folder `~/.mirai-probes-u48-*` is deleted at the end).
Outputs in this folder.

| Probe | Result | Evidence |
|---|---|---|
| P1 | PASS 6/6, 22 s (`p1-run1.txt`) | real Rex (claude-sonnet-5-5, 12 s, 6 turns): `unnecessary/outside-plan` on TeamController.php:11 and `unnecessary/unused` on TeamMembers.php:24 (memberCountLabel), both should-fix; the review passes; nothing for Kai's fix input; the run log keeps the kinds |
| P2 | FAIL before K-5, twice (`p2-run1.txt`, `p2-run2.txt`) | Rex finds both seeded tests, but files UserDisplayNameTest as `unnecessary/unrelated` (both runs) and the e2e spec once as `test-scope/level-too-high`, once as `unnecessary/outside-plan`. Not tuned without Jet: K-5 |
| P2 with K-5 | probe PASS 6/6, but a test also filed as `unnecessary` (`p2-k5-run1.txt`) | `test-scope/unchanged-code` (UserDisplayNameTest) and `test-scope/level-too-high` (e2e spec), plus a second finding on the e2e spec as `unnecessary/outside-plan`; stopped after this run (K-5's rule) |
| P3 | PASS 6/6, 354 s (`p3-run1.txt`) | a real pty (python3), raw keys without Enter; a 330 s pause: `review_time` active 8 s, idle 330 s, 4 keys, ended later; two signed marks after later's one confirmation |
| P4 | PASS 11/11, 58 s (`p4-github-run1.txt`) | GitHub PR #24 on jetmirhaxhisefa/mirai-sample-app (throwaway base `mirai-probe/base-187ab0`, closed, branches deleted): a, a, y; `ticket_sent_back` signed with `reviewer: [U1, U2]`; both marks `sent_back: true`, signed after the move; Kai's `findings.json` U1/U2 with `source: reviewer` and their kinds; Kai's round, Rex again, the proofs, the PR's new head on GitHub |

**Probe bugs fixed on the way (not product bugs):**
- P1's first run: the stand-in developer's handover had an apostrophe inside a shell `echo '…'`.
- P3's first run (FAIL, 0/6): the pty driver slept without reading the screen; the packet's output
  filled the pty, and the raw-mode switch (tcsetattr, which waits for output to drain) came only
  after the first key had been typed in cooked mode. A terminal always reads its output, so the
  driver now reads while it waits; the fixture is also made outside the pty.

**No product bug found.** The open point is Rex's classification (K-5 above).
- **K-6 "C"** (P2 with K-5: the e2e spec filed twice, `test-scope/level-too-high` and
  `unnecessary/outside-plan`): a second prompt clause (a test file not in the plan's Test list is
  still `test-scope`, never `unnecessary`) and a merge rule in MIRAI: an `unnecessary` finding on a
  file that has a `test-scope` finding is dropped, as the lens merge drops duplicates, never
  refused and never re-run; the drop is logged. P2 re-run three times.

### K-6 (Jet, 2026-11-29: "C"), built

- **The prompt:** in `registry/agents/mirai-reviewer.md` and the intent lens, a test file the plan's
  Test list doesn't name is still `test-scope`, never `unnecessary` or `outside-plan` (pinned in
  `test/review/lenses.test.js`).
- **The merge rule:** `dropUnnecessaryBesideTestScope` (`src/findings/findings.js`), run in
  `runReview` on the verdict triage takes (a combined pass's, or the lenses' merged): an
  `unnecessary` finding on a file that has a `test-scope` finding is dropped. Never refused, Rex
  not re-run. The review's record names each one in `scope_dropped` (`id`, `file`, `kind`, `by`:
  the test-scope finding's id); each pass's own verdict stays in the record as it came; a dropped
  finding gets no run-log `finding` line. Tests: "48 K-6" in `test/findings/findings.test.js` and
  `test/agent/review.test.js`.
- **P2, three runs with both** (`p2-k6-run1.txt`, `-run2`, `-run3`): **PASS 7/7 each** (25 s, 21 s,
  25 s; Rex 15 s, 11 s, 15 s). In each run Rex's raw verdict already filed UserDisplayNameTest as
  `test-scope/unchanged-code` and the e2e spec as `test-scope/level-too-high`, and no test as
  `unnecessary`: the prompt held alone, and the merge rule dropped nothing. Run 1 also raised an
  `unnecessary/outside-plan` nit on `app/Actions/RenameTeam.php:16` (a code file, not a test: the
  Team model's `previous_slugs` isn't in the plan's Code map), kept.
