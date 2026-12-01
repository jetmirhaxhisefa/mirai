# Unparking a ticket

A ticket parks (`blocked`, with a reason) when MIRAI can't go on without you: its rounds are used, the same problem came back, the developer disputes a review finding, a run changed files it may not, and so on ([loop-rules.md](loop-rules.md)). A park is never a dead end: `mirai unpark` asks you what only you can decide, then you choose what happens next. It runs in your terminal only, signed with your key, with the ticket's key typed back ([signing.md](signing.md)).

## `mirai unpark <ticket>`

1. **The park.** Its reason, the parking note, the rounds used and the re-plans used.
2. **What's open, sorted.** MIRAI lists the open items: the review's open findings (the ones the developer disputes, or the last review's blocking findings you haven't accepted), the failing checks of the last step, and the plan's `(open)` lines. A script sorts them, never a model:
   - **just fix it**: a failing test, a finding nobody disputed. They're listed; nothing is asked.
   - **needs you**: a disputed finding, a finding whose fix changes what the ticket or the plan says (its category is about scope, or it cites an ADR), a plan question.
3. **The interview,** one question per "needs you" item, in the interview format: the item, four lettered options, MIRAI's guess and its reason. Enter takes the guess.
   - **A: your answer.** You type it. It becomes a finding the developer must apply in his next fix round, as your words, signed.
   - **B: the reviewer is wrong.** The finding is dismissed and logged as the reviewer's false positive (as `--accept` does).
   - **C: not a decision, just fix it.** The finding stands; the developer fixes it.
   - **D: leave it open and accept it.** The finding is accepted as it is, and logged.

   A park with nothing to ask (budget, environment, a rebase conflict, a scope stop) goes straight to the choice.
4. **The dispute cause,** for a `disputed`, `cap`, `repeat` or `bad-verdict` park with a review finding still open: MIRAI proposes one of `reviewer-wrong`, `valid-not-fixed`, `fix-broke-other`, `new-finding-untouched-code`, `spec-unclear`, `scope-or-style`, `other` from the findings' history; Enter accepts it, or type another. For each open finding you then say whether a test could have decided it (y/n) and name the document at fault, if one was (its path and section; Enter for none). Other parks ask nothing extra.
5. **The choice,** with MIRAI's suggestion:
   - **A: re-plan.** Back to `ready-for-dev`; the next plan reads your note and your answers. Once per ticket, whatever the reason (a rejected plan or the loop guard's re-plan count too): a second one is refused with "drop or retry". A loop-guard park gets the ticket's normal rounds for the new plan.
   - **B: retry.** Back to work. A park by the loop guard (`cap`, `repeat`, `no-progress`, `budget`) gets rounds: MIRAI suggests **1** when every question got a clear answer and none changes scope, else the ticket's normal rounds (2, or 3 for high risk, `[loop]`); you confirm with Enter or type 1 to 10. When every review finding you were asked about was dismissed, the ticket goes back to review instead. A `bad-plan` or `adr-conflict` park's retry is a new plan. A QA park of reviewed code (`qa-blocked`, or QA's own `environment` or `bad-verdict`, unit 50) goes back to `in-review`, where QA runs again, with no round used ([qa.md](qa.md)).
   - **C: drop.** `blocked → dropped`, your note kept.

   MIRAI suggests re-plan when an answer changes an AC or the plan (and the re-plan isn't used), retry otherwise. You type the letter: there is no default, and no choice cancels with nothing written.
6. **Your note,** one line, required; then, optionally, where a decision you were asked here belonged earlier (a document path, or `plan`).

## The flags, for scripts

| Flag | What it does |
|---|---|
| `--retry` | Back to work as it is. A loop-guard park gets the ticket's normal rounds. A disputed park: every open dispute stands. |
| `--rounds <n>` | With `--retry` on a loop-guard park: grant `n` rounds, 1 to 10. |
| `--replan` | Back to `ready-for-dev` for a new plan; refused after the ticket's one re-plan. |
| `--drop` | Drop the ticket. |
| `--accept <finding-id>[,…]` | A disputed park: the reviewer is wrong about these findings; any other dispute stands. |
| `--accept-deps` | A `deps-review` park: accept exactly the package change MIRAI showed (unit 30b). |
| `--note <text>` | Your note, instead of the prompt. |

The flags skip the interview. Without a flag or a typed choice, `mirai unpark` is refused. A park's command in `mirai run` and `mirai show` names the flag that moves it on.

## What it logs

Every unpark writes one signed **`park_ruling`** line to the journal: the ticket, the park's seq, its reason, your choice, the rounds granted, your note, MIRAI's suggestion and whether you took it, and for the parks above the dispute cause (the proposal, what you kept, and per open finding its first round, whether its cited lines changed since round 1, your ruling, whether a test could have decided it, the document at fault). Each interview question is a **`park_question`** line (its decision type, the finding it came from, the rounds used, and `repeat_of` when the same finding was asked before) and your answer a signed **`park_answer`** line. `mirai report` counts your rulings by choice, the dispute causes, and the questions by type and answer ([report.md](report.md)).

The answers the developer must apply are kept in the store, `<store>/tickets/<ticket>/owner-answers.json`; the findings you dismissed or left open join `accepted-findings.json`, so no fix round sends them again.
