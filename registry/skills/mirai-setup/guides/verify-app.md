# Stage 5: verify-app

The feature map, its journeys confirmed with the owner, and the `verify-<app>` skill that Ivy (QA)
uses to check the running app (docs/verify-app.md).

0. **No app?** A library, a CLI or a worker has no app to start. Ask the owner, with your guess
   from the code. If there's none, call `setup verify-app` with `no_app` true: it records
   `[qa] app = false` in the config and launches nothing; skip to step 6 (QA then checks through
   the named QA commands and the test levels).
1. **Run it.** Call `setup verify-app` through `mcp__mirai__mirai_command`. It runs on: follow it
   with `mirai_status`. It adds the `qa-explore` level when the project has a Playwright service,
   lists the routes and handles from the code, finds the seeded test user, has a read-only agent
   draft each screen's purpose and the critical journeys, writes `.mirai/context/feature-map.md`
   and renders the skill.
2. **No test user?** It stops with "no test user found" and a question. Ask the owner, one question
   with the three options and your guess:
   - (a) a seeded test user they add: a seeder that makes the user, its password a dummy value in
     the committed test env. It's their code change; when it's committed, call `setup verify-app`
     again;
   - (b) an auth stub the app already has: call `setup verify-app` with `login` `stub` and `note`
     saying how a test logs in through it (one line);
   - (c) no login: call `setup verify-app` with `login` `none`.
   Never ask for a password, and never write one anywhere.
2b. **More test accounts.** QA can only check what a test login can reach. Ask the owner, with
   your guess from the code: do checks need a second user (does one person see another's data?)
   or an account with nothing in it (empty screens), or a particular role? If so, it's their code
   change: the seeder makes each account with its data, and the script container's service in the
   compose file gets its login variables (`E2E_SECOND_EMAIL`, `E2E_SECOND_PASSWORD`,
   `E2E_EMPTY_EMAIL`, `E2E_EMPTY_PASSWORD`, or by role), with dummy values only. Ivy finds them
   there. Without them, such a check parks the ticket as `unreachable-data`.
3. **The journeys.** Show the owner the journeys it lists, each with the screens it goes through,
   and the map's full path. Ask, one question at a time: is each journey one that loses users or
   money when it breaks? Is one missing? Are its screens right, in order? Their fix goes into
   `.mirai/context/feature-map.md` (and `journeys.md`, when the journeys differ from it). Then
   `lint` until it's clean. When `journeys.md` changed, commit it and call `verify` with its path, and
   the owner approves it again too: `mirai approve --file .mirai/context/journeys.md`.
4. **The approval** is the owner's, in their terminal:
   `mirai approve --file .mirai/context/feature-map.md`. They'll see the file's path and hash, then
   answer `a`. Approving renders the skill again with the map in it.
5. If the drafting is refused (it lists each problem), tell the owner what's wrong in plain words.
   Call it again once; if it fails the same way, write the rows with the owner from the problems it
   listed.

6. **The named QA commands** (unit 50, docs/qa.md). It ends by proposing commands from the stack
   (for Laravel: `schedule:run` and the project's own console commands): a fixed command the QA
   agent may run by name, in the app's container, never anything else. Show the owner each one,
   its command and what it's for, and ask which to keep; one that needs arguments is theirs to
   add by hand with the values they choose. Call `setup verify-app` with `qa_commands` set to the
   kept names, comma-separated (or `none`): it writes them into `.mirai/config.toml` and launches
   nothing.

7. **The E2E paths** (unit 51, docs/qa.md). When the project has a Playwright level, call
   `setup verify-app` with `e2e_paths` set to true: it writes `[testing] e2e_paths` from that
   level's report folder (`e2e/tests/**` on the sample app) into `.mirai/config.toml` and launches
   nothing. Tell the owner what it means: the end-to-end tests become the QA agent's only; the
   developer can't change them, and an `e2e: true` ticket gets the QA agent's E2E step before
   review.

End: commit (`git add -A`, `git commit -m "MIRAI setup: verify-app"`), then `setup done` with
`verify-app`. Later, when `/mirai inbox` says the feature map is out of date, this stage's
`setup verify-app` is the refresh: run it, confirm, approve, commit.
