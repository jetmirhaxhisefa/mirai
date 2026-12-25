# The trial: the whole chain once, with real agents, on a small idea

It finds what breaks before the proof. It proves nothing about MIRAI, and its verdict says so. The idea is open
(`idea.md`): one small account page, on the full track, 3 or 4 tickets. It has its own home and its own branches
(`r58t/…`), so the proof's home, branch and subject stay untouched.

Differences from the proof: 2 to 8 tickets are accepted; it goes on when a ticket is stuck; it merges into
`r58t/integration` whatever the verdict; the project has no `journeys.md`, so the last approval has to make it; and it uses
prep's stand-in red-team result, so nobody waits for a real one.

---

# For Jet

Five short visits. You always type into your own Terminal app, and the commands never change. Between them you do
nothing. The coordinator tells you when one waits. The times are guesses; the harness measures yours.

| Visit | What | About |
|---|---|---|
| 1 | Set up | 5 minutes |
| 2 | Approve the brief and the PRD | 10 minutes |
| 3 | Approve the design | 5 to 10 minutes |
| 4 | Approve the tickets and the start | 10 minutes |
| 5 | Look at the agents' choices | 5 minutes |

## Visit 1: set up

```
node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/jet.mjs trial setup
```

What you see, in this order:
1. `pushed r58t/integration to …`
2. GitHub's login: a code like `ABCD-1234`. Press Enter, the browser opens, type the code there, choose Authorize.
3. `Logged in to github.com …`
4. `token copied: …`
5. `Done. Nothing more for you until the first approval.`

If it says `is on GitHub already`, stop and tell the coordinator.

## Visits 2, 3 and 4: the three approvals

The same command each time. It finds the approval that waits.

```
node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/jet.mjs trial approve
```

What you see:
1. A page: `# Approval 1 of 3: the brief and the PRD` (then 2, then 3). It lists the files to read, with their full paths, and what
   may contradict your answers.
2. `Read it now. Press Enter when you are ready for MIRAI's screen:` Read the files, then press Enter.
3. MIRAI's own screen. It asks `accepted as is / edited / rejected?`. Type `a` to sign, or `r` and one line to send it back.
4. `type … to confirm`: type the word it shows.
5. `… now? [y/N]`: press Enter. The planning goes on by itself.
6. `Measured: … minutes. Your own number …`: press Enter, or type your number if you broke off.
7. `Written down. The planning goes on by itself.`

**Visit 2** shows the brief and the PRD on one screen; one answer signs both.

**Visit 3** asks more: each "Decision for you" (a letter, or Enter for the recommended one) and each ADR (Enter accepts it).

**Visit 4** asks more:
- Decisions, if there are any: a number, Enter for the recommended one, or `all`. After them an agent reads the set once more, up
  to half an hour. You may leave the window open and go; that time isn't counted as yours.
- `sign it with the set? [y/N]`: type `y`. This is the start.
- `packages to allow …`: press Enter.
- At the end you should see `added to .mirai/context/journeys.md …`, `approved: the epic …`, `published: …` and `merged: …`. If it
  says `published: not yet` or `merged: not yet`, tell the
  coordinator. Don't type the command it suggests: that is what the trial wants to find.

If nothing waits you see `Nothing waits for you now.`

## Visit 5: the choices

```
node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/jet.mjs trial choices
```

One choice after the other that the agents made without asking. `k` keeps it, `o` overturns it (then it counts as wrong
work). At the end: `… choices seen, … overturned`.

---

# For the coordinator

1. The home is made: `/Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F`, with MIRAI at commit 77a5ac95. Nothing has run in it: no login, no token,
   nothing pushed. If MIRAI's code changes before the trial (`bin`, `src`, `registry`), run.mjs refuses this home. Then discard it, make
   a new one, and put its path into the blocks below. Jet's commands stay the same.
   ```
   node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/finish.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F clean --discard
   ```
   ```
   caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/prep.mjs --trial
   ```
   Then Jet's visit 1.
2. The setup:
   ```
   caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/setup.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F
   ```
3. The planning, to the signed set. It prints `=== JET: approval …` when one waits, and goes on by itself. When it stops, read why, then
   the same command with `--continue`. From the last approval on nothing else heavy may run; it checks that.
   ```
   caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/plan.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F
   ```
4. Is the whole set on the integration branch, and by MIRAI alone?
   ```
   node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/start.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F
   ```
   You should see `ready for the run, with nothing done by hand`. Anything else is a finding: write it down before you touch
   anything. If the trial should go on after a hand helped, do it, then say what it was; the verdict names it:
   ```
   node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/start.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F anyway "<what was done by hand>"
   ```
5. The run:
   ```
   caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/run.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F
   ```
6. Once, while it runs: stop the harness by its file, then attach a new one. MIRAI's run goes on meanwhile.
   ```
   echo "trying the stop file" > /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F/log/proof.stop
   ```
   ```
   caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/run.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F --attach
   ```
7. The packets and the app. Then one fresh agent per folder in `/Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F/results/quality/` (one per ticket, and `end-check`; `code` is no
   packet), each told only: "Read PROMPT.md in this folder and do it."
   ```
   node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/quality.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F packets
   ```
   ```
   node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/quality.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F app up
   ```
   When every reader has written `verdict.json`:
   ```
   node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/quality.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F app down
   ```
8. The suite, the named tests and all six bars. Then Jet's visit 5, then the same command again.
   ```
   caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/finish.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F verdict
   ```
9. The merge, then what the trial really covered:
   ```
   node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/finish.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F merge
   ```
   ```
   node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/trial/covered.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F
   ```
10. When nothing more is needed from the home:
    ```
    node /Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes/rehearsal58j/finish.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F clean
    ```

If the set misses its shape in step 3: `plan.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58t-zDhT6F scope few` or `scope many`.

## When it's done

`covered.mjs` lists each part of the harness with yes or NO. Some depend on what the agents do and may stay NO: a high-risk
plan refused, a question during the run, and `journeys.md` when no ticket brings a critical journey. Only the unit tests cover those then; say so in
the proof's result.

Every fault goes to implementation/units/30-pilot/findings.md: MIRAI's own as findings, the harness's with its fix. A fix in
`src/` or `registry/` after the trial means that the proof's home is made from the new commit.
