# 58j: decisions in the session, the signature in the terminal

The owner, 2026-12-25: decisions are taken in the Claude session; the terminal only approves.

## The flow

| | In the session | In the terminal |
|---|---|---|
| Design set (`full`) | `/mirai design --decisions X`: each "Decision for you" and each proposed ADR, one at a time; each answer goes through `design decide` | `mirai approve <hld>`: the answers in words, the ADRs, one `a/e/r/s`, the typed key |
| An answer that changes the design | `/mirai design X`: MIRAI writes `design-notes.md` from the answers, the architect changes the set, the questions come again for the new text | nothing |
| Epic | `/mirai tickets --decisions X`: the open list, one at a time, through `tickets decide`; then `/mirai tickets X`: MIRAI writes the choices in, commits, and a fresh agent reads the result once | `mirai approve <epic>`: the same screen, then the start signature as today |

`mirai show X` (and the last lines of each command) name the one next step in this order: a missing
check, the open decisions, the change or the reading, the approval.

## Where the drafts live

In MIRAI's store, `sittings/` (no agent's file tools reach it), never in the repo: the epic's beside its
list, the design's in `sittings/design/X.json`. Only a MIRAI command writes them. It takes a known question
and one of its options (or `recommended`, when the owner leaves it to MIRAI: marked as not their own choice).
A draft holds the content hash of what it answers: the HLD, the ADR, or the whole ticket set. Changed text
voids it, and the question is open again.

## What the approval checks

1. Every question has a draft for the bytes being signed. Else it names the session command and stops. A person
   without a session gives the same commands in a terminal (`--decide … --pick …`).
2. No draft asks for a change that isn't made yet, and the epic as the choices left it has its reading.
3. The screen shows each answer in words, marked when it isn't the recommendation or the owner left it to
   MIRAI. `s` goes back to the session: nothing is signed, and an answer can be recorded again (on an epic,
   MIRAI first takes the written choices back out).
4. The signature covers the documents and the answers in one step, with the same journal lines as before.
   The answers that led to a design change are shown in the same words and signed with the set they led to.
5. Each epic choice is shown with the lines it took out (-) and wrote (+), in the session's brief too, and a file changed since then is refused.

Until then nothing treats a draft as the owner's decision: no gate, no docs merge, no unattended run reads
it. A draft can only start a change or a reading whose result still waits for the signature. The mark for "left to
MIRAI" is as honest as the session's model; the words on the screen are the check.

## With it

MIRAI commits the accepted ADRs and their index itself (those paths only; not on the integration branch).
The inbox names a missing step instead of the approval. The reader test starts once more when it doesn't start
or its answer can't be read. New journeys are numbered on from `journeys.md` and `feature-map.md` together.

## From the signature to the run (the trial's three blockers, 2026-12-25)

After your last approval MIRAI merges the documents on the host, so the integration branch has a new commit every time. Nothing is
typed between that and `mirai run <epic>`. What the merge itself can turn red at an unattended start, and what heals it:

| Check | Why the merge causes it | Now |
|---|---|---|
| Trust root, and with it the strict bundle and the test config | your integration branch is behind the host's | the start fetches it and fast-forwards it (`catchUp`); both moved on, or changes on that branch: refused, with the way out |
| Baseline | the merged commit has none | no stop in the preflight; recorded once the other checks pass, before the smoke launch, from the docs branch too (`startBaseline`); new known failures, or one still incomplete: no start |
| Red team, hooks, keys, key at rest, login, merge gate, merge method, usage, Docker, run lock | they don't read the documents | not caused by it: they stop as before |
