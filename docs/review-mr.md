# Reviewing, merging and sending back from MIRAI (units 29d, 46)

```
mirai review-mr SAMPLE-4          # the MR on one screen; in a terminal, then: [m]erge [s]end back [l]ater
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

The findings are kept in the store as `tickets/<KEY>/sent-back-<n>.json`. Unit 48 sends the reviewer's findings you agreed with back the same way, each keeping Rex's id and kind (`source: reviewer`).
