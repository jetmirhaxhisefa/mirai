# The 58j proof: a new epic, real agents, nobody helping

The contract is A.5 in implementation/units/58j-self-recovery/spec.md, with the coordinator's answers of
24 December 2026: 18 to 20 tickets and 3 to 5 high-risk ones; at most 2 missing, whatever the number; Jet gives
three approvals himself (the brief and PRD; the design; the tickets with the start) on the full track; a plan that waits only for a question counts as that question; the documents' size is
reported, not a condition.

**The subject isn't named here.** The idea, the owner's answers, the scope steps, the end check and the words
that name the subject are in `~/.mirai-58j-owner` until the run starts. `owner.sha256` holds their
checksums: every step refuses changed files. Don't name the subject to an agent that builds MIRAI.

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
3. `node $P/rehearsal58j/setup.mjs $W`: the feature map, the licence, the session's server, and the real red team (about 50 minutes, nobody needed).
4. `node $P/rehearsal58j/plan.mjs $W`. It runs until the set is signed. When an approval waits it prints Jet's command and goes on by itself after him. When it stops: `--continue`. When the set misses its shape: `scope few` or `scope many`, at most twice.
5. **Jet, three times:** `node $P/rehearsal58j/jet.mjs proof approve`. His minutes are measured and he may correct them.
6. `node $P/rehearsal58j/start.mjs $W`: is the whole set on the integration branch, and by MIRAI alone? `journeys.md` and `business.md` are part of that. Anything missing is a finding.
7. `node $P/rehearsal58j/run.mjs $W`. A new harness on the same run: `--attach` (it types nothing).
8. `node $P/rehearsal58j/quality.mjs $W packets`, `… app up`, one fresh reader per ticket and one for the end check, `… app down`.
9. `node $P/rehearsal58j/finish.mjs $W verdict`: runs the suite and every named test on the epic's last commit, checks the readings, counts, and says all six bars.
10. **Jet:** `node $P/rehearsal58j/jet.mjs proof choices`: each choice nobody had settled, keep or overturn. Then `verdict` again: it reuses the suite's result.
11. `node $P/rehearsal58j/finish.mjs $W merge`, then `… clean`.

**First the trial:** [trial/README.md](trial/README.md), the same scripts with a small open idea.

**From Jet's last approval to the end nothing else heavy runs on this Mac.** The harness refuses to start beside other test
containers, headless Claude Code processes or a load above half the cores, and writes the load down each minute
(`node $P/rehearsal58j/machine.mjs` shows it).

## When the harness ends by itself

The run ended; three tickets can't land without a manual step; 30% of the week is used; 30 minutes without
progress (a pause MIRAI ends itself: 6 hours); 30 hours; or the stop file: `echo "<why>" > $W/log/proof.stop`.
It never sends a signal. A command that takes too long goes on by itself, and so does MIRAI's run.

## The verdict

`finish.mjs <W> verdict` decides every bar, for the epic's last commit only; a result for an older commit doesn't count.

| Bar (A.5) | Decided by |
|---|---|
| 1, 2, 4, 5 | count.mjs, on MIRAI's own counter `mirai metrics --touches <EPIC>` and the harness's list of commands; the two must agree |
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
  a refusal, or two documents asked one after the other.
- **`journeys.md` and `business.md`** are MIRAI's to publish and merge with the documents (Jet, 24 December 2026). start.mjs checks
  that they arrived as he signed them. In the proof nothing may be done by hand before the start; the trial may go on after a
  hand helped (`start.mjs $W anyway "<what>"`), and its verdict names it.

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
| MIRAI's list of decisions | `openItems` in src/tickets/sitting.js |
| The causes of a new attempt, the values of `plan_check` | `ATTEMPT_CAUSES` and `PLAN_CHECK` in src/metrics/touches.js. A new one shows as unknown and fails the verdict until it is listed |
| The models | `MODELS` in config.mjs: every launch on one of the three, and the epic's reading (`read-epic`) on Opus 5.6 |
| A change to business.md | It is a screen of its own before approval 1, so the proof may have one more than three |

A home runs the MIRAI it was made with. After a change under `bin`, `src`, `registry` or `package.json` it has to be made again;
run.mjs refuses otherwise. A commit to the harness or its notes doesn't matter.
