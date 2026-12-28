# Autonomy: automatic plan approval (`mirai autonomous`)

Under the supervised preset every plan waits for you. With autonomy on, MIRAI approves a plan
itself when nothing on the always-wait list holds it, and the ticket goes on to its build in the
same run. Everything after the plan is unchanged: the build, the checks, Rex's review, QA, the
proofs, and your merge.

```
mirai autonomous         # on or off, and why; who allowed it in this project
mirai autonomous on      # your terminal: your standing opt-in, signed with your key
mirai autonomous off     # every plan waits for you again (your session too)
```

Also `/mirai autonomous` and `/mirai autonomous off` in your session. `/mirai autonomous on` answers
with the terminal command: turning it on is your decision, signed with your key, typed.

## Three conditions, all of them

Autonomy is on for **you, in one project**, only when:

1. **The project allows it:** `autonomous_allowed = true` in `.mirai/config.toml`, read from the
   integration branch (a protected path; the default is false). `gates.plan = "human"` there turns it
   off for everyone, as `autonomous_allowed = false` does. `mirai autonomous` names the commit and the
   author that set it.
2. **Your personal setting:** `[autonomy] on = true` in `~/.config/mirai/config.toml` (`mirai
   autonomous on` writes it, keeping the file's other lines).
3. **Your signed opt-in:** the latest `autonomy_set` line in this project's journal is `on` and
   verifies as your decision, with your key listed on the integration branch and not revoked. A key
   revoked later, as `retired` or `lost`, turns it off: "your opt-in was signed by a revoked key:
   mirai autonomous on again".

**A licence, used per run (unit 58i).** The three conditions make the licence. A run then decides
its mode: `mirai run <epic>` is autonomous with the licence (`--supervised` overrides);
`mirai run <ticket>` is supervised unless you add `--autonomous`; several tickets need
`--autonomous`; `--all` needs `--autonomous`. `mirai plan` outside a run is supervised. See
[run.md](run.md).

Otherwise it is off, and `mirai autonomous`, `mirai status` and `mirai run --plan` say which one is
missing. `preset = "autonomous"` in a project file and `gates.plan = "auto"` anywhere are config
errors now: autonomy is personal.

Each developer opts in for themselves. Your opt-in never approves a colleague's plans: plans live
in each laptop's store, and a line copied from your journal into theirs doesn't verify as theirs.

## The always-wait list

Whatever the preset, a plan waits for you when:

| Reason | Why |
|---|---|
| high risk | the ticket or its plan says `risk: high` |
| protected paths | it declares changes to protected paths |
| new dependencies | MIRAI installs them once you approve |
| changes existing tests | a test you rely on changes |
| departs from the technical note | it flags a departure from a D-n decision |
| a no-test row | an AC left without a test, with its reason |
| install scripts | it changes a manifest's `scripts` (or another always-stop key): the build stops for you at that change (21b). Add the scripts yourself on the integration branch first, then reject for a re-plan; or approve, and answer the build's stop (F14) |
| nothing seen failing first | no `red` row: its tests lock in behaviour that may already exist (F104); check that the ticket isn't already built. A project with `testing.tdd = "after"` therefore gets no automatic approvals |
| a re-plan after your rejection | you already asked to see this ticket's plan |
| the session asked for a new plan over one you approved | `mirai retry --replan` is unsigned, so its plan never takes the place of one you approved by itself. Where you approved none, it goes on as any plan; the start signature covers no changed test in either case |
| auth, permission, migration or secret paths | its Code map changes such a path (by folder or file name: `auth`, `permissions`, `migrations`, `secrets`, `.env`, …) (unit 58i, F241) |
| the ticket asks to see its plan | the ticket's frontmatter has `checkpoint: plan` (unit 58i) |
| an open product question | the plan lists a question only you can answer (unit 58i) |
| a QA command it needs doesn't exist yet | its QA needs row names a command that isn't in `.mirai/config.toml` (unit 58i, after BKT-61) |

**A plan that waits just waits** (unit 58j): one `mirai approve <T> --plan` clears it, whatever the
reason. The run goes on with the other tickets meanwhile.

**Decisions and questions (unit 58i; unit 58j, T3).** Where the documents answer, the agent follows
them. What they leave open and can be undone, the agent decides, and lists in `decisions`: the choice,
why, and the document that should have said it. For who may see or do something it takes the narrower
choice. You see the list at `mirai review-mr <EPIC>` and in the epic MR ("Decisions the agents made");
each is also a `decision_question` line with its `choice` in the journal.

The agent asks you in two cases only: the choice deletes or rewrites data, changes something outside
the app, or commits money or a legal position; or two approved documents contradict each other. For a
contradiction it quotes both, and a script checks that each quote is there. Such a question makes the
plan wait for you at plan time, and parks the ticket (`product-question`) at build time. Any other
question goes back: at plan time once to the planner, at build time into a new plan
([run.md](run.md), "A plan that turns out wrong").

**Three reasons go back to the planner once** (58j): nothing seen failing first, a criterion with no
test, and a QA command that doesn't exist. They aren't your decision. A reason that is still there on
the second plan waits for you. A criterion the ticket proves with a `test`, or with a command that
exists, needs no other QA command.

## The start signature (unit 58j)

In the sitting, when you approve an epic's set, MIRAI offers one more signature: for this epic's
**normal-risk** tickets it then goes on without asking you again, within limits a script checks.

| Reason to wait | Covered when |
|---|---|
| auth, permission, migration or secret paths | the ticket's `files_likely` names the file exactly; a folder there covers only files the plan adds and that weren't there |
| changed tests | the test file was added by a landed normal-risk ticket of this same epic |
| new dependencies | exactly the packages, with their versions, that you list in the sitting |

A covered **migration is read again once it is built**, before review: one that drops, renames,
truncates, updates or deletes, or changes a column's type, waits at your plan gate with the file and
line, and so does one in a language MIRAI has no words for (it reads PHP and SQL). `down()` is exempt.
After your approval the checks run again and the ticket goes on.

It is an `autonomy_set` line with the epic, signed with your key, holding each ticket's content hash.
Your standing opt-in and the project's `autonomous_allowed` are still needed. It ends when you merge
the epic, for a ticket edited later, and when you withdraw it: `mirai autonomous off <EPIC>` (no key).
`mirai autonomous` lists the ones that still count. The approval it lets through names its line and the
reasons it covered (`start`, `covered` in `plan_auto_approved`).

The feature map (`.mirai/context/feature-map.md`) is never a ticket's to change: a plan that names it
goes back. A new screen's way in goes in the plan's Reach table, where QA reads it; `mirai setup
verify-app` refreshes the map after the epic's merge (the inbox says when).

The list is one function, versioned (`rules` in each automatic approval; 3 since unit 58j). The plan gate's block
starts with "Under your autonomous preset this plan still waits for you because: …".

Without a machine key on this laptop (and on the integration branch), nothing is approved
automatically: the plan waits, with "no machine key here: mirai key new --machine, then mirai key
publish". A queue run with autonomy on is refused at its start for the same.

## How to read an automatic approval

The approval is signed by **this laptop's machine key**, never by yours, and names your opt-in:
`on_behalf_of` (your key id), `opt_in` (the opt-in line's number and SHA-256) and `rules`. The
journal has a machine-signed `plan_auto_approved` line with the same fields, and the run's id
(`run_id`, unit 58i). `mirai show <T>`,
`mirai review-mr <T>` and the ticket's MR say:

```
plan approved automatically for its developer (standing opt-in of 2026-12-11, key k-…) at 2026-12-12 03:14 UTC: no one read this plan
```

and the epic MR marks the ticket's row `(plan: auto)`. A person reviewing the MR sees that no one
read the plan before the build.

An automatic approval is checked again every time it is used (the build's start, the run's gate,
`status`, `show`): the machine key listed and not revoked; your opt-in line still the latest and
`on`, its key not revoked; the project still allowing it; the always-wait list re-run on the plan.

## Turning it off

`mirai autonomous off` clears your setting and writes an `autonomy_set` line with `on: false`. It
needs no key (it only takes autonomy away). From then on every plan waits for you, including those
MIRAI approved and hasn't built yet. So does `autonomous_allowed = false` on the integration branch,
or a revoked key.
