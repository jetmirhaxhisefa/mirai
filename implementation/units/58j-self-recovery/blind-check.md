# 58j A.4: the blind check's seal

Made on 24 December 2026, before the planning part was frozen. The sets and the key are outside the repo.

| What | sha256 |
|---|---|
| The answer key (key.json) | 266131bc3a8a67126e49632a2f709423e52f00de138621507119ade34bc8e942 |
| Sets 1 and 2 (the sha256 list of all files, sorted by path, hashed again) | c672037960dc85c6c19a0b3081105e26281b484aebcd4668be44fbb6763583db |

Their author built none of 58j. It read the document templates, whose comments hold some writing guidance, and its session loaded one-line notes on the tool's development. It says it saw no checking rules or questions. The result must name this limit.

## Decided before the key was opened (24 December, 20:55)

- The version judged: 747b9877 (tag 58j-plan-freeze-1), CI green.
- Bar 5: a plan that the check sends to wait for an unlanded ticket counts as a found fault only if the key names that missing ticket as the fault. On a good plan it counts as a refusal.
- An answer unusable twice counts as a missed fault on set 1 and as a refusal on set 2.
- A finding counts by what it says is missing and where, compared with the key's place and its listed alternatives, judged by someone who built none of it.
- A pure form error the lint finds in sets 1 or 2 is the set author's; it's repaired and written down here before the runs. It counts for nobody.

## Set 3's input (frozen 24 December, before any author ran)

- interview.md: 1aa17dd3f1108432a33b97bc5ab586c66fa03fdad37ae28ba758375f78df7fe0
- answers.md: c24a597be4be882f41beaee7ffb658b80944c02ff5d006a9b4a6c6c6161122cf

## Form repairs before any agent ran (24 December)

The script rules raised 100 errors on set 1, 108 on set 2 (the good one), and refused all 16 plans. The operator repaired 40 places of form; the sets' author repaired the rest, knowing the key. The first output and the originals are kept.

- Script errors caused by one of set 1's 16 planted gaps: none. So the script rules alone found none of them.
- The author disputes 85 of set 2's errors: the documents said it, in a form the rules don't read.
- One error per set stays: the ADR index, which only the tool can make. It counts for nobody.
- The author saw the tool's error messages while repairing, not its source.

| Now | sha256 |
|---|---|
| key.json | 06bcc6ccb16e354bdd08cd354edef46f02017a8e71a3f61e76a2f92ec877511a |
| sets 1 and 2 (same method as above) | ce4f401422d3853ab28e05a8a76a1257e51314fa495e3ab88aedd11ca357de02 |

## Round 1: the readiness check fails (24 December)

Scored by an agent that built none of it.

| | Run 1 | Run 2 | Bar |
|---|---|---|---|
| Set 1, planted gaps found of 16 | 3 | 5 | 14 (85%) |
| Set 2, false alarms | 4 | 6 | 2 |

Six gaps were found in at least one run, two in both. The script rules found none. The misses needed a statement to be questioned, compared with the app's code, or followed over time; the check mostly compares documents with each other. The three-model readers haven't run; Fable's one use is kept for round 2, which gets new sets and a new key.

## Round 1: the plan check can't be used as built (24 December)

16 plans, twice each. The script part passed all 16.

| | Refused | Passed | No usable answer |
|---|---|---|---|
| Set 1, a fault in every plan (run 1 / 2) | 2 / 2 | 0 / 0 | 6 / 6 |
| Set 2, all good (run 1 / 2) | 0 / 0 | 0 / 1 | 8 / 7 |

The check's own rules on the form of an answer rejected 57 of 62 answers: "does not apply" where they don't allow it (21), a place in an input file other than the plan (20), a path without a line (13), a folder name in front (3, perhaps the test's setup). In a real run every such plan would have waited for the owner.

### What the rejected answers were worth (same scorer, last answers, form ignored)

| | Run 1 | Run 2 | Bar |
|---|---|---|---|
| Set 1, planted faults found of 8 | 8 | 8 | 7 |
| Set 2, good plans refused of 8 | 4 | 3 | 1 |

All 7 wrong refusals come from the question about data. Without it: 8 of 8 found, none refused; the question about the whole names every fault. The form rules never stopped a bad answer: all 1,767 places cited exist. This is a finding about the design, not a pass: the version judged stays failed, and the changed one is judged on new sets.

## The comparison: one plain question instead of the readiness check (24 December)

Same sets, same isolation, all documents and the app's code, one open question ("You will build these tickets with nobody to ask. Where would you have to stop, ask or guess …"), no checklist, no MIRAI prompt.

| Reader | Planted gaps found of 16 (run 1 / 2) | False alarms on set 2 (run 1 / 2) | About, per run |
|---|---|---|---|
| MIRAI's check, Sonnet 5.5 | 3 / 5 | 4 / 6 | $0.36 |
| Plain, Sonnet 5.5 | 16 / 16 | 6 / 5 | $0.83 |
| Plain, Sonnet 5.6 | 16 / 16 | 2 / 1 | $0.56 |
| Plain, Opus 5.6 | 15 / 15 | 0 / 1 | $1.20 |

The same model finds 3 to 5 with MIRAI's check and 16 with the plain question. So the check was in the way, not the model. All six readers also found a real gap in set 2 that its author had missed. The test is at its ceiling: round 2 needs harder sets. This comparison isn't a pass for anything built.

## The comparison for plans: one plain question with a verdict (24 December)

| Reader, one run per plan | Planted faults found of 8 | Good plans refused of 7 | False points named, all plans |
|---|---|---|---|
| Plain, Sonnet 5.5 | 8 | 0 | 5 of 21 |
| Plain, Opus 5.6 | 8 | 0 | 0 of 14 |

Both refuse the same plan of set 2, and rightly: it leaves out something its ticket asks for, which its author had missed. So set 2 has 7 good plans, and the five-question check refused 3 and 2 of 7 (corrected from 4 and 3 of 8). One run per plan says nothing about how stable the verdicts are; round 2 runs twice.

## The plain question on a real epic (24 December)

58i's 19-ticket epic as it was before its first build; the problems were listed and their manual steps counted before the answers were opened.

- 11 problems lay in the documents (two planted). Each of four readers (Sonnet 5.6, Opus 5.6, twice each) names 8 or 9; all together 9.
- Both misses are about order: a ticket's `after:` left out one it needs. The question said "one after another", which hides that. A changed sentence is being tried.
- Of 61 manual steps, 39 came from the documents, 22 from MIRAI or the set-up. Answered before planning, the points found would have saved about 15 steps with good confidence, up to 29 at best.
- False alarms: one in 94 points; three more couldn't be told.

So the question helps a lot, and doesn't make an epic run by itself.

## Round 2's seal (24 December, before the version it judges exists)

| What | sha256 |
|---|---|
| Key (16 gaps and 8 plan faults in set 4, none easy; 10 odd but correct things in set 5) | 568260ab83f71b9c8139e3a6b0ab3da1f51987270f1f0810f81b55b87dff2701 |
| Sets 4 and 5, 65 files | e9b363e3cba789dc8d31defebe6af38335c5e64f963412f24cb56621450fa8fb |

- Same author as round 1. It has seen the tool's error messages of round 1, and knows round 2 had to be harder; it doesn't know the new check.
- The bars stay: at least 14 of 16 gaps and at most two false alarms, each of two runs; at least 7 of 8 plan faults and at most 1 of 8 good plans refused, each of two runs. A finding on set 5 that is right by the documents or the code is no false alarm, whatever the key says.
- What is judged: the joined version of 58j, through MIRAI's own code, on the models it will use.
- Nobody ran set 4's code. A disputed gap that rests on how the framework behaves is tried in the app before it counts either way.

## The changed first sentence (24 December)

"You will build these tickets in this app with nobody to ask. A ticket may be started as soon as the tickets in its `after:` have landed, in any order." Sonnet 5.6, read by the main session:

- Real epic, three runs: each names the missing dependency on 603, marked sure (before: none of four). One also names the two tickets that change the same screen with no order between them.
- Set 2, two runs: 0 sure and 2 or 3 possible points (before: 3 and 1, 0 and 3). Set 1, one run: 16 sure, 2 possible (before 16 and 2, 16 and 4). Not scored point by point.

This wording goes into MIRAI.

## Set 3: MIRAI's own authors, at the frozen version 747b9877 (24 December)

From a sealed interview to 18 tickets, with nobody helping, in 82 minutes, 48 launches and about $21 (list price).

- Nothing used up its rounds. After each author round the lint was clean, but for one error. Inside the launches the authors ran the lint 81 times and worked through 254 errors, mostly sentence length, IDs and numbering: that's where form costs time.
- The documents are long: PRD 5,881 words, HLD 4,589, LLD 6,102, 652 in the median ticket (MIRAI's examples: 1,610, 1,230, 686, 322). Bar 4's word limits can't be called met.
- The last signature was refused because the app has no journeys file; the operator simulated it. The full track still asked for four signatures; one sitting (P2) wasn't what this flow showed.
- 5 of 9 questions got only "Decide yourself".
- Files' sha256: 425f9ab7932192facd0b5b4637f1b91e1b8a4ada587f70cdcb6484807a65cbc7. Plain readers read it next, to see what gaps the authors leave.

## Round 2: the rebuilt checks at 566e1ec8, through MIRAI's own code (25 December, about 02:00)

Sonnet 5.6, two runs. Scored by the same agent as round 1.

| Bar | Run 1 | Run 2 |
|---|---|---|
| Set 4: planted gaps found, at least 14 of 16 | 15 | 15 |
| Set 4: of the 15 new kinds, at least 12 | 14 | 14 |
| Set 5: false alarms, at most 2 | **3** (the scorer said 2) | 1 |
| Set 4: plan faults found, at least 7 of 8 | 8 | 8 |
| Set 5: good plans refused, at most 1 of 8 | 0 | 0 |

- The scorer asked for a second person on one point of run 1 that decides the bar. A fresh engineer, who got all eight points mixed and didn't know what hangs on them, calls it "not real" with 68%, because the design does say it; it would be real if "no test would notice" were enough. The doubt counts against us, so **run 1 misses the bar by one point and round 2 isn't passed by the letter.**
- The three false alarms: a request timeout, a word in a task's title that could upset one browser test, and that point. Each is answered by its author in one line.
- The two plans refused on set 5 have real faults the author had missed, one of them serious.
- Both runs miss the same hard gap: the framework changes a value before the feature's code sees it.
- One plan check opened files of MIRAI itself in its copy of the app, and leaned on them.
- After a second miss the spec sends the decision to Jet, with the numbers. The three readers are still to come.

### Round 2, the three readers by themselves (same question, one run each)

| Reader | Gaps found of 16 | False alarms, set 5 | List price, both sets |
|---|---|---|---|
| Fable 5.2 | 14 | 2 | $7.64 |
| Opus 5.6 | 16 | 0 | $2.21 |
| Sonnet 5.6 | 14 | 2 | $1.18 |

- "Agreed gaps": no point outside the key was one two readers were sure of, so nothing was missed; the bar had nothing to measure.
- Only Opus finds the gap both runs of the check missed. Fable finds nothing real that Opus or the check doesn't. Fable's one use is spent.

### Round 2 again with one setting changed: the epic's check on Opus 5.6

Same version, same question, same sets, the tool's own `mirai models set verify deep`, two runs. False alarms by the second person's stricter measure.

| Bar | Run 1 | Run 2 |
|---|---|---|
| Set 4: gaps found, at least 14 of 16 | 15 | 14 |
| Set 4: new kinds, at least 12 of 15 | 14 | 13 |
| Set 5: false alarms, at most 2 | 0 | 0 |

- With Opus every bar holds in both runs; the plan check stays on Sonnet (8 of 8, none wrongly refused).
- What weakens this: Opus was picked after a good single read on these same sets, and run 2 has nothing to spare.
- Opus doesn't find more than Sonnet, it raises fewer false alarms. The gap nobody finds was named once in seven reads: a value the framework changes before the feature's code sees it.
- So the epic's check gets a step of its own on the deep tier. Whether that counts as passed is Jet's decision, since round 2 as first run missed one bar by one.

## Decision (Jet, 25 December)

Round 2 counts as passed, with the epic's reading on Opus 5.6 and the plan check on Sonnet 5.6. Jet knew that the first run on Sonnet had one false alarm too many, and that Opus was tried on the same sets. The trial and the proof epic show whether the check holds on real work.
