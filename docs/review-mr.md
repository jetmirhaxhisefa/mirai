# Reviewing, merging and sending back from MIRAI (units 29d, 46, 48, 53, 55, 56d)

```
mirai review-mr SAMPLE-4          # the MR on one screen; in a terminal, your marks, then: [m]erge [s]end back [l]ater [q]uit
mirai review-mr SAMPLE-4 --diff   # and the whole diff of the code
mirai merge SAMPLE-4              # the decision without the packet
mirai send-back SAMPLE-4          # send it back with findings, without the packet (unit 46)
```

`/mirai review-mr SAMPLE-4` works in your session too; it only shows, and names the terminal command. **The merge is yours:** a real terminal and the ticket key typed, like `approve`; `/mirai merge` answers with the command to type. So is a send-back: `/mirai send-back` answers with `mirai send-back <ticket>`. Reviewing and merging on GitHub or GitLab stays a choice; MIRAI notices a host merge at the ticket's next `ship` or `run`.

## The packet

```
SAMPLE-4 · MR #4 open · proofs valid at its head b6c798e · CI: none (local-only)
Files      1 code file changed, all in the plan's Code map
  backend/tests/Feature/TaskApiTest.php: change
Tests      lint pass, unit pass, frontend pass, e2e pass · the baseline knows test_known_failure_seed (failing), …
Review 1   PASS, by claude-sonnet-5-5, 0.16 min, read 3 files (input: index.json, input: review.diff, input: plan.md), 1 search · 0 blocking findings, 0 follow-ups
  Rex read only its input (the diff and the plan), no file of the project
Merge      the host can merge it · M1 if you merge now: as is
Diff       +41 −0 in 1 file (mirai review-mr SAMPLE-4 --diff for all of it)
```

- **Files:** each changed code file (over `gate.code_paths`) with its row in the plan's Code map. A file the plan doesn't name, or one it only reads, is flagged. On a ticket whose plan has an `e2e` row, a file under `[testing] e2e_paths` that Ivy's e2e step committed is listed as "Ivy's e2e test", not flagged (unit 56, F107). The ticket's MR uses the same check for its "Beyond the plan" list.
- **Tests:** the build's levels and checks, and the baseline's known failures.
- **Test-first** (unit 23, [tdd.md](tdd.md)): the plan's rows by kind (red, characterization, after), the red commit MIRAI confirmed, and each red row's assertion message from its red check; and each existing test the plan declares it changes (`test-change`), whose diff `--diff` shows.
- **Review:** Rex's last review, its model and minutes, and the files it read (while MIRAI keeps its launch's transcript: `retention.days`); a review that read only its input says so. Code changed after the review is named.
- **What Rex didn't read** (unit 55): every review gets each changed text file whole (not only its hunks) and the existing tests of the changed code (tests in the diff, tests named for a changed file such as `FooTest.php` or `foo.test.ts`, tests that mention a changed file's name or route: at most 20). After the review MIRAI compares the changed files with what Rex read; an unread one gets one short follow-up launch ("read these; any blocking finding?"). A file still unread is shown as `Rex didn't read: <files>`, here, in the merge block and in the epic MR. It never blocks a merge or a land by itself: read those files yourself before you merge. A changed file too large for the review's input is named in the review record (`not_given`) and Rex reads it in the checkout.
- **The head:** the MR's head on the host. When it isn't what MIRAI pushed, someone pushed after MIRAI, and the packet says so, with the two ways on (unit 57, F193): merge it on the host as an edited ticket (your next MIRAI command asks why), or `mirai send-back <ticket>`. `mirai merge` and `review-mr` refuse it with the same two.
- **CI:** the host's checks on the head (GitHub's check runs and statuses, GitLab's pipeline): none, pending, passed or failed.
- **Unnecessary code** and **Test scope** (unit 48): Rex's findings on code with no reason to be there and on tests at the wrong scope, each its own block, one finding per line with its kind, file and line (`no file` when Rex named none), and your mark once you've made it. They're never blocking ([agents.md](agents.md), "Rex: unnecessary code and test scope"). `--json` gives every follow-up as a finding: `id`, `fingerprint`, `category`, `kind` (for these two), `file`, `line`, `claim`, and your `mark` once there is one.

- **An automatic plan approval** (unit 55): when MIRAI approved the plan under its developer's standing opt-in, the packet, the merge block and the ticket's MR say "plan approved automatically for its developer (standing opt-in of <date>, key k-…) at <time>: no one read this plan"; the epic MR marks the row `(plan: auto)`. See [autonomous.md](autonomous.md).
- **Nothing seen failing first** (unit 55, F104): a built ticket whose plan had no `red` row says "nothing in this plan is seen failing first: its tests lock in behaviour that may already exist (F104); check that the ticket isn't already built", with the rows counted.

## Your marks on unnecessary code and test scope (unit 48)

In your terminal, before the decision, MIRAI asks you to mark each of those findings you haven't marked yet, with one key and no Enter:

```
Unnecessary code (the reviewer's, never blocking: yours to judge)
  F3 unused  backend/app/Support/Slugs.php:12  slugHistory() is never called
  F4 outside-plan  backend/app/Models/Team.php:40  a change the plan doesn't name
Test scope (the reviewer's, never blocking: yours to judge)
  F5 level-too-high  frontend/e2e/slug.spec.ts:8  an end-to-end test of one function's logic

mark each of the reviewer's findings on unnecessary code and test scope: [a]gree  [d]isagree  [s]kip  ([q]uit)
  F3 unused  backend/app/Support/Slugs.php:12  slugHistory() is never called  a
  F4 outside-plan  backend/app/Models/Team.php:40  a change the plan doesn't name  d
  F5 level-too-high  frontend/e2e/slug.spec.ts:8  an end-to-end test of one function's logic  s
send back with the 1 you agreed with? [y/N] y
```

- **`a`** agree, **`d`** disagree, **`s`** skip (it's asked again next time), **`q`** leaves the screen (the marks so far are signed, below).
- **The offer:** when you agreed with any, MIRAI asks `send back with the N you agreed with? [y/N]`. On `y`, it's the send-back screen below with those findings already in it, as your findings: each keeps Rex's id and kind (`source: reviewer`). You can add your own and tick the host's comments, as in any send-back. Then the fix round, Rex again, and the MR updated. Rex alone never sends anything back.
- **On `N`** (or when you agreed with none), the usual decision follows, one key too: `m` merge, `s` send back, `l` later, `q` quit.
- **When your marks are signed:** with your decision's own confirmation, so they cost no extra prompt on a merge or a send-back. Later and `q` sign nothing else, so they ask for one confirmation for the marks alone (`type SAMPLE-4 to confirm`, or your passphrase). So does a send-back you abandon before signing it (the offer's or the decision's): your marks are then signed on their own, with `sent_back: false`. Refuse that confirmation too, and MIRAI tells you your marks weren't kept.
- **What's logged:** one signed `finding_mark` line per mark: the finding's id and fingerprint, its category and kind, `agree` or `disagree`, the review and its round, and `sent_back` (true for the ones that went into the send-back). A mark shows in the packet next time (`[you: agree]`) and isn't asked again.
- One key (the marks, the offer and the decision) works in a real terminal; with piped input each key is one line. From your session, `/mirai review-mr` shows the blocks and asks nothing.

## A judged ticket: your verdicts and your minutes (unit 56d)

On a ticket marked with `mirai judge` ([judge.md](judge.md)), the screen asks two more things in your
terminal.

**Your verdicts.** After the marks above, every blocking finding Rex raised, in every round, is
listed and asked `r`eal or `f`alse, with no default: Enter and any other key are ignored.

```
a judged ticket: mark each of the reviewer's 2 blocking findings (every round): [r]eal  [f]alse
  R1 B1 correctness  backend/app/Models/Team.php:40  the rename drops the members  r
  R2 B3 tests  backend/tests/Feature/TeamTest.php:12  no test for another user's team  f
```

Each answer is one signed `finding_verdict` line (the finding's id and fingerprint, the review and
its round, its category, `real` or `false`), signed with your decision's own confirmation, as your
marks are. A finding with a verdict isn't asked again. M5 counts a `false` as a false alarm
([metrics.md](metrics.md)).

**Your minutes.** Right after the merge (`m`, or `mirai merge`), MIRAI asks your hands-on minutes on
the ticket, with its estimate beside it; an epic's merge asks for each judged ticket. The answer
can't be skipped: an empty one is asked again, and Ctrl-C leaves the merge made and the question for
your next MIRAI command. When M1 says the ticket was edited or handed back, it then asks the reason:
a code (`wrong-code`, `missing-part`, `tests`, `style`, `conflict`, `other`) and one line.

## Your review time (unit 48)

MIRAI times your review in `mirai review-mr`, in your terminal: from the moment the screen opens to your decision (merge, send back, later) or `q`. A gap between two keys longer than `review.idle_minutes` (default 5, [config.md](config.md)) is idle: it's left out whole, so a coffee break in the middle doesn't count. Each session is one `review_time` line in the journal (MIRAI's): the ticket, the MR's number, the head you reviewed, the active seconds, the idle seconds left out, the keys you pressed, and how the session ended. Sessions add up until the merge.

Since unit 56 the same clock runs in an epic's review (`mirai review-mr <E>`) and a landed ticket's; an epic's sessions count for the epic MR. `mirai metrics` shows each MR's review time, and `mirai metrics --m1` each merged MR's ([metrics.md](metrics.md)). A review on the host isn't timed, and neither is one from before unit 48: that ticket's review time is incomplete, never 0 minutes.

## `mirai merge`

It refuses, before anything changes, unless:
- the MR is open, and its head is what MIRAI pushed (what you reviewed);
- the proofs are valid at that head;
- the host can merge it, and CI isn't failing or pending.

Then: your decision is signed (an `approval` of kind `merge` in the journal), the host merges with a **merge commit pinned to that head** (GitHub's and GitLab's own `sha` check: a push after your review makes the host refuse, and nothing is merged), MIRAI records the merge (the ticket is `done`), deletes the branch on the host (the MR keeps its commits), and switches you to the integration branch, fast-forwarded. With uncommitted changes in your work tree, your checkout is left as it is, and MIRAI says so. The local ticket branch stays for `mirai clean` (unit 69).

## Send back (unit 46)

Answer `s` at the review, or run `mirai send-back SAMPLE-4` in your terminal (the inbox opens the same screen). The ticket must be built: its MR open, with MIRAI's last push as its head, and your work tree clean.

```
your findings, one at a time (what's wrong; an empty line ends):
finding 1: the task list loses its order after an edit
  file (optional, Enter to skip): backend/app/Http/Controllers/TaskController.php
  line (optional): 42
finding 2:

the merge request's open comments (someone else's words; a ticked one goes to the fix as theirs, marked from the host):
  [1] alice backend/app/Models/Task.php:17: "please keep the old scope name"
  [2] bob: "nice work"
tick the ones that become findings (numbers, like 1,3; Enter for none): 1

sending SAMPLE-4 back with 2 finding(s):
  Y-1 (yours) backend/app/Http/Controllers/TaskController.php:42: the task list loses its order after an edit
  H-1 (from the host, alice's words; picked by you) backend/app/Models/Task.php:17: "please keep the old scope name"
then: in-progress with one fix round granted; Kai (mirai-developer) fixes them, Rex (mirai-reviewer) reviews again, MIRAI pushes and updates the merge request
note (one line, required: why it goes back): order and the scope name
type SAMPLE-4 to confirm: SAMPLE-4
```

- **Your findings** (`Y-1`, `Y-2`, …): one line each; file and line are optional.
- **The host's comments:** the MR's open ones only: on GitHub, the first comment of each unresolved review thread and the conversation's comments that aren't hidden; on GitLab, the first note of each unresolved discussion, never a system note. MIRAI reads them with `gh api graphql` or `glab api` (with glab's own config folder, `GLAB_CONFIG_DIR`, as every GitLab call). Each is shown escaped (a control or bidi character can't reach your terminal), with its author and line. A comment you tick becomes a finding (`H-1`, …) marked `source: host` with its author: the words stay the commenter's, never signed as yours; your signature says you picked it. A comment you don't tick goes nowhere. A host MIRAI can't read is a note: your own findings still go.
- **What's signed:** your move `built → in-progress` with your note (the status line, signed), and a `ticket_sent_back` line: the findings' ids, the ticked comments' ids and authors (never their text), and the seq of your move. One fix round is granted, its proof that move.
- **Then, at once** (as `mirai run`): Kai's fix round gets the findings as `findings.json`, in the format of a review's findings with each one's `source` (and `author`); he fixes each and can't dispute them (you decided). Then Rex reviews again, MIRAI records the proofs, pushes, and updates the MR; the ticket is built again. A stop on the way (a usage limit, a park) is the run's stop: `mirai run SAMPLE-4` goes on from there.

The findings are kept in the store as `tickets/<KEY>/sent-back-<n>.json`. The reviewer's findings you agreed with (unit 48, above) go back the same way, each keeping Rex's id and kind (`source: reviewer`); `ticket_sent_back` lists them in `reviewer`.

## A ticket MIRAI landed in its epic branch (unit 53)

In an epic with `branches: epic`, MIRAI merges each proven ticket into the epic branch itself ([run.md](run.md), "The land"). Your review of each one comes after, and the inbox lists every landed ticket you haven't reviewed yet. `mirai review-mr <ticket>` shows the packet as above, plus one line:

```
landed in epic/BKT-50 by MIRAI at 03:12 (machine key k-…), merge 4f1a2c9
```

In your terminal the decision is `[o]k  [s]end back  [l]ater`:

- **`o`**: your typed key, then a signed `ticket_reviewed` journal line with the landed head and your review time.
- **`s`**: a send-back, as above, but as a **fix round on top**. The landed MR stays merged. MIRAI makes a new branch `<ticket branch>-fix-<n>` from the **latest** epic tip, with its own signed record and its records in `.mirai/records/<ticket>/fix-<n>/`. One fix round is granted with your findings; then the checks, Rex, Ivy on the ticket's ACs; an MR titled "BKT-52 fix 1: <your note>" to the epic branch; and the land. The original MR gets a comment linking the fix MR. The epic branch's history is only added to, never rewritten. The ticket keeps its ACs, plan, rounds and history; no new ticket or approval is needed.
- **`l`**: nothing changes.

Send back is refused once the epic is merged: "BKT-52 is done (epic/BKT-50 is merged into mirai/pilot): a change now is a new ticket". A landed ticket isn't merged on its own: the epic merges as one (below).

## An epic: one MR, yours (unit 53)

MIRAI opens the epic's MR (the epic branch into the integration branch) after the first land, and updates it after each land, sync and fix. Its title counts the landed tickets ("BKT-50: German public holidays (3 of 5 tickets)"). Its body has one row per landed ticket (its MR, the landed head, the three proofs verified at that head, QA's criteria counts, whether you reviewed it, its fix rounds), then "Protected paths changed", the sync merges, and the tickets not landed yet with their state. It's a draft on the host (a GitHub draft PR, GitLab's `Draft:`) until every ticket is landed or dropped, then ready.

```
mirai review-mr BKT-50     # the epic's packet; in a terminal: [m]erge  [l]ater
mirai merge BKT-50         # the decision without the packet
```

**The packet:** a sync first, if the integration branch moved ([run.md](run.md), "The epic sync"); the epic chain (every commit accounted for, or the foreign ones); each ticket's row (its state, the landed head and machine key, its proofs, whether you reviewed it, its fix rounds); the tickets you haven't reviewed; the host's state, mergeable or not, and CI.

**Refused**, before your key is asked, naming why:

- the epic chain has a foreign commit (a commit pushed by hand, say);
- a ticket is neither landed nor dropped: an epic merges only once every ticket is in. To ship part of an epic, drop or move the rest;
- the integration branch has commits the epic branch doesn't (a sync pending), or they don't merge cleanly;
- the epic MR isn't open, its head isn't the epic tip, or the host can't merge it;
- CI failed or is still running;
- the epic tip is a sync no ticket's checks ran on, and neither CI nor MIRAI's checks passed on it. `mirai review-mr <EPIC>` runs the checks on that tip once (every test level, judged against the integration branch's baseline, as a gate is), with a machine-signed `epic_checked` line; it needs a clean work tree.

**Tickets you haven't reviewed** don't block the merge. The packet lists them, and the merge asks you to type their count ("2 ticket(s) you haven't reviewed (BKT-52, BKT-53): type their number to merge them anyway"). Skipping a review is then a choice, not an accident.

**The merge**, after your typed key: your signed `approval` of kind `epic-merge` (over the epic tip and every landed ticket's head); the host merge pinned to the epic tip, with a merge commit; one `mr_merged` line per landed ticket with `target: 'integration'`, so each is `done`; the epic `done`; the epic branch deleted on the host; your checkout on the integration branch, fast-forwarded (as `mirai merge` does). **Only you merge an epic**: no code path merges one without your typed key.

## mirai-verify before the merge (unit 54)

The packet has one more line: `mirai-verify: <the host's state> · here: <your local result>`.
Before the merge, `review-mr` and `merge` run the CI check on the MR's head here and read the host's
result; a red on either side refuses the merge, a host error leaves the decision to your local
result (docs/ci.md, "Before every merge"). A host that merges without merge commits (GitHub's
"Allow merge commits" off, GitLab's fast-forward or rebase merge method, or squash forced) is refused
before your key is asked: "MIRAI merges with merge commits: <the setting>".

## MIRAI's own MRs: `--key`, `--update`, `--ci` (unit 54)

`mirai review-mr --key <number>` (or `--update`, `--ci`) reviews an MR MIRAI opened for itself: a
key MR (`mirai key publish` or `revoke`), an update MR (`mirai init --refresh`) or a CI MR
(`mirai ci setup`). It runs the same check, refuses an MR of another kind, and lists what changes.
For a key MR it shows each new key's label and fingerprint and asks, for each, whether it matches
what its owner reads you from `mirai key show` by another channel; an "n" merges nothing. Then you
type the MR's number, and MIRAI merges it with a merge commit pinned to the head it checked. From
your session it only shows, and names the terminal command.
