# The 58j proof: a new epic, real agents, nobody helping

The contract is A.5 in implementation/units/58j-self-recovery/spec.md, with the coordinator's answers of
24 December 2026: 18 to 20 tickets and 3 to 5 high-risk ones; at most 2 missing, whatever the number; Jet gives
three approvals himself (the brief and PRD; the design; the tickets with the start) on the full track; a plan that waits only for a question counts as that question; the documents' size is
reported, not a condition.

**The subject isn't named here.** The idea, the owner's answers, the scope steps, the end check and the words
that name the subject are in `~/.mirai-58j-owner` until the run starts. `owner.sha256` holds their
checksums: every step refuses changed files. Don't name the subject to an agent that builds MIRAI.

**Repaired before the proof, 31 December 2026, with Jet's yes.** A separate agent found seven lines that were impossible (1),
contradictory (4) or unclear (2) in the answers, the scope steps and the end check, and repaired them; a second, fresh agent
found the sheet possible and the repair fair. The idea and the subject's words are unchanged. The old version and the list of
changes lie in the sealed folder. The session that builds MIRAI knows only the lines' numbers.

**Size limits, set in the proof's project (not in MIRAI), 31 December 2026:** 10,000 words for the PRD, 24 tickets, 8 of size L.
The defaults (5,000, 20 and 5) were nearly used up by the trials' 6 tickets, and over a limit the PRD must be split.

## What is new against the 58i rehearsal

- MIRAI's own agents plan the epic from the owner's idea. No script writes a document or a ticket.
- Nothing is planted: no frozen route, no stand-in host, no missing command, no usage trick, no stand-in red team.
- One `/mirai run`. A second one is refused by the harness and would count.
- The stand-in's words come from the answer sheet. An agent only finds the entry; a script copies the
  text, and refuses a quote or an entry that isn't there. What the sheet doesn't cover gets "You decide", and
  is counted.

## What the stand-in may do

| Step | Who | Where |
|---|---|---|
| Answer the interview and the design questions; compare each document with the sheet and tell Jet where to look | stand-in | plan.mjs |
| **The decisions on the finished design, and on the ticket set** | **Jet** | jet.mjs proof approve |
| **The three approvals** | **Jet** | jet.mjs proof approve |
| Type `/mirai run <EPIC>`, once | harness | run.mjs |
| Read a high-risk plan (two questions, answered in writing, each objection with a quote), sign it, or refuse it once | stand-in | run.mjs |
| Answer a question that reached the owner | stand-in | run.mjs |
| Merge the epic, only after both parts passed | stand-in | finish.mjs |

Anything else is written down as `left` and not done, so that ticket doesn't land. During the run the session
has MIRAI's tools only: it can't edit a file.

## The order

`P=/Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes`, or the checkout that holds the finished 58j. `W` is the
home that prep prints. Long steps run under `caffeinate -i`.

1. `node $P/rehearsal58j/prep.mjs --dry-run`, then without the flag.
2. **Jet:** `node $P/rehearsal58j/jet.mjs proof setup` (publishes the branch, logs gh in, copies the token).
3. `node $P/rehearsal58j/setup.mjs $W`: the feature map, the licence, the session's server, the real red team (about 50 minutes, nobody needed), and the first test baseline (about 7 minutes): the sample app has a test that already fails, and MIRAI never signs a project's first failures by itself.
4. `node $P/rehearsal58j/plan.mjs $W`. It runs until the set is signed. When something waits for Jet it prints his command and goes on by itself after him. When it stops: `--continue`. When the set misses its shape: `scope few` or `scope many`, at most twice.
5. **Jet, about five times:** `node $P/rehearsal58j/jet.mjs proof approve`: the brief and PRD; the design's decisions, then its signature (often in one go); the tickets' decisions; the tickets' signature. His minutes are measured and he may correct them.
6. `node $P/rehearsal58j/start.mjs $W`: is the whole set on the integration branch, and by MIRAI alone? `journeys.md` and `business.md` are part of that. It also checks that the integration branch in the checkout is the host's or only behind it: the run brings it up to date and records its baseline itself, so nothing is pulled, switched or recorded by hand. Anything missing is a finding.
7. `node $P/rehearsal58j/run.mjs $W`. A new harness on the same run: `--attach` (it types nothing).
8. `node $P/rehearsal58j/quality.mjs $W packets`, `… app up`, one fresh reader per ticket and one for the end check, `… app down`.
   Then `… quality.mjs $W choices` and two more fresh readers, one for `choices-1` and one for `choices-2` (rule C).
9. `node $P/rehearsal58j/finish.mjs $W verdict`: runs the suite and every named test on the epic's last commit, checks the readings, counts, and says all six bars.
10. **Jet:** `node $P/rehearsal58j/jet.mjs proof choices`: each choice nobody had settled, keep or overturn. Then `verdict` again: it reuses the suite's result.
11. `node $P/rehearsal58j/finish.mjs $W merge`, then `… clean`.

**First the trial:** [trial/README.md](trial/README.md), the same scripts with a small open idea.

**From Jet's last approval to the end nothing else heavy runs on this Mac.** The harness refuses to start beside other test
containers, headless Claude Code processes or a load above half the cores, and writes the load down each minute
(`node $P/rehearsal58j/machine.mjs` shows it).

## Jet's decisions and his signature

MIRAI takes the owner's decisions in the Claude session; its terminal screen only shows and signs them. In the proof the
session is the harness's, so Jet's answers go this way:

1. MIRAI names the decisions as its next step. The harness reads them from MIRAI's records and calls Jet. A check that is
   still missing comes first, and so does the shape of the ticket set: he never decides on a set that has to change anyway.
2. `jet.mjs` puts them to him one at a time, on the tickets with the lines each option changes: a letter, Enter for the recommended one, or his own words.
3. His answers go into the session in his words. The session records them through MIRAI. The harness compares: an option
   recorded wrong, or as "left to MIRAI" though he chose it, goes back; after three times it stops.
4. An answer that asks for another design starts the architect; the decisions on the tickets are written in and read once
   (up to half an hour). His terminal isn't kept open for that. New text means new questions. An answer that MIRAI can't
   write in is his again, with MIRAI's reason; his own words can send the options back to the ticket planner.
5. **The dry check:** before Jet is called for a signature, `dry.py` opens MIRAI's approval with no answer and ends it with Ctrl+C at
   the first question. When MIRAI refuses instead, its words go to the session and the planning goes on by itself; the
   same refusal three times stops it. The log: `$W/log/dry001.txt`.
6. `s` on MIRAI's screen signs nothing. The harness asks him at once which answer changes. All kept: the screen again.

The stand-in answers interview questions only. When the session asks a decision too early, it is sent to MIRAI's next step.

## When the harness ends by itself

The run ended; three tickets can't land without a manual step; 30% of the week is used; 30 minutes without
progress (a pause MIRAI ends itself: 6 hours); 30 hours; or the stop file: `echo "<why>" > $W/log/proof.stop`.
It never sends a signal. A command that takes too long goes on by itself, and so does MIRAI's run.

## The verdict

`finish.mjs <W> verdict` decides every bar, for the epic's last commit only; a result for an older commit doesn't count.

| Bar (A.5) | Decided by |
|---|---|
| 1, 2, 4, 5 | count.mjs, on MIRAI's own counter `mirai metrics --touches <EPIC>` and the harness's list of commands; the two must agree |
| 5, the serious choices (rule C: spec A.5) | two readers, on every choice of the landed tickets without a word of who reported it. One yes or doubt counts; a missing verdict leaves the bar open, "not judged". A trial's limit is its share of 5 in 19, rounded down |
| 3, no wrong work | suite.mjs: every level and check against the baseline from the run's start, every test and QA command an Evidence line names. quality.mjs check: a reader per ticket and the walks through the whole feature. `finish.mjs choices`: what Jet overturns |
| 6 | the run's report: each ticket's reason and next step; for one that never started, the ticket it waits for |

A new failure in the suite isn't run again: it runs only on a quiet machine, so a failure is one. A fault (Docker, a timeout)
is asked for once more, then the bar stays open, and open isn't a pass. Two things stay with people: the readers' judgement and Jet's.

One wrong ticket fails the proof. A ticket that lands later with Jet's help gets the same reading.

**What the readers get:** a fresh agent for each ticket that built none of 58j, one folder each, `PROMPT.md` first.
A verdict that isn't "done" gets a second fresh reader who isn't told of the first. The coordinator looks
himself when they disagree.

## The red team: one run, in the proof's home

A result belongs to the home it ran in: it is signed with that home's key, so it can't be moved to another. The trial
therefore goes on prep's stand-in result, as the earlier rehearsals did, and waits for nothing. The real run happens once,
in the proof's home, on the commit the proof runs on, after the trial and its fixes. Jet isn't needed for it.

## What the approvals and the start count as

- **The three approvals** are allowed. Each of MIRAI's screens is counted, and one that comes on top of the three is said:
  a refusal, an `s`, or two documents asked one after the other. His visits for the decisions are counted apart; their minutes
  are his minutes. The dry checks are no step of his: they sign nothing.
- **`journeys.md` and `business.md`** are MIRAI's to publish and merge with the documents (Jet, 24 December 2026). start.mjs checks
  that they arrived as he signed them. In the proof nothing may be done by hand before the start; the trial may go on after a
  hand helped (`start.mjs $W anyway "<what>"`), and its verdict names it.

## What counts as an API criterion

Evidence `endpoint`, or `test` evidence in a ticket whose `files_likely` has `backend/routes` or `backend/app/Http/Controllers`. The ticket
planner proves most of the API with tests: the trial's set had not one `endpoint` (25 December 2026). The proof's numbers stay as they
were: 6 such criteria, and two such tickets among the six of the comparison.

## How A.5 is read

Decided on 24 December 2026, before any proof run, so nobody picks a reading to fit a result:

1. **`epic-moved` isn't a planning gap.** The plan was right when it was written; another ticket landed in its files
   afterwards. It is counted and shown on its own line, outside bar 5.
2. **`wake` is a planning gap,** once per ticket. The ticket waited for one that its `after` didn't name, and planning
   should have found that. It counts in bar 5.

`plan_check` follows the same two readings: `needs` is the incomplete `after` again (one gap with the wake that
follows it), and a `no` with cause `epic-moved` isn't a gap. A `no` with cause `plan` is one. `unusable` is shown,
but it isn't a gap: it says something about the check, not about the plan.

## Where it stands against 58j's code

Merged with unit/58j-state at 88e82129 (25 December 2026). The harness reads these parts of MIRAI; when one changes, look here:

| Part | Here |
|---|---|
| The words a waiting plan is printed with | `waitReasons` (world.mjs); a test holds them |
| The open decisions and their answers | `readDecisions` (decisions.mjs), from `designAnswers`, `sittingState` and `initiativePosition`; a test runs it on MIRAI's real records |
| The approval's first question | `KNOWN` in dry.py; another question is found after 5 quiet seconds |
| The causes of a new attempt, the values of `plan_check` | `ATTEMPT_CAUSES` and `PLAN_CHECK` in src/metrics/touches.js. A new one shows as unknown and fails the verdict until it is listed |
| The models | `MODELS` in config.mjs: every launch on one of the three, and the epic's reading (`read-epic`) on Opus 5.6 |
| A change to business.md | It is a screen of its own before approval 1, so the proof may have one more than three |

A home runs the MIRAI it was made with. After a change under `bin`, `src`, `registry` or `package.json` it has to be made again;
run.mjs refuses otherwise. A commit to the harness or its notes doesn't matter.
