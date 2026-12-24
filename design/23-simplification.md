# Is MIRAI over-engineered? Report and plan

For Jet, 24 December 2026. Eight agents on three models looked at MIRAI: six from different angles, one (Fable) brought it together, one argued against the result. I checked the claims the plan rests on, and changed the plan where the objections were right.

**Decided by Jet, 24 December 2026: follow this plan.** Two conditions: the MVP isn't finished until 19 tickets were built very autonomously and with good quality, and the safety MIRAI has stays intact.

## The answer

**Yes, in four places. Not in its core.** Don't rewrite it. Don't build 58j as approved. Remove what gets in the way of an epic first, prove it with your 19-ticket epic, then delete the rest.

**How thin the evidence is:** one epic on a small app, tickets written by our own script, and an agent playing you. Savings are estimates until the proof epic.

| Too much | What we measured in the rehearsal |
|---|---|
| **It stops and asks you** | 44 stops for 17 landed tickets. Only 9 were real problems; 24 came from MIRAI's own bugs or rules. 13 of those 24 are already fixed in 58i |
| **It tests the same code again** | Half of the active time was scripts, not agents. A separate container for every new test: about 2 hours |
| **It keeps re-proving its own safety** | The red team: 9,600 lines, about 50 minutes, outdated after each of the last 11 updates |
| **It's built for users you don't have yet** | 69 command files, of which the rehearsal used 16; GitLab, team hand-over, Cursor and Codex |

**Why it happened:** we answered every problem with a new rule, check or stop, and removed almost nothing (206,000 lines added in six weeks, 13,000 removed). And we never measured what counts for you: how often you have to step in.

**What works and stays:** agents in a closed environment without keys or network. MIRAI running the tests itself. One good code review (it found a real security hole). QA in the running app (it found faults in 6 tickets that review had passed). Your signature on high-risk plans and on the merge.

## Where quality comes from

Three things found almost all real mistakes: **someone reading the plan (7), QA in the running app (6 tickets), and the code review (4).** Most serious mistakes were in the plan: a screen nobody can open, a permission nobody has. The plan lint, the document trace and the second review found none. So good plans are the best investment, as you said.

## The plan

### Part 1: get to the proof epic (my estimate: 5 to 7 days)

| Step | What | How we know |
|---|---|---|
| **1. Reliable state** | A ticket stores where to continue and which attempt a result belongs to. Today MIRAI guesses, which caused most of this week's bugs. One place that uploads branches | An automatic test plays thousands of random stops, crashes, retries and rejections. This comes first, because everything automatic depends on it |
| **2. Fewer stops** | One approval instead of two. The list of screens stops being protected. Passing problems (a host error, a moved branch, a typo in a test reference) are retried by MIRAI. A new plan gets new attempts | Every kind of stop is listed: MIRAI solves it, or you see it |
| **3. Good plans** | Tickets say what they need and who makes it; gaps are found before you approve the epic, in one sitting. The planner sees the code that already landed. A fresh agent checks each plan; a plan that fails twice is set aside, never built | The three-model check with hidden gaps, as you approved |
| **4. The proof** | A new 19-ticket epic, no help. At least 17 land without a manual step | **If it fails the first time, we don't add more.** We run the same six tickets on MIRAI and on a very thin version, and compare |

### Part 2: after the proof

| Step | What | Estimate |
|---|---|---|
| **5. Release, then BKT-60** | One last full red team, one update, then your epic | 1 day plus the epic |
| **6. Stop repeating** | Tests once per level, no second full run on the same code, fewer reviewers on high-risk tickets | 2 days, saves about a quarter of the active time |
| **7. A short safety check** | About 10 minutes instead of 50, only for a new Claude Code version. It replaces the red team only if it notices every wall we break on purpose | 2 days |
| **8. Delete** | What steps 6 and 7 replace, old test scripts, unused features | 2 days, roughly 13,000 lines of code and 25,000 of tests |

Steps 6 to 8 come after the proof on purpose: they save time and maintenance, but they don't answer whether an epic finishes by itself. Changing them just before the proof would only blur the result.

## What it should look like for you

| | Rehearsal | Target |
|---|---|---|
| Tickets that needed someone, besides your own approvals | 15 of 17 | at most 2 of 19 |
| Signatures per epic | about 100 | about 10 |
| Agent launches per landed ticket | almost 14 (a clean one: 6) | 8 to 10 |
| Commands you need | 16 used | about 6: set up, plan, tickets, run, inbox, status |
| Safety test | about 50 minutes, every update | about 10 minutes, new Claude Code versions only |

**What still waits for you:** high-risk plans; new packages and install scripts; anything that deletes data; changes to sign-in or secrets that the ticket doesn't name; a choice that is costly or hard to undo; a ticket out of attempts; the merge.

## What stays safe

- Part 1 changes no wall: no network or keys for agents, no commits or pushes by them, rules read only from the main branch, the secret scan, and your signatures on high-risk plans and the merge.
- The full red team stays until the short check has noticed every wall we break on purpose, one by one, and a full run beside it found nothing more. If it misses one, the full run stays.
- A stop that protects something is only removed when this report's list of stops names what covers it now.
- Quality in the proof epic is checked, not assumed: an independent agent reads every landed ticket against its criteria, and QA runs in the real app. One wrong ticket landed fails the proof.

## What changes in 58j

The goal and your three answers stay. 9 of its 17 parts stay as they are, 6 get simpler (above all: one question in the plan check instead of scripts for six web frameworks), and 2 go. Steps 1 and 2 above come in front of it. 58k is dropped.

## Rules so it doesn't grow back

1. Every unit says which number it improves: manual steps per epic, or minutes per ticket.
2. One in, one out: a new stop, command, state or setting replaces an old one.
3. Every check counts what it catches. Nothing real in two epics, and it goes.

4. Work on team hand-over, GitLab, Cursor and Codex waits until BKT-60 is done. More than one developer on Thudos stays planned for after that.

## The strongest argument against this plan

It still adds a plan check and new fields to a very large system, the same way it got too big. A much thinner MIRAI might get there sooner. I don't think so: the only comparable tool that runs a whole queue is even larger, and MIRAI has already paid for its hard lessons. But nobody has measured it. That's why step 4 has a stop and a comparison, instead of another round of fixes.

## Known open risk

MIRAI can't use Claude Code 2.1.354 or newer yet (F271). It works on the version it has pinned, but this has to be fixed with step 5 or 7.
