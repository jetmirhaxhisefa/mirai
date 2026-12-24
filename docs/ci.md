# MIRAI's CI

Unit 30a (D-63). MIRAI's repo runs its unit tests on GitHub, each on Node 22 (MIRAI's minimum) and Node 24:

- **Ubuntu:** on every pull request and every push to `main`. A PR merges only when both Ubuntu
  jobs are green. They take about 2 minutes.
- **macOS:** after a merge to `main`, and on a pull request that isn't a draft, in 4 parts on Node 24.
  It doesn't block anything: GitHub's Macs are sometimes not available. It is the only job that runs
  the tests of real launches.

On your Mac, `node scripts/mac-tests.mjs` runs the test files that need one, one at a time; with
`--changed <ref>`, those that reach code changed since then. Ubuntu skips these tests, so a green
Ubuntu job says nothing about them.

As the repo's admin, you can merge past a red or stuck check. The workflow is
`.github/workflows/ci.yml`:

- its actions are pinned to commit SHAs;
- its permissions are read-only;
- it has no secrets;
- for pull requests, it uses only the `pull_request` trigger.

## What CI proves, and what it doesn't

GitHub's machines have no Docker on macOS, no Claude Code, and none of your keys. Ubuntu has no
`sandbox-exec`. So CI runs every test that needs none of these.

**The build runner's `tests` job on your Mac stays the full check** (`docs/build-runner.md`), and
each unit's done-when still names it. CI is the fast gate, and the place a Linux slip shows up
first.

## Tests that need something

A test that needs Docker, the cage, a real Claude Code or macOS says so:

```js
import { needsTest } from '../helpers/needs.js';

const dockerTest = needsTest('docker', 'runs the sample app\'s image');
dockerTest('T5: …', async () => { … });
```

- **Where the thing is missing,** the test is skipped with that reason. The skip is detected
  (`docker info`, `/usr/bin/sandbox-exec`, `claude --version`, the system), never read from an
  environment variable.
- **Each CI job ends with "left out, and why":** the skipped tests, grouped by need. On your Mac
  with Docker running, the list is empty.
- **To print it locally:**

  ```bash
  MIRAI_LEFT_OUT=/tmp/left-out.jsonl npm test; node test/helpers/left-out.js /tmp/left-out.jsonl
  ```

The needs are `docker`, `cage`, `claude` and `macos`. Use `macos` only for a test of code that
P01 (`design/11`) will move into the operating-system module.

## The operating-system module

`src/os/index.js` answers everything that depends on the system: where MIRAI's home is, which
sandbox runs the cage, and how paths are compared. On macOS it gives today's answers. On any
other system it says "not supported yet", and never guesses.

**New code asks the module.** `test/os/guard.test.js` fails on a new system check outside
`src/os/`: `process.platform`, `darwin`, `Library/Application Support`, `sandbox-exec`, `/private/tmp` or
`/Users/`. The checks from before 30a are listed there with their count. P01 empties the list, and
the list only shrinks.

## The CI check in your project: `mirai-verify` (unit 54)

The sections above are about MIRAI's own repo. This one is about **your project's** CI: one check,
`mirai-verify`, that runs on every pull request (GitHub) or merge request (GitLab) into the
integration branch or an epic branch, and says whether MIRAI's rules hold for it.

### What it checks

`mirai ci verify` judges the MR from git objects only, with everything it trusts read from the
integration branch's commit: the config, the protected paths, the secret patterns, the lock and the
keys. Nothing from the MR is run. The MR gets one kind, and its rules:

| Kind | What it is | Green when |
|---|---|---|
| `human` | a person's PR, no MIRAI trailer | no secret, no MIRAI file (`.mirai/framework/**`, the lock, `.mirai/ci/**`, the launcher, any workflow file MIRAI owns), nothing too large |
| `ticket` | a ticket MIRAI built | the branch record, the review, gate and QA proofs match the code, signed with listed keys; records only after the gate |
| `handed-over` | a branch given to you (`mirai handover`) | MIRAI's commits up to the handover, yours after it get the secret scan (docs/pre-push.md) |
| `epic` | an epic branch into the integration branch | every commit is accounted for (the record, each land and its proofs, syncs, your accepts and re-attests) |
| `key` | a key MR (`mirai key publish`, `mirai key revoke`) | only `.mirai/keys/` changes; each new key has its claim, signed by that key; each revocation names `retired` or `lost` |
| `update` | an update MR (`mirai init --refresh`) | your signed update record names the new lock, the framework matches it, the version doesn't go back |
| `ci` | a CI MR (`mirai ci setup`) | your signed CI record names the lock and the CI files; only CI files, the lock, `[ci]` and a Renovate config change |
| `docs` | a docs MR (`docs/<initiative>`) | only the initiative's folder under the docs root (and its ADRs); "documents only; your approvals are checked by mirai docs merge" |

**Committing an update (unit 55, F145):** MIRAI's pre-commit hook verifies the update record
`mirai init --refresh` wrote (`.mirai/records/_mirai/update-<version>-<digest>.json`) and the CI
record `mirai ci setup` writes, against the committed keys. A copy from before unit 55 refused the
update record as "not a record MIRAI writes", and the hook that runs is the committed copy's, so
the first update from such a copy takes two commits: the framework and the lock first
(`git restore --staged .mirai/records/_mirai`, then commit), then the record (`git add
.mirai/records/_mirai`, then commit). Both ride in the one update MR.

Each red finding names its rule (`secret`, `mirai-files`, `no-proof`, `stale`, `foreign`,
`lost-key`, `launcher`, …), the commit or file and what to do. Exit 0 is green, 1 red, 2 a setup or
usage error (the host shows it as a host error, never as red).

Every result carries `base`, `head` and `verifier` (MIRAI's version and lock digest), so a
difference between the host and your laptop is explained (below).

### Setting it up: `mirai ci setup`

In your terminal, on an up-to-date integration branch:

```bash
mirai ci setup
```

It renders the CI files for your host, adds them to the lock, sets `[ci] host_checks = true`, adds
MIRAI's CI files to an existing Renovate config's `ignorePaths` (it never creates one), signs a CI
record with your key, commits all of it as your commit on `mirai/ci-setup-<digest>`, pushes that
branch and opens an MR into the integration branch. **It never pushes to the integration branch
itself.** Merge the MR with `mirai review-mr --ci <number>`.

- **GitHub:** `.github/workflows/mirai-verify.yml`, the launcher. GitHub runs a
  `pull_request_target` workflow from the **default branch**, so when your default branch isn't the
  integration branch, put the same file there after the merge; `mirai ci setup` prints the exact
  commands, and `mirai doctor` shows "waiting for the default branch" until it's there.
- **GitLab:** `.mirai/ci/gitlab-verify.yml`, and one line in `.gitlab-ci.yml`'s `include:` (no
  other line changes). An `include:` MIRAI can't edit safely (a string, a flow list) stops setup
  with the exact line to add yourself.
- `mirai ci setup --tests` adds the optional test job (below).
- `mirai init --refresh` renders the CI files again when MIRAI's template changes; the change rides
  in the refresh's update MR.

The launcher is MIRAI's own file, pinned: actions by full commit SHA, the GitLab image by digest,
`permissions: contents: read`, no secret, no cache, every event field through `env:`, quoted. The
PR's code is fetched as data and never checked out or run; the check runs the integration branch's
own framework copy. A launcher that differs from the lock makes the check red (`launcher`).

### Where it runs, and what it doesn't cost

- **GitHub:** a `pull_request_target` job of about 30 seconds, 5 minutes at most
  (`[ci] timeout_minutes`). The check run is named `mirai-verify`.
- **GitLab:** a merge-request pipeline job, `GIT_STRATEGY: none`, on `node:22-bookworm` pinned by
  digest.
- No CI at all (a free plan): `review-mr` and `merge` run the same check on your laptop before
  every merge, so the gate holds anyway. `mirai doctor` shows the merge gate as `not set up`,
  `waiting for the default branch`, `advisory` (the check runs but the branch doesn't require it),
  `enforced` or `unknown`.

### Before every merge: the check here and on the host

`mirai review-mr`, `mirai merge` and MIRAI's land run `mirai-verify` locally on the MR's head from
the host's integration tip, and read the host's own result:

| On the host | Here | What happens |
|---|---|---|
| green | green | the merge goes on |
| red (the job's own marker) | any | refused: "mirai-verify is red on the host: <rule>" |
| any | red | refused: "mirai-verify is red here (too): <rule>: <why>" |
| pending | green | wait (refused for now) |
| green on another head | green | refused: the check ran on another head |
| host error (cancelled, timed out, never started, exit 2) | green | goes on, with "mirai-verify couldn't run on the host (<reason>): your local result decides" |
| not set up | green | goes on, with the note |

When the host is green and your laptop red, the packet says what differs: "CI checked base abc, you
checked def: re-run the job", "a key was revoked since", "CI ran MIRAI 0.4.0, you run 0.4.1". Only
when base, head and verifier are all the same does it say "the host's check may be faked".

Each check is logged in the journal (`ci_checked`: the host's state, yours, the first red rule, the
kind and how long it took); a red on a MIRAI ticket's MR also logs `ci_bypass`.

### The optional test job

Off by default (`[ci] tests = false`). `mirai ci setup --tests` renders `mirai-tests` (GitHub: its
own `pull_request` workflow, read-only, the PR head; GitLab: a second job), which runs `mirai ci tests`. The commands come from
the integration branch's config, never the PR's. A MIRAI ticket's MR is compared with the known
failures signed in its gate proof; a person's PR or an epic MR runs the merge-base first, then the
head, and only a new failure is red. Levels the runner can't run (a compose service without Docker,
QA commands, script levels) are listed as left out. It compares by level, not by test ID.

### Keys

Any listed, non-revoked person's key counts for a decision, locally and in CI, never "the key of
this Mac" (docs/signing.md). A machine key signs MIRAI's records, never a decision.

### A key revoked as lost, in an open epic

A land whose proofs a `lost` key signed can't be re-proven without rewriting the epic branch, so
the epic MR is red with `lost-key`, naming each land. In your terminal:

```bash
mirai epic reattest <EPIC>
```

For each such land it runs the project's checks once at the land's head; a pass mints a fresh gate
proof with this laptop's machine key; your signed re-attest record names each land. Both are
committed on the epic tip and pushed. A failing check commits nothing.

## The rule CI applies to a handed-over branch (unit 54)


Unit 46 (D-50) gives a ticket's branch to you with `mirai handover`. The `mirai-verify` check
judges it exactly as the pre-push hook does (`src/hooks/pre-push.js`,
docs/pre-push.md), from the integration branch's keys only:

- a branch whose `.mirai/records/<ticket>/handover.json` verifies where it sits (signed by a
  person's key, committed right after its `at_sha`, adding only that file, unchanged since) passes
  as a human branch: the commits up to the handover commit are checked as MIRAI's, the ones after
  it get only the secret scan, and no proof is needed;
- once `owner-commits.json` is there (`mirai handback`), the branch is MIRAI's again: the commits
  it names need no trailer, every other commit does, and the review and gate proofs must match;
- a handover or owner-commits record that doesn't verify is `bad-record`, and fails.
