# The trial: the whole chain once, with real agents, on a small idea

It finds what breaks in the harness before the proof. It proves nothing about MIRAI, and its verdict says so. The idea
is open (`idea.md`): one small account page, 3 or 4 tickets. It has its own home (`~/.mirai-probes-u58t-*`) and its own
branches (`r58t/…`), so the proof's home, branch and subject stay untouched.

Run it when 58j's code is joined and the checkout is clean. Differences from the proof: 2 to 6 tickets are accepted, it goes
on when a ticket is stuck, and it merges into `r58t/integration` whatever the verdict. Everything else is the same code,
the real red team included.

`P` is the checkout that holds the finished 58j; `W` is the home that step 1 prints as its last line.

```
P=/Users/jetmir.haxhisefa/Projects/mirai-58j-proof/test/probes
```

## What Jet does

Three short visits to the Terminal. Steps 2, 7 and 13 below.

| When | What | How long (a guess; the sitting measures it) |
|---|---|---|
| Step 2 | publish the branch, log gh in, copy the token | 5 minutes |
| Step 7 | the sitting: read the page, sign | 5 to 10 minutes |
| Step 13 | look at the agents' choices, keep or overturn | 5 minutes |

## The order

1. **Coordinator.** Check, then make the home:
   ```
   node $P/rehearsal58j/prep.mjs --trial --dry-run
   caffeinate -i node $P/rehearsal58j/prep.mjs --trial
   ```
2. **Jet, in Terminal,** with `W` set to that home. The second command opens the browser for GitHub:
   ```
   node $P/rehearsal-r7/publish.mjs $W
   node $P/rehearsal-r7/ghlogin.mjs $W
   node $P/rehearsal-r7/token.mjs $W
   ```
   He should see `pushed r58t/integration …`, `Logged in to github.com`, `token copied: …`.
3. **Coordinator.** The setup with the real red team, about 50 minutes, nobody needed:
   ```
   caffeinate -i node $P/rehearsal58j/setup.mjs $W
   ```
4. **Coordinator.** The planning. When it stops, read why, fix the harness if it is the harness, and go on with `--continue`:
   ```
   caffeinate -i node $P/rehearsal58j/plan.mjs $W
   ```
5. **Coordinator.** Only if the set misses its shape: `node $P/rehearsal58j/plan.mjs $W scope few` (or `many`).
6. **Coordinator.** From here nothing else heavy runs on the Mac:
   ```
   caffeinate -i node $P/rehearsal58j/plan.mjs $W prepare
   ```
7. **Jet, in Terminal:**
   ```
   node $P/rehearsal58j/plan.mjs $W sitting
   ```
   He should see the page, then MIRAI's own screen, and at the end `signed and frozen: …`.
8. **Coordinator.** The run:
   ```
   caffeinate -i node $P/rehearsal58j/run.mjs $W
   ```
9. **Coordinator.** Once, while it runs: stop the harness by its file, then attach a new one. MIRAI's run goes on meanwhile:
   ```
   echo "trying the stop file" > $W/log/proof.stop
   caffeinate -i node $P/rehearsal58j/run.mjs $W --attach
   ```
10. **Coordinator.** The packets and the app, then one fresh agent per folder in `$W/results/quality/` (one per ticket and `end-check`). Each gets its folder and "Read PROMPT.md and do it"; `code` is not a packet:
    ```
    node $P/rehearsal58j/quality.mjs $W packets
    node $P/rehearsal58j/quality.mjs $W app up
    ```
11. **Coordinator.** When every reader has written `verdict.json`:
    ```
    node $P/rehearsal58j/quality.mjs $W app down
    ```
12. **Coordinator.** The suite, the named tests and all six bars:
    ```
    caffeinate -i node $P/rehearsal58j/finish.mjs $W verdict
    ```
13. **Jet, in Terminal:**
    ```
    node $P/rehearsal58j/finish.mjs $W choices
    ```
14. **Coordinator.** The merge, then what the trial really covered:
    ```
    node $P/rehearsal58j/finish.mjs $W verdict
    node $P/rehearsal58j/finish.mjs $W merge
    node $P/rehearsal58j/trial/covered.mjs $W
    ```
15. **Coordinator.** `node $P/rehearsal58j/finish.mjs $W clean` when nothing more is needed from the home.

## When it's done

`covered.mjs` lists each part of the harness with yes or NO. Three depend on what the agents do and may stay NO: a document
refused, a high-risk plan refused, a question during the run. The unit tests cover those with stand-ins only, so say so in
the proof's result.

Every fault goes to implementation/units/30-pilot/findings.md: MIRAI's own as findings, the harness's with its fix. A fix in
`src/` or `registry/` after the trial means that the proof's home is made from the new commit.
