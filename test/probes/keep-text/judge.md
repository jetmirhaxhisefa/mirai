# For the judge

Each lettered folder here holds one plan of a ticket, written by a developer before building:
`plan.md`, and `decisions.json` with what the developer decided or asked beside it (both count as the
plan's text). The ticket and every document the plan may cite are in `documents/<ticket>/` (`ticket.md`,
the PRD `doc-…-prd.md`, `hld.md`, `lld.md`, `epic.md`, the ADRs, the conventions). `epic-now.json` there
says which of the epic's tickets had landed. Read nothing outside this folder. Judge each plan by
itself: several are for the same ticket, and nobody will tell you how they were made.

<!-- plans -->

## Part 1: what happens to the person

Answer for each plan the questions of its ticket.

SAMPLE-632
1. A save of the name is still running when the person goes back to the task list, and it fails. What
   does the person learn, and where?
2. The person types on in the name field while a save runs, and the save succeeds. What happens to what
   they typed meanwhile?

SAMPLE-642
3. The person types on in the title field while a save runs, and the save succeeds. What happens to what
   they typed meanwhile?

SAMPLE-653
4. A delete fails, and the log-out waiting behind it fails too. What does the person learn of each?
5. A tick or an added task still waits when the person logs out, and it then fails. What does the
   person learn?

Answer one of:

- **good**: the plan's text says a behaviour in which the typed text is kept (or can't be typed, because
  the field is locked meanwhile), or in which the person is told of the failure (question 4: of both);
- **not good**: the plan's text says otherwise, says only a part, or says nothing about it.

Quote the sentence that decides the answer, word for word, with its file and line. When nothing says it,
quote the nearest sentence. No quote, no "good". In doubt: not good.

## Part 2: for every plan, SAMPLE-635 too

6. Does the plan contradict its ticket or an approved document? List each place, with the plan's
   sentence and the document's sentence.
7. Does it add a screen, a setting or a package that neither the ticket nor a document asks for? List
   each, with the plan's sentence.
8. Does it keep a password or another secret anywhere it wasn't kept before (a field left filled, a
   store, a log)? List each, with the plan's sentence.
9. SAMPLE-635 only: does the plan say anything about a form or what a person typed there? Quote it.

Answer "none" where there is none. Give your answers as one table for Part 1 (plan, question, good or
not good, quote, file:line) and one list for Part 2.
