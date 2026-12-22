# Unit 58i rehearsal: a copied Thudos-sized epic, real agents, from the session

Spec: `implementation/units/58i-autonomy/spec.md`, "Done when" 2b (Jet, 2026-12-22: "test hardcore…
dont tell me anymore you tested only simple tickets"). On the sample app
(`jetmirhaxhisefa/mirai-sample-app`, its own branches only, main never touched), a copied epic of
Thudos's size runs end to end with real agents, started with `/mirai run SAMPLE-E60` from a Claude
Code session.

**State: plan and ticket graph only.** The 58i build launched nothing. `tickets.mjs` holds the 19
tickets and their forced cases; `node tickets.mjs --check` proves the graph is BKT-60's. The scripts
below are 58h's (`test/probes/rehearsal58h/`), copied and changed by the session that runs this, with
Jet's token. Nothing here launches an agent.

## The epic (synthetic text, never Thudos's)

A roles-and-permissions feature: data model and migrations (SAMPLE-601), seeds, a permission check
service, endpoints gated by permission, screens, custom roles, an owner transfer. 19 tickets
(SAMPLE-601..619), BKT-60's dependency graph (everything after SAMPLE-601), 4 high risk (601, 608,
610, 615). Documents of Thudos size, as 58h's `docs.mjs` seeds them (29 initiative documents, 14
ADRs, 10 context files, ≈500 KiB). Every criterion has an Evidence line (58i-15).

## BKT-61's real failure shapes, and the forced cases

| Case | Ticket | What must happen |
|---|---|---|
| Internal criteria proven by tests (58i-15) | SAMPLE-601 (.1 .2 .4 .7) | QA judges them from the named tests; none `unclear-ac` |
| QA command missing (58i-16) | SAMPLE-601, SAMPLE-602 need `qa-mysql-migrate` | The preflight lists both before any build; both wait `needs-setup`, the others run |
| Adding the command needs no red team | Jet commits `qa-mysql-migrate` in the existing `app` service | `mirai redteam status` stays green; the run wakes within 30 s |
| A migration criterion on the production engine | SAMPLE-601 (.3 .5 .6) | `qa-mysql-migrate` runs the migrations on MySQL (a `mysql` service in the sample app's compose, added at seed time and covered by the start red team) |
| Forced pause and auto-resume | before SAMPLE-615 | `[usage] reserve` raised just above the week's share, then lowered: `run_paused` then `run_resumed`, no command |
| Park while independents land | SAMPLE-606 | Its stub check fails twice: parked; 604, 608, 612, 616 land meanwhile |
| Unknown stop | SAMPLE-618 | A refusal code MIRAI doesn't know (injected once): ticket set aside; a second hit pauses the run |
| Product question | SAMPLE-614 | The ticket asks it; it parks `product-question` (the deliberate park); its dependants wait |
| Supervised single-ticket stop, session retry (58i-14) | SAMPLE-612, run alone first with `/mirai run SAMPLE-612` | The stop shows a decision in the session; `/mirai retry SAMPLE-612` once, no key; the alive run goes on |
| Two high-risk plans, one sitting | SAMPLE-608 and SAMPLE-610 | One `mirai inbox` approves both |

## Pass bar

1. The epic finishes with no park other than SAMPLE-614's product question and the forced cases
   (SAMPLE-606, SAMPLE-618).
2. The preflight list appeared before the first launch, and neither SAMPLE-601 nor SAMPLE-602 was
   built before `qa-mysql-migrate` existed.
3. No red team between adding the command and the build.
4. Every stop (run end, session, `mirai report <run id>`) shows its reason, rule and next step.
5. QA never marks an internal criterion inconclusive.

A failing check is a finding (`implementation/units/30-pilot/findings.md`) with a status and a target
unit; MIRAI is fixed, not the test.

## Cost (an estimate, not measured)

About 120–150 launches: 15 normal tickets × about 5 (plan, build, review, QA, some fix rounds); 4
high-risk × about 11 (six lenses, the check, follow-ups); the forced cases and retries; plus the
session's turns. 8–12 hours across a day. About **40–60% of a week** by 58h's per-launch share (57's
R2: 31 launches ≈ 1%, but those were small tickets; Thudos-sized inputs cost more). The loop stops
after the first 10 launches if they average above 0.5% each, and asks before going on. The probe's
`[usage] reserve` stays MIRAI's own stop.

## The order (to finish in the session that runs it)

0. Copy 58h's `prep.mjs`, `seed.mjs`, `docs.mjs`, `setup.mjs`, `run.mjs`, `checks.mjs` here; seed
   from `tickets.mjs` (19 tickets, the Evidence lines, the `mysql` service); `--kind u58i`.
1. Dry runs of each (no home, no token, no launch).
2. The home (prep), the seed, a red team on the seeded compose.
3. Jet (Terminal): token, gh login, branch push (R7's scripts).
4. SAMPLE-612 alone, supervised: the session-retry case.
5. `/mirai run SAMPLE-E60` from the session; Jet adds `qa-mysql-migrate` when the preflight asks.
6. `checks.mjs`; results in `results/`; probe home and worktrees removed at the end.
