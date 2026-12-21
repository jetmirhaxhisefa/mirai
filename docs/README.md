# MIRAI's docs

One line per page. A new page gets its line here; the docs check (`test/docs/coverage.test.js`)
fails until it has one.

These pages say "merge request" for both hosts. On GitHub this is a pull request; MIRAI's output uses your host's word ("pull request #16" on GitHub, "merge request !16" on GitLab).

## Start here

- [quick-start.md](quick-start.md): the golden path in 2 pages: before you start, the 5 commands (`mirai doctor`, `/mirai ticket`, `mirai inbox`, `/mirai run`, `mirai review-mr`) with what you see, what a stop looks like, and where your time goes (unit 56d).
- [install.md](install.md): install MIRAI, set up a repo with `mirai init`, see the version and the help.
- [setup.md](setup.md): `/mirai setup`, the guided setup in your session: the ledger, migrating your AI items, the context files, the hand checklist, and `mirai custom add` for items added later.
- [config.md](config.md): every config key, who may set it, its default and what it does.
- [run.md](run.md): take a ticket to its merge request with `mirai run`, `mirai resume` and `mirai show`.
- [doctor.md](doctor.md): check a repo's MIRAI setup with `mirai doctor`, and repair what's safe.
- [ubuntu.md](ubuntu.md): MIRAI on Ubuntu (unit P01+P04): what to install, where the store is, rootless Docker, the red team there; the full chapter is P05's.
- [autonomous.md](autonomous.md): automatic plan approval, a personal setting the project allows (`mirai autonomous`); the always-wait list; how to read an automatic approval.
- [notify.md](notify.md): the desktop notification and the optional phone push when a run ends or a ticket waits for you; `mirai notify test`.

## Documents and tickets

- [adr.md](adr.md): architecture decision records: when to write one, the template, approval and the status in the file, the index, your own ADRs, what agents read, `mirai adr review`.
- [hld.md](hld.md): the HLD on `full`: its sections, diagrams, trace table, the `lld` field, approval, your own template.
- [lld.md](lld.md): the LLD on `full`, where the HLD requires one: the shared contracts and schema changes, `uses`, approval, the freeze after the ship.
- [design.md](design.md): `mirai design`: Arlo writes the HLD and its ADRs, the LLD, or the technical note from the approved PRD and the code; his three kinds of choice; the web fence.
- [documents.md](documents.md): the document types, the summary for approval, the lint and the reader test.
- [tickets.md](tickets.md): Tess, the ticket planner; testable acceptance criteria, priority and order, the run's pick, and the project's ticket types (unit 42).
- [context.md](context.md): the project's context files in `.mirai/context/`, what the lint checks in them and how you approve them.
- [stores.md](stores.md): where documents are kept (the repo or your Mac only), and the docs merge request that takes an initiative's documents to main after your signed approvals.
- [overlays.md](overlays.md): a project's own changes to MIRAI's templates, agents and skills, what they may never drop, and how you approve them.
- [agents.md](agents.md): agents, roles, the plan and build steps, fix rounds, MIRAI's commits and `/mirai` in your session.
- [model-tiers.md](model-tiers.md): which model runs each step, and how to change it.
- [loop-rules.md](loop-rules.md): rounds, findings, budgets, your usage caps and parking.
- [unpark.md](unpark.md): `mirai unpark`, settling a parked ticket: the park interview, then re-plan, retry or drop, and what it logs.
- [tdd.md](tdd.md): how MIRAI proves a test was written first.
- [qa.md](qa.md): QA after the review: Ivy checks every acceptance criterion on the running app, with evidence that fits its surface; a FAIL, an inconclusive criterion, the app down; the named QA commands, the `qa` gate and `mirai report --qa`.
- [trace.md](trace.md): `mirai trace`, the chain from a business requirement to a passing test named with its AC, at the set's approval and at ship time.

## Tests

- [setup-detection.md](setup-detection.md): `mirai detect` and the draft config it writes.
- [test-adapters.md](test-adapters.md): how MIRAI runs one test runner, and how to add one.
- [verify-app.md](verify-app.md): `qa-explore`, the level that runs a throwaway script with screenshots, and the `verify-<app>` skill setup renders from the feature map.
- [test-baseline.md](test-baseline.md): `mirai baseline` and the tests that already failed.

## Review, ship and merge

- [pre-push.md](pre-push.md): the check git runs before every push.
- [pre-commit.md](pre-commit.md): the check git runs before every commit: a hand-written status, a changed record, an approval a commit makes stale.
- [ship.md](ship.md): `mirai ship`, which pushes the branch and opens the merge request.
- [inbox.md](inbox.md): `mirai inbox`, what waits on you.
- [review-mr.md](review-mr.md): `mirai review-mr`, `mirai merge` and `mirai send-back`.
- [handover.md](handover.md): `mirai handover` and `mirai handback`: finishing a ticket by hand, and giving it back.
- [report.md](report.md): `mirai report`, the M1 acceptance rate and `mirai feedback`.
- [metrics.md](metrics.md): `mirai metrics` (M1–M9 and the raw fields behind them, a launch's tool calls) and `mirai escape`.
- [judge.md](judge.md): `mirai judge`, the judged run of the C checkpoint (marks, your minutes, verdicts, `mirai metrics --judged`).

## Safety and trust

- [agent-safety.md](agent-safety.md): what keeps agents in check, your own sessions, MIRAI's git and the login token.
- [signing.md](signing.md): your signing key, what it signs and how long it stays unlocked.
- [red-team.md](red-team.md): `mirai redteam`, which tests the safety rules again on your machine.

## Building MIRAI itself

- [build-runner.md](build-runner.md): the runner that runs MIRAI's own tests and probes while you're away.
- [ci.md](ci.md): MIRAI's CI on GitHub.
- [releasing.md](releasing.md): cutting a release tag.
- [internal-list.toml](internal-list.toml): the few things docs/ leaves out on purpose, each with its reason.
