# 58j: the random state test, for whoever goes on with it

State on 25 December 2026, code at 982946c9 (`unit/58j-state`, PR #275). Numbers: [test-results.md](test-results.md).
Rules and bar: [spec.md](spec.md).

## What it is

`test/state/` plays a small epic (SEQ-1 with SEQ-2 to SEQ-5) and a lone ticket (SEQ-6) through the real commands, queue,
steps, store and git. Only the agents, Docker, the host and you are played. Each seed picks the answers ("launch ok",
"the process dies at write 7", "you reject the plan", "main moves"), and after every step `sequence.js` checks the rules.
The same seed always gives the same sequence. It can't see what a real agent, Docker or GitHub would do.

| File | What |
|---|---|
| `sequence.js` | the played person, the odds and the rules (`breaks(...)`) |
| `world.js` | the played agents, tests and host around the real steps |
| `fast.js`, `objects.js`, `git-helper.js` | the clock, the crash points and faster git |
| `run.js` | many seeds in parallel; makes a broken one short |
| `fixed.json`, `fixed.js` | 40 faults as short sequences, each with the commit that still had it |
| `known.js` | what is open on purpose (only F315) |
| `old-faults.js` | is the test strong enough? 11 old faults, on the code before their fix |

## Running it

```
node test/state/run.js 37 --show                    one seed, every line
node test/state/run.js 37 --only '<list>' --show    one short sequence from a log
node test/state/fixed.js                            all 40 on today's code: "fine"
node test/state/fixed.js --before                   all 40 on the code before their fix: "shows it"
```

- **Long run, 5,000 seeds on GitHub (about 25 minutes):** in `.github/workflows/sequences.yml` set the ten numbers after
  `run/long` to seeds nobody has used (next: 40001, 40501, … 44501), commit, then
  `git push -f origin HEAD:refs/heads/run/long`. A pull request plays seeds 1 to 1500 and the fixed list.
- **Old faults (11 jobs, by hand):** `git push -f origin HEAD:refs/heads/run/old-faults`.
- **Mac-only tests of what changed, one file at a time:** `node scripts/mac-tests.mjs --changed <commit>` (`--list` shows them).
- On the Mac no long random runs while something else is running.

## Reading a result

```
gh run list -b run/long -L 1                        the run's id
gh run view <run id> --json jobs -q '.jobs[]|[.databaseId,.name,.conclusion]|@tsv'
gh api repos/jetmirhaxhisefa/mirai/actions/jobs/<job id>/logs > job.txt
```

1. At the end of `job.txt`: "N sequences in …; M broke a rule", then each kind with its seeds. Check that N is 500: a job that hit
   its time limit played fewer.
2. The first seed of each kind is printed in full: `seed 32857: <kind>`, then "the shortest sequence that still breaks it: [[…]]",
   then the trace up to `BROKEN`, then the records.
3. Give that list to `--only`. It must break the same way here. Then read the trace backwards from `BROKEN`: what did MIRAI
   read, and which record was it?
4. Ask first whether the rule or MIRAI is wrong: 607, 10532, 12045 and 15007 were the test's own.
5. Fix the cause, add a test that fails without the fix, and add the sequence to `fixed.json` with `before` = the last commit that
   had it. Then run both `fixed.js` lines.

## Rules that are easily made too lenient

Every one of these was too loose once and hid real faults (two reviews, 25 December).

- **"The same stop again" after a retry** needs a launch between. That some step ran isn't enough. A played failure excuses only the
  stop that this failure makes (`FAILS`).
- **A passing problem** counts per step, cause and attempt, like `used` in `src/run/again.js`, never once per ticket. Only a launch of
  the same step is its second try.
- **While the epic is blocked,** only its tickets with no branch may wait. Don't skip the whole check.
- **A review or QA counts as run** once its record is in the store, not when the agent answered.
- **The launch limit** comes from the spec's A.1. Don't raise it because a seed goes over it.
- **`build-moved` is always MIRAI's fault here:** nobody else moves those branches.
- **Don't change the played person** so that a fault can't happen, and don't drop a fixed sequence without a written reason.
- **Numbers:** only unseen seeds count, each number with the rules it belongs to. Seeds just fixed are not a clean result.
- **After making a rule stricter,** play used seeds first, so a false alarm doesn't spoil the unseen ones.
- **A unit test with a hand-made park proves little:** T4's new plan after a failed conflict attempt never worked, and such a test hid it.
  Use `test/helpers/new-plan-cause.js` on a real step's result.

## The result of seeds 35001 to 40000 (on 982946c9)

**0 of 5,000 broken, and F315 didn't come up. The bar, 5,000 unseen seeds clean, is met on this code.** GitHub run 51739632966, ten
jobs of 500, none cut short. The number belongs to 982946c9: after a change in src/, registry/ or test/ it has to be played again,
on unseen seeds (next: 40001).

**32857, the one fault of the run before (30001 to 35000 on 48e15c85), is fixed in 133ae358.** Main conflicts with the epic, you merge
it by hand, and `mirai epic sync --accept` dies. A build said rightly that your accept is missing (`epic-blocked`); a new plan said that
the epic has a commit MIRAI can't account for. The check was only in the build's path. Both now call `refuseForeign`
(`src/epic/branch.js`). Its test is in `test/run/sync.test.js`, its sequence the 40th in `fixed.json`.

## Open

- **F315, on purpose until after the proof:** main merged by hand twice before one accept is refused for good. The way out is in
  [findings.md](../30-pilot/findings.md). It looks close to 32857, but the cause is another: here two merges, there one.
- **F319, after the proof:** the land (`src/run/land.js:139`) has its own copy of the "can't account for" message, without the check for
  your missing accept. Read in the code, not played.
- **Three processes that die one after another while clearing the same lock** leave it for `mirai doctor --fix`, and so does a breaker
  that names another machine. On purpose.
- **`old-faults` on 982946c9: 8 of 11 found** (GitHub run 51746589487), so A.10's "at least 8 of 11" holds. F274 wasn't found in 400
  sequences. F284 and F288 have no result: their jobs hit the 40-minute limit, which is why the run shows as cancelled.
- **The macOS job** in ci.yml runs only once the pull request is no longer a draft.
- **`run/long`, `run/old-faults` and the two workflows** go when the unit is done, unless the owner keeps them.
- **Where I'd look next:** other places that answer the same question in two files, as `branch.js` and `tip.js` did and `land.js` still does (F319); and values the queue
  remembers for a whole run (`flowOfEpic` in `src/run/queue.js` still keeps its first answer; harmless now, as only the epic's kind counts).
