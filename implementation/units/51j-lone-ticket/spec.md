---
unit: "51j"
name: lone-ticket
status: "Jet's go 2026-12-08 (\"you make sure you fix the root cause\", after dropping BKT-58); built on unit/51j-build. Not merged."
roadmap: none (fix from the pilot; findings F98, F113)
depends_on: ["38", "42", "51i"]
---

# Unit 51j: a lone ticket reaches the integration branch through MIRAI

## Why

Two pilot tickets made with `/mirai ticket` (BKT-59, then BKT-58) could not be built, because their
files never reached `mirai/pilot`. Each attempt ended somewhere else:

- `run` refuses until the ticket file is on the integration branch (D-54);
- `mirai docs publish <name>` publishes only the interview's folder. The ticket file is in
  `docs/mirai/tickets/`, so it isn't in the PR;
- `mirai docs merge` refuses the PR: it wants an epic's approval and a brief that binds the
  interview, and a lone ticket has neither;
- a hand `git push` of the ticket branch is blocked by MIRAI's pre-push hook (`trailer-mix`: MIRAI
  made those commits), and the hint names `mirai handover`, which is for code branches;
- `mirai status` lists the ticket as `ready-for-dev`, and its Next line is `mirai run`, which fails.

BKT-59 got through only with PRs merged by hand on GitHub (#8, #9). Jet dropped BKT-58 rather than
go through that again. **The bar:** one documented path, from `/mirai ticket` to `mirai run <KEY>`
building it, with no git commands typed and no merge on GitHub by hand.

## What the code does today (read 2026-12-08)

- `/mirai ticket` → `mirai tickets <name> --one` (`src/tess/run.js`): on a branch other than the
  integration branch (the session switches to `ticket-<name>`), MIRAI commits
  `docs/mirai/<name>/interview.md` (`for: ticket`) and Tess's `docs/mirai/tickets/<KEY>.md`, under
  MIRAI's git identity with the `Mirai-Initiative` trailer.
- `mirai approve <KEY> --file docs/mirai/tickets/<KEY>.md` (`src/cli/commands/approve.js`,
  `loneTicketGate`): lints the ticket together with the interview it links, and shows Vera's
  result. The signed line names the ticket's path and hash, but **not the interview's**; the
  journal allows `files` only on epic, brief, overlay, business-change and ADR lines
  (`src/store/journal.js`).
- `docsPublish` / `docsMerge` (`src/store/connectors/publish.js`) work per initiative: one folder,
  branch `docs/<initiative>`. `approvalGaps` (`src/store/connectors/state.js`) covers tickets only
  through an epic's signed `files`, and interviews only through a brief's.
- `mirai ship` lets a lone ticket's own file ride in its code MR (unit 38, decision 6). That is too
  late, because the plan reads the ticket from the integration branch before any code exists.
  `docs/documents.md` ("its documents travel in its code merge request") and `docs/stores.md`
  ("usually already there") describe that path, which doesn't exist.
- `planInputs` (`src/agent/inputs.js`) refuses with "merge the approved ticket into the
  integration branch first", which names no command.
- The session's `docs publish` / `docs merge` take an initiative name only (lowercase), so a key
  can't be passed (`src/mcp/tools/commands.js`).

**Reference repos** (`~/Projects/mirai-sources`): BMAD v7 replaced `bmad-quick-dev` with
"(Story ->) bmad-build", whose short inline preamble handles a standalone story: the story's spec
travels with the build rather than on a separate docs track. MIRAI can't do that, because the plan
reads the approved ticket from the integration branch (D-54, the trust root). What fits MIRAI is the
docs merge request it already has for initiatives, extended to one ticket.

## Scope and decisions

Each decision is mine unless marked; change any at review.

### 1. The ticket's approval binds its interview

| Decision | Trade-off |
|---|---|
| A lone ticket's signed approval lists the interview it links in `files` (path and hash), as a brief's line does. The journal allows `files` on a `ticket` line | A journal written by 0.4.6 is refused by an older MIRAI that reads it (only on a downgrade) |
| The interview must not change while you answer, the same check the ticket gets | |
| A lone ticket approved before this unit has no such binding: its docs merge names the gap and the command, `mirai approve <KEY> --file …` again (allowed from `ready-for-dev`, no state move) | One more signature for old tickets |

### 2. `mirai docs publish <KEY>` and `mirai docs merge <KEY>`

| Decision | Trade-off |
|---|---|
| `docs publish` and `docs merge` take a lone ticket's key as well as an initiative's name. With a key, the PR carries exactly the approved ticket file and the interview its approval binds; the branch is `docs/ticket-<key>` | Two shapes behind one command; the key's capitals tell them apart |
| Publish reads each file from your work tree when it matches the approved hash. Otherwise it takes it from the local branch that holds the approved bytes (the `ticket-<name>` branch the session made), so it works from any branch, `mirai/pilot` included | A scan of local branches when the file isn't in the work tree |
| Docs only: the PR's diff against the integration branch may touch only those files. Anything else is refused before the push, as for an initiative | |
| Merge: every file at the PR's head must match your signed approval (the ticket line and its `files`); then the lint, the host's checks, and the merge itself, as `docs merge` already does. **No epic, no brief**: a lone ticket's own approval is the set | |
| `docs publish <initiative>` on a folder that holds only a `for: ticket` interview is refused, naming `mirai docs publish <KEY>` (found from the approval that binds that interview) | |
| After the merge, MIRAI switches your checkout to the integration branch and fast-forwards it when your work tree is clean, as `mirai merge` does since 51i; otherwise it says why and leaves it | |
| The session takes both: `/mirai docs publish <KEY>` and `/mirai docs merge <KEY>` (`ticket` or `initiative`, one of them) | |

**Why the trust model holds:** every byte that reaches the integration branch through a docs merge
is still covered by a signed approval of yours at that exact hash. For a lone ticket, that's the
ticket line plus the interview it binds (section 1), in place of the epic's and the brief's lines.
The merge refuses any other path, and any byte that differs from what you signed. Nothing is
pushed from a branch MIRAI didn't build: publish makes its own docs commit from the host's
integration branch, as it does today. So the pre-push hook's `trailer-mix` rule stays as it is.

### 3. Every stop names that path

| Decision | Trade-off |
|---|---|
| `ticketNext` (and so `mirai status`'s Next ticket, `approve`'s, `run`'s and `show`'s Next lines): for a lone ticket whose file isn't on the local integration branch, the next step is `mirai docs publish <KEY>`, then `mirai docs merge <KEY>`; once it's published, the merge, then `mirai run <KEY>` | One `git ls-tree` per ticket |
| `run`'s refusal ("there's no ticket … on the integration branch") names the same commands for a lone ticket | |
| `docs/documents.md`, `docs/stores.md` and `docs/run.md` describe the path; the claim that it travels with the code is removed | |

Not done: F101 (work found during review; interview first); the ship rule that lets a lone ticket's
file ride with its code stays, harmless; the local `ticket-<name>` branch is left alone (its files
are on the integration branch once merged).

## What's logged

Checked against design/13 §2 and design/09 §4: no MVP field changes. A ticket's `approval` line may
carry `files` (its interview). `docs_published` / `docs_merged` carry the ticket's key in `item` for
a lone ticket.

## Tests

Unit tests per decision:
- the approval binds the interview, and the journal accepts it;
- publish by key from the work tree, and from another branch;
- docs-only refused;
- merge with a bound interview, with a changed interview (gap), and with an old approval (gap +
  command);
- an initiative folder with a ticket interview refused, naming the key;
- the checkout moved after the merge;
- `ticketNext` before publish, after publish and after merge;
- `run`'s refusal hint;
- the session's argument check.

The full suite.

## Done when

The suite is green. A sample-app rehearsal passes with **no git command typed and nothing merged by
hand**: `/mirai ticket` → approve → `docs publish <KEY>` → `docs merge <KEY>` → `mirai run <KEY>`
reaches the plan gate. Jet reviews. Then it's released (with 51k) and the new BKT-58 replacement
goes through this path on the pilot.
