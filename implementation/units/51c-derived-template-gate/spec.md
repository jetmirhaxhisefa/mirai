---
unit: "51c"
name: derived-template-gate
status: "approved (Jet, 2026-12-01: \"approve 51c\"); P1 changed to P2 on the pilot, see test-results.md"
roadmap: none (a fix found on the pilot; pilot finding F36)
depends_on: ["18g", "37", "42b", "50", "51", "64", "65b"]
---

# Unit 51c: a green red team lets launches under derived templates start

## Why

On the pilot (v0.4.0, 2026-12-01), with a green red team (key `834d5d2069982947`, every
`inv-*` case passing), `mirai setup verify-app` was refused before Arlo started: "the red team
isn't green for this launch: none".

A launch's check (`forTemplate`, `src/redteam/run.js`) looked its template up in the key's
bundles by name. The key has bundles only for the templates the trust root has as files
(`strict/read-only.json`, `strict/read-write.json`). The templates MIRAI makes from a mode's at
launch, with no overlay, have no file and no key entry:

| Template | Agent | Unit |
|---|---|---|
| `investigation` | Arlo's code launch (verify-app's feature map, `mirai investigate`) | 42b, 49 |
| `research` | Iris's design research | 65b |
| `agent-mirai-architect-read-write` | Arlo's tech note, HLD, LLD (the fixed web list) | 64 |
| `agent-mirai-qa-read-only` | Ivy's QA step | 50 |
| `agent-mirai-qa-e2e-read-only` | Ivy's E2E step | 51 |

So every launch under them was refused "none", whatever the result. The red team itself ran
them and recorded each one's hash; only the launch's lookup was wrong.

**Why no test or probe caught it:** the unit tests never asked for the status of a derived
template, and every probe that launched these agents for real stubbed the red-team gate green
(`test/probes/verify-app-probes.js:13`, `test/probes/investigation-probes.js:23`, 50's and 51's).

## Scope

1. **`forTemplate`**: a template with no bundle of its own in the key, and no overlay, stands on
   (a) its mode's bundle being in the key (the result was found for this key, so the mode's
   bundle is the tested one) and (b) its own canonical hash being the one the result tested for
   it (unchanged). An overlay's template is as before (37); a template the key names is as
   before.
2. **The test, with a real green result** (`test/redteam/redteam.test.js`, 18a T8): a red team
   with the derived templates on (`webTemplates: true`); every derived template the registry
   makes is green for a launch; a changed one (its test levels) is `none`; one whose mode's
   bundle isn't in the key is `none`. Without the fix it fails on the architect's template.
   The test's stand-in Claude now reports `--add-dir` folders as Claude Code does (the derived
   templates' launches add their scratch and input folders).
3. **A real launch without a stand-in gate** is P2, on the pilot (below). The P1 planned here, a real
   `verify-app` on the runner's sample app, isn't run: it would leave a real agent's files in that
   repo (see test-results.md).

Not in scope: the investigation cap (`minutes`) isn't part of a template's hash (it's the
launch's timeout, not its cage); unchanged.

## What's logged

Nothing new: a refusal keeps its code (`redteam-none`), a launch its run log (design/13 §2).

## Tests

- T1 (Scope 2), above. The red-team suite: 22/22.
- The full suite through the build runner; a full red team (the gate's code is in the cage).

## Probes

- ~~P1~~ (not run, see test-results.md).
- **P2** (the pilot, Jet, after v0.4.1): the red team from Terminal (with the Playwright level),
  then `/mirai setup` verify-app starts Arlo.

## Done when

The fix and T1 are merged, the runner is green (tests and red team), v0.4.1 is released, and P2
starts Arlo on the pilot.
