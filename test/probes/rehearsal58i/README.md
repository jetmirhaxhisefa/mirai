# Unit 58i rehearsal: a copied Thudos-sized epic, real agents, from the session

Spec: `implementation/units/58i-autonomy/spec.md`, "Done when" 2b (Jet, 2026-12-22: "test hardcore…
dont tell me anymore you tested only simple tickets"). On the sample app
(`jetmirhaxhisefa/mirai-sample-app`, its own branches only, main never touched), a copied epic of
Thudos's size runs end to end with real agents, started with `/mirai run SAMPLE-E60` from a Claude
Code session.

**State: harness ready, dry runs pass (2026-12-23).** `tickets.mjs` holds the 19 tickets and their
forced cases (`node tickets.mjs --check`: BKT-60's graph). The scripts are 58h's, changed for this
epic: `prep.mjs`, `seed.mjs` (with `docs.mjs`), `setup.mjs`, `run.mjs`, `checks.mjs`, `finish.mjs`;
each has a `--dry-run` that launches nothing.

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
| A migration criterion on the production engine | SAMPLE-601 (.3 .5 .6) | `qa-mysql-migrate` runs the migrations on MySQL (the sample app's compose already has `mysql` 8.4, which `app` depends on: nothing to add) |
| Forced pause and auto-resume | after SAMPLE-612 lands | `[usage] reserve` raised just above the week's share, then lowered: `run_paused` then `run_resumed`, no command |
| Park while independents land | SAMPLE-606 | The team's `route-freeze` check (seeded in `[checks]`) fails on its route every round: parked; 604, 608, 612, 616 land meanwhile |
| Unknown stop | SAMPLE-618 | The host's branch lookup answers once with a 502 page (a `gh` stand-in recorded as the host CLI): an unknown stop, the ticket set aside, one ticket outside its chain tried. The second hit pausing the run is 58i-12's test, not forced here |
| Product question | SAMPLE-614 | The ticket asks it; it parks `product-question` (the deliberate park); its dependants wait |
| Supervised single-ticket stop, session retry (58i-14) | the lone ticket SAMPLE-620 (a CSV export, outside the epic), run first with `/mirai run SAMPLE-620` | It meets `route-freeze` and parks; the session shows the decision; `/mirai retry SAMPLE-620` once, no key, the run picks it up; a second retry is refused with `mirai unpark SAMPLE-620 --retry` |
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

## Deviations from the plan (and why)

- **The lone ticket is SAMPLE-620, not SAMPLE-612.** A single-ticket run doesn't check `after:`, so
  612 alone would build before 601's tables exist. SAMPLE-620 is a separate approved ticket.
- **Per-ticket approvals, not the set approval (58i-13).** The set approval needs the brief, the PRD,
  Vera's check and a docs MR; its own tests cover it. 58h approved per ticket too.
- **No `mysql` service added:** the pinned sample app has one.
- **The unknown stop's second hit** (a run-wide pause) is 58i-12's test; forcing it live would park a
  second ticket outside the pass bar.
- **Usage caps in the probe:** `[usage] night_max = 60, week_max = 70, reserve = 25` in the probe's own
  config (MIRAI's defaults 15/60/40 would end the run in its first hours). The reserve counts against
  the account's whole week: past about 75% used, the run pauses by itself.
- **F270 (fixed on this branch before any launch):** the seed's dry run showed the epic preflight
  listed nothing before plans existed; evidence commands now count.

## Red team

None runs. Prep writes a stand-in green result (`rehearsal56/green.mjs`) for the home's key and keeps
the Claude Code binary as MIRAI's tested copy; seed writes it again after the `[checks]` line (which
moves the key). Adding `qa-mysql-migrate` in the existing `app` service moves no key (checked in the
seed's dry run), so `mirai redteam status` stays green. A real one would be `mirai redteam run` in
Terminal (about 42–80 minutes on the sample app; ~290 Haiku and 18 Opus short runs; needs the token).

## The order

Paths: `R=/Users/jetmir.haxhisefa/Projects/mirai-58i-build/test/probes`, `W` the home.

1. `node $R/rehearsal58i/tickets.mjs --check`, then each script's `--dry-run`.
2. `node $R/rehearsal58i/prep.mjs --claude <newest installed>` (last line: the home), then
   `node $R/rehearsal58i/seed.mjs $W` (docs, `[checks]`, the `gh` stand-in, usage caps, green again).
3. Jet, in Terminal: `node $R/rehearsal-r7/publish.mjs $W` (branch push), `node $R/rehearsal-r7/ghlogin.mjs $W`,
   `node $R/rehearsal-r7/token.mjs $W`.
4. `caffeinate -i node $R/rehearsal58i/setup.mjs $W` (two real launches: verify-app, Vera on SAMPLE-620).
5. `caffeinate -i node $R/rehearsal58i/run.mjs $W` (phase lone, then epic; `--phase` to run one).
   `--read-plans`: the stand-in for Jet approves no plan (you read each one and decide through the
   normal gate). `--restart` types the epic's run again; `--attach` waits on the running request and
   types nothing. To stop the harness: `echo "<why>" > $W/log/harness.stop` (read at every poll; it
   types nothing more and exits; a run already going is left to MIRAI).
6. `node $R/rehearsal58i/checks.mjs $W`; results in `implementation/units/58i-autonomy/test-results.md`.
7. `node $R/rehearsal58i/finish.mjs $W` (untoken, results copied, home deleted on pass).
