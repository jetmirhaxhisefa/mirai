# Reviewing, merging and sending back from MIRAI (units 29d, 46, 48)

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

- **Files:** each changed code file (over `gate.code_paths`) with its row in the plan's Code map. A file the plan doesn't name, or one it only reads, is flagged.
- **Tests:** the build's levels and checks, and the baseline's known failures.
- **Test-first** (unit 23, [tdd.md](tdd.md)): the plan's rows by kind (red, characterization, after), the red commit MIRAI confirmed, and each red row's assertion message from its red check; and each existing test the plan declares it changes (`test-change`), whose diff `--diff` shows.
- **Review:** Rex's last review, its model and minutes, and the files it read (while its launch is among the last 50 MIRAI keeps); a review that read only its input says so. Code changed after the review is named.
- **The head:** the MR's head on the host. When it isn't what MIRAI pushed, someone pushed after MIRAI, and the packet says so.
- **CI:** the host's checks on the head (GitHub's check runs and statuses, GitLab's pipeline): none, pending, passed or failed.
- **Unnecessary code** and **Test scope** (unit 48): Rex's findings on code with no reason to be there and on tests at the wrong scope, each its own block, one finding per line with its kind, file and line (`no file` when Rex named none), and your mark once you've made it. They're never blocking ([agents.md](agents.md), "Rex: unnecessary code and test scope"). `--json` gives every follow-up as a finding: `id`, `fingerprint`, `category`, `kind` (for these two), `file`, `line`, `claim`, and your `mark` once there is one.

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

## Your review time (unit 48)

MIRAI times your review in `mirai review-mr`, in your terminal: from the moment the screen opens to your decision (merge, send back, later) or `q`. A gap between two keys longer than `review.idle_minutes` (default 5, [config.md](config.md)) is idle: it's left out whole, so a coffee break in the middle doesn't count. Each session is one `review_time` line in the journal (MIRAI's): the ticket, the MR's number, the head you reviewed, the active seconds, the idle seconds left out, the keys you pressed, and how the session ended. Sessions add up until the merge.

`mirai report` shows each ticket's review time, and `mirai report --m1` each merged MR's ([report.md](report.md)). A review on the host isn't timed, and neither is one from before unit 48: that ticket's review time is incomplete, never 0 minutes.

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
