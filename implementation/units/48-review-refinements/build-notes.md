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
3. **When your marks are signed.** `finding_mark` is a signed line and needs your key once:
   - **yes to the offer:** the marks are signed with the send-back's own key, right after its signed
     move (`afterMove`), so `sent_back` is true only once the send back exists. If you abandon the
     send-back screen before signing it, no send-back is made and your marks aren't kept (MIRAI says
     so);
   - **no, or none agreed:** the marks are signed together right after the offer, before the usual
     decision: one more confirmation (the ticket key typed, or your passphrase);
   - **`q`:** the marks so far are signed the same way, then the screen ends.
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
10. **Only the marks and the offer are one key.** The decision prompt (`m`, `s`, `l`) still takes
    Enter, as in 29d (its tests and docs). It also takes `q`, which ends the session as `quit`.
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
  confirmation, since they sign nothing else. To build.
- **K-2 "B"** (For Jet 2): a "yes" send-back abandoned before you sign it doesn't lose your marks:
  MIRAI asks for one confirmation to sign them on their own (`sent_back: false`), as "later" and
  `q` do; refused too, they're lost. To build.
- **K-3 "B"** (For Jet 3): the decision is one key too (`m`, `s`, `l`, `q`), in a real terminal;
  merge and send back keep their own confirmation. 29d's tests and `docs/review-mr.md` change. To build.
- **K-4 "A"** (For Jet 4): `review.idle_minutes` stays project-layer only: one measure per project
  behind the B checkpoint's pass mark. As built.
