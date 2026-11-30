# Stage 5: verify-app

The feature map, its journeys confirmed with the owner, and the `verify-<app>` skill that Ivy (QA)
uses to check the running app (docs/verify-app.md).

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
3. **The journeys.** Show the owner the journeys it lists, each with the screens it goes through,
   and the map's full path. Ask, one question at a time: is each journey one that loses users or
   money when it breaks? Is one missing? Are its screens right, in order? Their fix goes into
   `.mirai/context/feature-map.md` (and `journeys.md`, when the journeys differ from it). Then
   `lint` until it's clean.
4. **The approval** is the owner's, in their terminal:
   `mirai approve --file .mirai/context/feature-map.md`. They'll see the file's path and hash, then
   answer `a`. Approving renders the skill again with the map in it.
5. If the drafting is refused (it lists each problem), tell the owner what's wrong in plain words.
   Call it again once; if it fails the same way, write the rows with the owner from the problems it
   listed.

End: commit (`git add -A`, `git commit -m "MIRAI setup: verify-app"`), then `setup done` with
`verify-app`. Later, when `/mirai inbox` says the feature map is out of date, this stage's
`setup verify-app` is the refresh: run it, confirm, approve, commit.
