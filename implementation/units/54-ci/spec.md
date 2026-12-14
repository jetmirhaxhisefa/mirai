---
unit: "54"
name: ci
status: "Spec for review; not built, not merged. Outcome, users, scope, the free-plan rule, the optional test job and the folded findings are Jet's decisions of 2026-12-11 (the unit's brief); GitLab is in 54 (Q-3 of the brief = A). Every other choice is mine and marked as such. Developer-review fixes 2026-12-11: 54-47..54-59 and amended rows marked (dev review 2026-12-11), Q-5 answered A. Check 2 against 53 as built (unit/53-build fd61211): 54-60..54-68 and amended rows marked (check 2, 2026-12-11)."
roadmap: row 54 (R2-C5, TL2-13, R3-M10, TL3-13, AR3-4, AR3-5, AR3-10, AR3-11; 09 §4 row 10), with findings F125, F134, F135, F137, F140; open facts G11 and G28 (design/05 §G); unit 26a's handed-on items (the entropy rule, bypass counting M9); unit 26b's diff coverage (G7)
depends_on: ["06", "25a", "26a", "26b", "29b", "29d", "43", "46", "47", "51", "53"]
---

# Unit 54: CI and team keys

## Why

Until now the only gate on a MIRAI MR is on Jet's Mac: the pre-push hook, `review-mr` and his
typed merge. Two things change that:

- **Unit 53:** MIRAI merges proven tickets into epic branches by itself. The epic MR that Jet
  merges carries several tickets' code, records and lands. A second check that doesn't run on
  the machine that did the work is worth having.
- **After the MVP, Thudos has several developers** (Jet, 2026-12-11). Their MRs, keys and
  approvals meet on one host. A colleague can't run Jet's `review-mr` for him, and a colleague's
  plain PR must not turn red because MIRAI is installed.

The bar (Jet's success lines): on the sample app, on GitHub and on GitLab, these go red: a commit
tampered with after review, a forged proof, a revoked key's proof, a PR that edits the workflow
(judged by the trusted workflow, not the PR's). A colleague's plain PR stays green. With two
developers' keys, an approval by either passes, and one by an unlisted or revoked key fails.
`review-mr` refuses to merge a red check. `doctor` says "advisory" on a free plan, and names the
one setting to turn on where the plan allows required checks. **MIRAI never needs a paid plan.**

> **Any time, not only at night** (Jet, 2026-12-11; 53-40). Nothing in 54 reads the clock or a
> time window. CI runs when the host sends an event; `review-mr` reads it whenever it is asked.
> Requirement 54-46 checks this.

## Clash check (2026-12-11; done before writing)

Compared against: unit 53's merged spec (`main`, 1d489be) and its build branch `unit/53-build`
(53-41, `src/epic/chain.js`, `src/epic/sync.js`), roadmap rows 53–58 and the Milestone A and C rows
(`design/07`), `design/09` P47 and P48, `docs/ci.md`, `src/sign/key-rule.js`, `src/doctor/checks.js`
(the merge-gate check), D-15, D-17 and D-56 (`design/04`), `design/01` §11, `design/05` G7, G11 and
G28, `design/16` §3.4, and the hosts' documentation as of today.

| # | What clashes | How 54 resolves it |
|---|---|---|
| C1 | **GitHub changed `pull_request_target`** (changelog 2025-11-07, in force since 2025-12-08): its workflow file and checkout ref always come from the repo's **default branch**, whatever the PR's base. Row 54, D-15 and the brief say "the integration branch's workflow". On the sample app the two are the same (`main`). On Thudos they aren't: the default branch is `main`, the integration branch `mirai/pilot`. | The workflow on the default branch is a **fixed launcher** with no MIRAI logic: it checks out the integration branch (named in the launcher, and checked against the integration branch's config) and runs **that branch's** framework copy (`.mirai/framework/bin/mirai.js`, zero dependencies) on the PR head, read as data (54-15). The launcher's bytes are in the integration branch's `mirai.lock`; a launcher that differs fails the check (54-16). Where the default branch is the integration branch, "the integration branch's workflow" holds literally. Thudos before the MVP merge: Q-3. |
| C2 | **GitHub blocks `pull_request_target` in public repos by default from 2026-12-02** (changelog 2026-11-02; private and internal repos aren't affected). | The sample app and Thudos are private: nothing to do. For a public repo, `doctor` names the Actions event policy that allows the launcher (54-26). No fallback to the `pull_request` trigger for `mirai-verify`: a PR controls that trigger's workflow. |
| C3 | **`actions/checkout` v7 refuses fork PR code under `pull_request_target`** (changelog 2026-06-18). | `mirai-verify` never checks out the head: it fetches the PR's head ref into a bare folder with plain `git fetch` and reads it as objects. Nothing from the head is executed, so `allow-unsafe-pr-checkout` is never set (54-17). |
| C4 | **53's epic chain reads Jet's journal** for two things CI can't see: a sync that needed Jet (`epic_unblocked`, his signed line after `mirai epic sync --accept`, `src/epic/sync.js:115` in 53 as built) and the `landed`/`epic_synced` lines. 53-41 already lets lands be checked from the repo alone (`proven`), and a clean sync is checked by its tree; the accepted merge isn't (its tree is a hand-resolved conflict). In CI it would be `foreign`. | **Change needed in 53 (recommended while 53 is being built):** `--accept` also commits a signed record on the epic branch, `.mirai/records/<EPIC>/accept-<n>.json` (`epic`, `merge_sha`, `parents`, your key, a decision), right after the accepted merge, and `epicChain` accepts the merge when that record verifies. **Built in 53 (check 2, 2026-12-11):** `src/epic/accept.js`, fields `merge_sha`, `epic_tip`, `integration_tip`, `integration_branch` (not `parents`), signed `decision: true`; `acceptSync` (`src/epic/sync.js:88-121`) commits it, the chain reads it (`chain.js:63-69`); see 54-61. 54 still makes `epicChain` callable without a store (`{ root, env, repoId, keys, events: [] }`), as CI has no journal (54-11). |
| C5 | **The machine key in CI.** 53 lets MIRAI land with its machine key; the epic → integration merge must need a person. But Jet's signed `epic-merge` approval is a journal line written at merge time, after CI ran; CI can never see it. | CI accepts the machine key for **records** only (branch and epic records, proofs, sync records), never for a **decision** (handover, owner-commits, an accepted sync, a MIRAI update): those verify with `decision: true`, which refuses a machine key (`src/sign/sign.js:64`). An automatic plan approval (55, clash C1) is a machine-signed record that verifies only with its developer's human-signed opt-in. A land is a host merge commit plus machine-signed proofs on its second parent; CI checks both from the repo (54-10). The human gate for the integration branch stays the merge itself (`review-mr <EPIC>`, typed key; 53-30), which now also requires a green `mirai-verify` (54-27). No code path in `mirai-verify` reads a signature as "allowed to merge into the integration branch" (guard test, 54-10). P47 (auto-merge) stays post-MVP and is not prepared here. |
| C6 | **53's records-only commit.** A ticket's head is the commit that adds its proofs; the gate proof's `head_sha` is the code commit below it (53-14 (2)). F125: `mirai trace` at that head looks lost. | The code hash ignores `.mirai/**`, so it is the same at both commits. `mirai-verify` checks that every commit after the gate proof's `head_sha` touches only `.mirai/records/<ticket>/` (54-8). F125 is fixed in `trace` (54-40). |
| C7 | **Landed tickets' records on the epic MR.** The epic MR's diff holds every landed ticket's records, fix rounds (`fix-<n>/`, 53-27) included; their proofs start at the epic tip they were built on, not at the integration branch. | The epic MR is checked ticket by ticket: each land's second parent with `checkProofs` (53-12's parent base, `ticketStart`), as `provenWith` does (54-10). The records folder of a landed ticket is never checked as one ticket's diff. |
| C8 | **Two laptops' machine keys** (53-41): each laptop signs with its own machine key; "every committed `.machine.pub` verifies". | Unchanged in CI: any listed, non-revoked machine key verifies a record. A new key, human or machine, is counted only once it reached the integration branch through a key MR (54-29, Q-1). |
| C9 | **Ticket MRs target the epic branch** (53-13). Row 54 speaks of stacked MRs and "the stack root"; D-15 makes CI on a stacked MR advisory. | Lone-ticket stacking is post-MVP (P48), so 54 has no stack rules. The launcher triggers on MRs into the integration branch **and** into epic branches (`git.epic_branch_pattern`). A ticket MR into an epic branch is checked against the integration branch's keys and lock, and its record's parent must be on the target (54-8). It is advisory everywhere (no host rule on `epic/*`, 53's "moved out"); MIRAI's land now waits for it (54-28). |
| C10 | **53-9's "never landed" list** has `.mirai/keys/**`, `.mirai/framework/**`, the lock and auto-run paths, not MIRAI's own CI files. A plan that declares `.github/workflows/mirai-verify.yml` could land a changed launcher in an epic branch. | 54 adds MIRAI's CI files (the launcher, `.mirai/ci/**`, the `mirai-verify` job of `.gitlab-ci.yml`) to the land's refusal list and to `mirai-verify`'s own check (54-12). No change in 53's code; 54 extends the list. |
| C11 | **D-15: "an MR you label as a MIRAI update"** passes the lock check. Anyone with triage rights can set a label. | Replaced (mine): `mirai init --refresh` commits a signed update record (your key, a decision) naming the new lock's digest; CI checks the signature, the digest and that the framework matches it (54-13). |
| C12 | **D-56 / `design/01` §2: "`mirai-verify` checks every approval's signature and content hash" on a docs MR.** Unit 38 kept document approvals in the journal; nothing is committed. | CI checks a docs MR's shape only (documents and nothing else, no key, no code path); the approvals stay `mirai docs merge`'s gate (54-14). D-56 is corrected in the build PR. Committing approvals is not in 54. |
| C13 | **G11 and G28: "the required check is bound to `mirai-verify` by name and app, so a same-named check from a PR can't satisfy it."** On GitHub both the real check and one a same-repo PR's own workflow would post come from the GitHub Actions app, and a same-repo `pull_request` workflow can ask for `statuses: write`. So binding by app doesn't tell them apart; only a custom app with a private key would, which needs a secret. | Expected answer to G11/G28: **no**. Probe P1 settles it on the sample app. The design doesn't rest on it: `review-mr` and `merge` re-run the same verification locally before every merge (54-27), so a faked green check never merges through MIRAI; and `mirai-verify` itself fails any PR that adds or changes a workflow (54-12). `doctor` says so in its "required" line (54-25). |
| C14 | **Free plans.** Thudos's org is GitHub Free with a private repo: branch protection and rulesets are refused ("Upgrade to GitHub Pro…", design/05 Q21). Row 54 assumed required checks. | On a free plan the check is **advisory**; `review-mr` and the signed merge stay the gate (Jet). `doctor` reports `advisory` and, where the plan allows, the one setting (54-25). |
| C15 | **GitLab has no `pull_request_target`.** A merge request pipeline runs the `.gitlab-ci.yml` of the MR's source branch, so the MR controls its own check. | The job runs no MR code and needs no variable; it fetches the integration branch's framework itself (54-20). Where the pipeline definition lives is a product choice: in the repo (advisory, simple) or in a small second project (a real gate on GitLab Free): Q-2. Today's adapter counts a **skipped** pipeline as passed (`src/ship/gitlab.js:221`); 54 stops that for the merge (54-23). |
| C16 | **Row 54's test job** runs on every PR and re-runs the gate; the brief makes it **optional, off by default**. Row 54 and 17b's note also ask where its baseline comes from (AR3-11 vs the signed gate record, 01 §8). | Off by default, per project (Jet). When on: for a MIRAI MR it compares with the known failures **signed in the gate proof** (one baseline home, no second baseline run); for a person's PR it runs the integration branch's merge-base in the same job (54-36). |
| C17 | **Milestone C's exit:** "CI `mirai-verify` is green on every MR". With Q-3's recommendation, Thudos has no CI before the MVP merge. | C's evidence on Thudos becomes the same check run by `review-mr` (its result logged per MR, 54-27), and CI on the sample app. The build PR updates the row. Rows 55–58: 55's "merge-gate mode known" is met by 54-25's states (advisory counts as known); 56 reads 54's log lines (bypass count, M9); 57 and 58 don't touch CI. Milestone A's row (the MR lands in the private sample app) is unchanged. |
| C18 | **Roadmap row 26 hands 54 the entropy rule** of the secret scan, "to be tuned on real repos", and bypass counting (M9); row 26b hands it **blocking diff coverage** once G7 is settled. | All three are in 54, kept small: the entropy rule warns and never blocks (54-42); a red `mirai-verify` on a MIRAI branch is logged as a bypass (54-43); diff coverage blocks only where a project sets a minimum (54-44). |
| C19 | **`design/16` §3.4** asks unit 54 to "check first what it allows" for a machine-signed merge into an epic branch. | Answered by C5 and 54-10. |

**Changes needed in 53:** one, C4 (the committed accept record). **Done in 53** (check 2,
2026-12-11; 54-61). C10 and 54-28 extend 53's land from 54; check 2 found three more places where
54 changes 53's code: the rebase's back-dated signature (54-62), the epic tip check (54-63) and the
machine-key hints (54-64).

## What is built already (verified 2026-12-11 on `main`, 1d489be, and `unit/53-build`, 5bd3465)

These are **not** rebuilt; 54 builds on them.

| Part | Done in | Where (verified) |
|---|---|---|
| The push check: scope (trailer, committer, records, registry), trailer mix, merge commits, branch record, handover and owner-commits, proofs, the secret scan; everything from the integration branch's commit | **26a**, 46 | `src/hooks/pre-push.js:88-218` (`prePushCheck`); needs a store today (`openStore`, `snapshot`) |
| The proof check: code hash recomputed from the commit, every records file verified, review + gate (+ qa since QA_CUTOFF), trace pass; no store, no private key | **25a**, 43, 51; 53 (parent base) | `src/proofs/check.js:27-98`; 53: `ticketStart`, `fix-<n>/` folders |
| The normalized-patch hash over `gate.code_paths`; a code_paths that hides a protected path is refused | **25a** | `src/proofs/hash.js:31-94`; `check.js:28-30` |
| Keys read from a commit: human and machine `.pub`, revocations (unreadable = revoked from the start), cached by tree | **06**, 29b | `src/sign/keys.js:243-299` (its header already names "a commit id for CI's base commit, unit 54") |
| Signature check: unknown key, machine key on a decision, revoked at or before `ts` | **06**, 29b | `src/sign/sign.js:53-74` |
| The key-change rule (key-only commit by a person, add or revoke only) | **06** | `src/sign/key-rule.js:9-19`; **not called anywhere yet** |
| Secret scan over a range, fixed-prefix patterns and the token | **26a** | `src/hooks/secrets.js:20` |
| Handover / owner-commits records verified where they sit | **46** | `src/store/handover-record.js:67, 80` |
| The gate proof signs the baseline's known failures per level | **26b**, 17b | `src/proofs/record.js:293-297` (`baseline.known_failures`) |
| Merge refuses CI `failed` and `pending`; reads the host's checks | **29d** | `src/review/merge.js:61-62`; `src/ship/host.js:268-271` (check runs), `340-345` (`ciState`); GitLab: `src/ship/gitlab.js:264` (skipped and manual count as passed) (lines as in 53's build, check 2, 2026-12-11) |
| The epic chain, with lands proven from the repo alone (53-41) | **53** (build) | `src/epic/chain.js` on `unit/53-build`: `epicChain` (needs `store` today: `checkout`, `gitEnv`, `repoId`, `branch`), `provenWith` (needs `store` and `trust`) |
| The committed accept record (C4) (check 2, 2026-12-11) | **53** (build) | `src/epic/accept.js` (`acceptCommit`, `verifyAcceptRecord`, `decision: true`); `src/epic/sync.js:88-121`; `test/run/sync.test.js` 53-24 |
| An epic ticket's push check reads its commits from its record's parent (check 2, 2026-12-11) | **53** (build) | `src/hooks/pre-push.js:226-235` (`epicParentOf`); `src/store/branch-record.js:140` (`ticketStart`) |
| The land's own-files list (53-9) (check 2, 2026-12-11) | **53** (build) | `src/run/land.js:38` (`OWN_FILES`) plus the registry's auto-run paths; `codeCommitOf` (`land.js:50`, the records-only commit) |
| The epic tip check (53-23) (check 2, 2026-12-11) | **53** (build) | `src/epic/tipcheck.js`; the `tip-unchecked` rule `src/epic/merge.js:66` |
| A runnable MIRAI on the integration branch: `.mirai/framework/bin/mirai.js`, Node built-ins only, hashed in `mirai.lock` | **11**, 12 | `src/install/init.js:86-94`; Thudos's `mirai/pilot` has 593 framework files |
| `doctor`'s merge gate: a fixed yellow "local-only … CI comes with unit 54" | **29** | `src/doctor/checks.js:331` (53's build) |
| MIRAI's own CI pattern: actions pinned to SHAs, `contents: read`, `persist-credentials: false`, no secrets | **30a** | `.github/workflows/ci.yml` |

## Reference repos (`~/Projects/mirai-sources`, read-only)

None of the five main repos verifies signed records in CI or gates merges on a free plan; pstack's
owner merges by hand and bmad-loop has no CI gate. No verdict to record (checked by search for
`pull_request_target`, `required status`, `rulesets` and `.gitlab-ci.yml`: no hits beyond their
own test workflows). The hosts' own documentation is the reference here (C1–C3, C13, C15).

## Scope and decisions

Each requirement has a number (54-1 …) and a "Done when" with its test. Decisions are mine unless
marked "Jet".

### 1. One verification, three callers

| # | Requirement | Done when |
|---|---|---|
| 54-1 | **`verifyMr({ root, env, repoId, base, target, head })`** in `src/ci/verify.js`: pure, git objects only, no store, no network, no private key, no project code run. `base` is the integration branch's commit; everything trusted comes from it (config, registry, protected paths, keys, revocations, lock, `code_paths`, the trailer, the committer, `git.epic_branch_pattern`). `target` is the MR's base branch name and commit; `head` the MR's head commit. Returns `{ ok, kind, outcome, why, hint, tickets: [...], findings: [...] }`. The push check's rules move into a shared `scopeOf()` that `prePushCheck` and `verifyMr` both call, so they can't disagree (design/12 §1) | `test/ci/verify.test.js`: a fixture repo per kind (54-7..54-14); `prePushCheck`'s tests unchanged and green; a guard test that `src/ci/verify.js` imports nothing that opens a store, spawns a process other than git, or reads `~/` |
| 54-2 | **`mirai ci verify --base <sha> --target <branch>:<sha> --head <sha> [--json]`**, the CLI for CI (renamed from `mirai verify`, which is unit 40's document verifier, `src/cli/commands/verify.js`; mine, (dev review 2026-12-11)). Exit 0 green, 1 red, 2 a usage or setup error (red on the host). Prints one line per finding: the rule, the commit or file, the hint. `--json` for the job summary. Pinned git as everywhere (D-54). It refuses to run from a checkout whose `.mirai/framework` doesn't match `base`'s lock | `test/cli/verify.test.js`: the three exits, the lines, `--json`'s shape |
| 54-3 | **`review-mr` and `merge` call the same function** before every merge (ticket, direct and epic), on the host's head and the integration branch's host tip, and refuse on red: "mirai-verify is red here too: <finding>". It runs whether or not the project has CI (mine: it is the gate on a free plan) | `test/review/merge.test.js`: a forged proof at the head → refused before any host call, with the finding |
| 54-4 | **The secret scan** runs in `verifyMr` over `merge-base(base, head)..head` (into an epic branch: `merge-base(target, head)..head`, 54-60 (check 2, 2026-12-11)) for **every** MR (a person's too), with the integration branch's patterns. The login token is not in CI (it is a secret); the scan's token rule stays local (mine) | Same file: a seeded AWS-key shape in a colleague's plain PR → red, the pattern and file named, never the value |
| 54-5 | **Limits:** at most 10 000 commits and 64 MB scanned, as the hook; over that → red `too-large` with the hint "split the MR". `mirai-verify` finishes in under 2 minutes on the sample app (measured in R1) | Same file: the limits; the rehearsal's timings |
| 54-6 | **No time rule** in `verifyMr`, its callers or the workflow (54-46) | — |

### 2. What each kind of MR must show

`verifyMr` sorts the MR by the commits in `merge-base(base, head)..head` and the target, the
push check's scope rules (fail closed, D-15), then applies that kind's rules. **For an MR into an
epic branch the commits judged are `merge-base(target, head)..head`** (a ticket MR: its record's
parent up to the head, as 53's push check reads it; 54-60) (check 2, 2026-12-11). The kinds:

| # | Requirement | Done when |
|---|---|---|
| 54-7 | **A person's plain PR** (no trailer, no MIRAI committer, no records file, not a registered branch): only the secret scan and 54-12's "MIRAI's own files" rule. A change to `.mirai/keys/**` makes it a key MR (54-29) | `test/ci/verify.test.js`: a colleague's branch with two commits to app code → green, `kind: 'human'`; the same with a commit to `.mirai/framework/x.js` → red `mirai-files` |
| 54-8 | **A ticket MR** (into the integration branch for a direct or lone ticket, or into an epic branch): as the push check (no merge commit, one ticket's trailer on every commit, the branch record first and verified) plus: `checkProofs` passes at `head` (review, gate, qa; trace pass); the gate proof's `head_sha` is an ancestor of `head` and every commit after it touches only `.mirai/records/<ticket>/` (C6); its `base_sha` equals the record's parent (53-12); the record's parent is an ancestor of the target's tip (a ticket built on what is in the epic branch); the target is the integration branch or matches the epic pattern | Same file: **a commit added after the proofs** (a tampered head) → red `stale` naming the commit; **a proof whose signature is edited** → red `bad-record`; a proof for another hash → `stale`; a records-only commit after the code → green; a parent not on the target → red `parent-off-target` |
| 54-9 | **A handed-over or taken-back ticket** (unit 46): exactly as `docs/ci.md`'s rule and the hook (commits up to the handover checked as MIRAI's, yours after it only the scan; owner-commits' range needs no trailer; a record that doesn't verify where it sits is `bad-record`) | Same file: handed over → green `handed-over` with "MIRAI review covers up to <at_sha>"; a moved handover record → red |
| 54-10 | **An epic MR** (head branch matches the epic pattern, target the integration branch): `epicChain` from the repo alone (54-11) has no `foreign` commit; each land's second parent passes 54-8's proof rules at that head (C7), its records signed by any listed, non-revoked **human or machine** key (a key revoked as `lost`: 54-50 (dev review 2026-12-11)); the epic record verifies; the protected paths the tickets changed are listed in the result (53-9's list). A machine key is accepted for records only (C5): handover, owner-commits, accept and update records verify with `decision: true`. A guard test: no call in `src/ci/` verifies with a machine key and `decision: true`, and nothing in `verifyMr`'s result can be read as a merge approval | `test/ci/verify.test.js`: a 3-ticket epic made by 53's helpers → green; a commit pushed by hand to the epic branch → red `foreign`; a land whose proofs are signed by a key not on `base` → red; lands by **two machine keys** (two laptops) → green; the guard test |
| 54-11 | **The chain without a store** (C4): `epicChain({ root, env, repoId, keys, events: [] , proven })`; the host integration ref is `base`. An accepted sync merge passes when its committed accept record (C4) verifies with a **human** key; without one it is `foreign` with the hint "accept it: mirai epic sync <EPIC> --accept". 53 added the record (54-61), so 54 only makes `epicChain` and `provenWith` storeless (check 2, 2026-12-11) | `test/run/chain.test.js`: an accepted merge with the record → passes with no store and no journal; with the record signed by a machine key → foreign; no record → foreign with the hint |
| 54-12 | **MIRAI's own files** are changed only by a MIRAI update MR (54-13) or a key MR (54-29): `.mirai/framework/**`, `.mirai/mirai.lock`, `.mirai/ci/**`, the launcher `.github/workflows/mirai-verify.yml`, the `mirai-verify` job in `.gitlab-ci.yml` (54-20), and any other file under `.github/workflows/` **added or changed** in a MIRAI-scoped MR. Elsewhere → red `mirai-files`. The land refuses the same paths (C10; 53-9's list grows) | `test/ci/verify.test.js`: **a PR that edits `mirai-verify.yml`** → red, and the check that ran is the base's (R1 shows it on the host); a ticket MR adding `.github/workflows/x.yml` → red; `test/run/land.test.js`: a ticket diff with the launcher → `land-refused` |
| 54-13 | **A MIRAI update MR** (`mirai init --refresh`): the refresh commit carries `.mirai/records/_mirai/update-<version>-<lock digest, 12 hex>.json` (the digest in the name so a re-render at the same version doesn't collide; mine, (dev review 2026-12-11)), signed with your key (a decision; typed in your terminal as today's refresh), naming the new lock's digest and version. `verifyMr` checks: the record verifies with a human key on `base`; the head's lock digest equals it; every framework file at `head` matches the head's lock; the version is not older than `base`'s. Nothing else in the MR. The red-team and trust rules are unchanged (the next run re-checks them) | Same file: a refresh MR → green `update`; one framework file edited after the refresh → red `lock`; the record signed by a machine key → red |
| 54-14 | **A docs MR** (`docs/<initiative>`, `Mirai-Docs` trailer): only the initiative's folder under the docs root changed, no code path, nothing under `.mirai/` but its records; the result says "documents only; your approvals are checked by mirai docs merge" (C12) | Same file: a docs MR → green `docs`; one touching `src/` → red |

### 3. GitHub: the launcher on the default branch

| # | Requirement | Done when |
|---|---|---|
| 54-15 | **The launcher** `.github/workflows/mirai-verify.yml`, rendered by `mirai ci setup` (54-19), job name `mirai-verify`: `on: pull_request_target` with `types: [opened, synchronize, reopened, edited, ready_for_review]` (`edited` catches a retargeted base) and `branches: [<integration>, <epic pattern as a glob>]`; `permissions: contents: read` (plus `statuses: write` only if P1 shows it is needed, C13); `concurrency` per PR with cancel; `timeout-minutes: 5`; `actions/checkout` pinned to a SHA with `ref: <integration>`, `persist-credentials: false`; `actions/setup-node` pinned, **no cache**; no `npm ci`; no secrets and no `env` from secrets; then `git fetch --no-tags origin +refs/pull/<n>/head:refs/mirai/pr-head` into the same object store, read as data; then `node .mirai/framework/bin/mirai.js ci verify --base <integration sha> --target <base ref>:<base sha> --head <head sha>`. All event fields go through `env:` and are quoted, never into `run:` text (script injection). A job summary from `--json`. **Amended by 54-47 (dev review 2026-12-11):** `fetch-depth: 0`, one read-only token fetch, `timeout-minutes` from `[ci] timeout_minutes` | `test/ci/workflow.test.js`: the rendered file parsed: the trigger, the permissions, every `uses:` pinned to a 40-char SHA, no `cache`, no `secrets.`, no `${{ github.event` inside a `run:` line, `persist-credentials: false`, `ref` = the integration branch |
| 54-16 | **The launcher checks itself**: the job's first step compares its own file at the default branch's commit (`git show refs/mirai/default:.github/workflows/mirai-verify.yml`; the default branch's commit is fetched by 54-47 (dev review 2026-12-11)) with the hash in the integration branch's lock; a difference → red "the launcher on <default> isn't MIRAI's (run mirai ci setup)". So a launcher edited on the default branch still can't pass as MIRAI's | Same file: the step's command; R1: a launcher edited on a side branch made default is red |
| 54-17 | **No fork code runs** (C3): a fork PR's head is fetched with `git fetch` from `refs/pull/<n>/head` as data; nothing from it is checked out as a work tree or executed; `allow-unsafe-pr-checkout` never appears | `test/ci/workflow.test.js`: no `ref: ${{ github.event.pull_request.head…` and no `allow-unsafe-pr-checkout` |
| 54-18 | **Where the check shows.** P1 settles whether a `pull_request_target` run's check is shown on the PR's head commit (needed for a required check and for `review-mr` to read it). If not, the job posts a commit status `mirai-verify` on the head SHA with `statuses: write` (the only write). `review-mr` reads it the same way (54-27) | P1's result recorded in `test-results.md` and `design/05` G11/G28; `test/ship/host.test.js`: the reader for the form P1 chose |
| 54-19 | **`mirai ci setup`** (your terminal): writes the launcher (GitHub) or the job (GitLab, 54-20), adds its hash to the lock, commits it as your commit (a protected path) **on a branch and opens an MR into the integration branch, never a direct push** (a protected default branch refuses a Developer's push on GitLab; the MR carries a `ci-config` record, 54-54 (dev review 2026-12-11)), and prints where it must also be (the default branch, when different: C1, Q-3) with the exact steps. `mirai init --refresh` re-renders it when MIRAI's template changes. `[ci] host_checks = true` in the project config records that CI is set up (doctor reads it) | `test/cli/ci-setup.test.js`: both hosts' files, the lock entry, the commit, the default-branch note |

### 4. GitLab: a merge request pipeline that runs no MR code

| # | Requirement | Done when |
|---|---|---|
| 54-20 | **The job** `mirai-verify` in a file MIRAI owns, `.mirai/ci/gitlab-verify.yml`, included from `.gitlab-ci.yml` (or used as the whole config by Q-2's option A): `rules: - if: $CI_PIPELINE_SOURCE == "merge_request_event" && ($CI_MERGE_REQUEST_TARGET_BRANCH_NAME == "<integration>" \|\| $CI_MERGE_REQUEST_TARGET_BRANCH_NAME =~ /<epic pattern>/)` (the pattern anchored and `/` escaped, 54-58 (dev review 2026-12-11)); `image: node:22-bookworm@sha256:<digest>` (pinned; an image with Node **and git**, 54-48 (dev review 2026-12-11); `node:22-alpine` has no git); `GIT_STRATEGY: none` (the runner checks out nothing of the MR); the script fetches the integration branch and the MR's head (`refs/merge-requests/<iid>/head`) with `CI_JOB_TOKEN` into a bare repo, takes `.mirai/framework` from the **integration commit** with `git archive`, and runs `node … verify`. No `cache:`, no `artifacts:` beyond the summary, no `variables` holding secrets, `interruptible: true`, `timeout: 5m` | `test/ci/gitlab.test.js`: the rendered file parsed: the rules, the pinned image, `GIT_STRATEGY: none`, no cache, the framework taken from the integration commit, no `$CI_` variable inside an unquoted command |
| 54-21 | **No secrets meet MR code** (the brief): the job defines no variable and needs none. `doctor` reads the project's CI/CD variables where the token may (`glab api projects/:id/variables`, maintainer) and warns when one is not **protected** ("an MR pipeline can read <NAME>: mark it protected"); it reads "Allow Git push requests to the repository" for `CI_JOB_TOKEN` and warns when it is on | `test/doctor/checks.test.js` (stand-in API): an unprotected variable → the warning with its name, never its value; the push setting on → the warning |
| 54-22 | **Skipped pipelines.** `[skip ci]` or `-o ci.skip` give a skipped pipeline. GitLab blocks a merge on a skipped pipeline when "Pipelines must succeed" is on, by default (docs, 2026-12) | Probe P3 records it on gitlab.com |
| 54-23 | **The adapter** (C15): a `skipped` or `manual` head pipeline is `none` for the merge gate, not `passed`; the MR's `mirai-verify` job's own state is read (`glab api projects/:id/pipelines/:pid/jobs`) and is the check `review-mr` uses | `test/ship/gitlab.test.js`: skipped → `none`; the job's state read; a pipeline green without a `mirai-verify` job → `none` |

### 5. The merge gate: `doctor` and `review-mr`

| # | Requirement | Done when |
|---|---|---|
| 54-24 | **States** of the merge gate, per host, for the integration branch: `enforced` (the host requires `mirai-verify` before a merge), `advisory` (CI runs; the plan can't require it, or it isn't required), `not set up` (no launcher or job), `waiting for the default branch` (the launcher is committed on the integration branch but not on the default branch yet: Thudos until the MVP merge, Q-3; added (dev review 2026-12-11)), `unknown` (the host can't be read). Every state ends with "your merge (mirai review-mr) is the final gate" (D-15) | `test/doctor/checks.test.js`: one stand-in host answer per state, `waiting for the default branch` included (launcher on `mirai/pilot`, none on `main`) |
| 54-25 | **`doctor`, GitHub:** reads `gh api repos/{o}/{r}` (visibility, default branch), the launcher on the default branch (C1), and `gh api repos/{o}/{r}/rules/branches/<integration>` plus the classic protection endpoint. A 403 naming an upgrade → "advisory: GitHub Free can't require checks on a private repo; MIRAI doesn't need it". Allowed but not set → "advisory: to require it, add a branch ruleset on <integration> with the required status check `mirai-verify`" (the one setting). Set → "enforced (a same-repo PR could still fake a check by adding a workflow; mirai review-mr re-checks before it merges)" (C13). A public repo where `pull_request_target` is blocked → names the Actions event policy (C2). Read-only calls only | Same file: the 403 text from Thudos's org (design/05 Q21) → advisory with the words; the "allowed" answer → the ruleset line; R1/R4 on the real host |
| 54-26 | **`doctor`, GitLab:** reads the project (`only_allow_merge_if_pipeline_succeeds`, `allow_merge_on_skipped_pipeline`, `ci_config_path`). Q-2 decides which combination is `enforced`; otherwise `advisory` naming the one setting missing. The night checks (`NIGHT_CHECKS`) keep `merge-gate`; `enforced`, `advisory`, `waiting for the default branch` and `not set up` pass for 55 (only `unknown` is red for an unattended start, 55 clash C5) ("mode known"); `not set up` and `unknown` are yellow, never red (C17) | Same file: each combination |
| 54-27 | **`review-mr` and `merge`** (ticket, direct, epic): in the packet, "mirai-verify: green / red: <finding> / pending / not set up" from the host, and the local result (54-3). The merge is refused when either is red, or the host's is pending (waits as 29d does today), or the host's check ran on another head. "Not set up" → the local result decides, with the note. **"Red" on the host means a red carrying `mirai-verify`'s own finding (54-51); a cancelled, timed-out or never-started run is a host error, decided locally; a disagreement is explained, not called faked (54-57) (dev review 2026-12-11).** The local result is logged per merge (`ci_checked`) for Milestone C's evidence | `test/cli/review-mr.test.js`: the line in each state; **a red host check → merge refused**; a green host check with a red local result → refused (with 54-57's explanation; "faked" only when base, head and verifier are equal, C13); the log line |
| 54-28 | **MIRAI's land waits for `mirai-verify`** (C9): 53-14 (4)'s "CI on H isn't failed or pending" reads the `mirai-verify` check specifically where CI is set up, and the land also runs `verifyMr` locally with the epic branch as target | `test/run/land.test.js`: a red `mirai-verify` → no merge, `needs-you` with the finding; the land is reached from `driveQueue` and `mirai run`/`resume` through one step (`src/run/drive.js:199`); 53 rehearsed only the second, so one `test/run/queue.test.js` case drives a stand-in ticket to the land through `driveQueue` with a red `mirai-verify` (check 2, 2026-12-11) |

### 6. Team keys (09 §4 row 10)

| # | Requirement | Done when |
|---|---|---|
| 54-29 | **A key MR** (Jet): a colleague runs `mirai key new` on their laptop, then `mirai key publish`, which makes a branch from the integration branch with **one commit by them** adding `.mirai/keys/<id>.pub` and a self-signed `.mirai/keys/<id>.claim.json` (`key_id`, `label`, `repo_id`, `created_at`, signed by the new key itself: they hold it), pushes it and opens the MR. `verifyMr` on a key MR: `checkKeyChange` passes for every commit (finally called, `key-rule.js`); the claim verifies with the key it names; nothing outside `.mirai/keys/`; no co-sign (Q-1 B). Every `verifyMr` result names each key added or revoked ("adds key anna"). A revocation MR (`mirai key revoke`) is the same with a `.revoked` file | `test/ci/verify.test.js`: a key MR → green `key`; a key MR that also changes `app.js` → red; a `.pub` edited → red; a revocation deleted → red; a key added in a ticket MR → red (the trailer rule) |
| 54-30 | **Any listed, non-revoked key counts** (Jet), locally and in CI: every human-signed record and journal line verifies against all human keys on the integration branch, never "the key of this Mac". A test proves it for each human decision MIRAI verifies (plan approval, approvals, unpark, grants, handover, owner-commits, accept, update) | `test/sign/team.test.js`: two human keys A and B listed: a decision signed by A passes, by B passes; by C (unlisted) → "not on the integration branch"; by B after B's revocation → refused; the same five cases through `verifyMr` on committed records; an automatic plan approval (55) verifies only with its developer's human-signed opt-in, and fails once that opt-in is off or its key revoked |
| 54-31 | **Revoked keys in an MR** (Q-4 C): `mirai key revoke <id> --reason retired|lost` (the reason is required). `retired`: a signature counts when its `ts` is before the revocation date (today's rule, `sign.js:65`; a rebased branch record's `ts` is fixed by 54-62 (check 2, 2026-12-11)). `lost`: every signature by that key in an unmerged MR fails, whatever its `ts`; the work is re-proven. Merged work is never judged again. **"Merged" = the record's commit is reachable from `base` (the integration branch); a land in an open epic is not merged (54-50) (dev review 2026-12-11)** | `test/sign/revoke.test.js`: retired + earlier `ts` → passes; retired + later `ts` → refused; lost + earlier `ts` in an open MR → refused; a merged record by a lost key is not re-checked; a revocation without a reason → refused |
| 54-32 | **Machine keys per laptop** (53-41): each laptop's `.machine.pub` arrives by the same key MR (its owner's commit; with the human key in one `mirai key publish` commit on first onboarding, 54-55 (dev review 2026-12-11)); a machine key never signs a decision | Same files: a machine key MR → green; a decision signed by a machine key → refused |
| 54-33 | **`doctor` lists keys** by owner label: human and machine, active and revoked, with fingerprints, and names the commit and author that added each key (Q-1 B: no co-sign). A key from before 54 with no `claim.json` is shown as "no label" (dev review 2026-12-11) | `test/doctor/checks.test.js`: a pre-54 key without a claim → "no label" |
| 54-34 | **Roles are not in 54** (Jet): any listed key may approve anything; who may approve whose plan is checked in 56–58's "Two developers" sections, then P09 | — |

### 7. The test job: optional, off by default (Jet)

| # | Requirement | Done when |
|---|---|---|
| 54-35 | **`[ci] tests = false`** by default. `mirai ci setup --tests` (or `tests = true` and a refresh) renders the job; turning it off removes it. GitHub: `on: pull_request` (the PR's own workflow: it runs the PR's code anyway, so a PR editing it gains nothing beyond what 54-12 already marks red), `permissions: contents: read`, `persist-credentials: false`, checkout of `pull_request.head.sha` (not the merge ref), no secrets, no caches. GitLab: a second job in `.mirai/ci/gitlab-verify.yml`, same rules, checkout of the MR head, no variables | `test/ci/workflow.test.js`, `test/ci/gitlab.test.js`: absent by default; present with `--tests`; the permissions, the checkout ref, no cache, no secret |
| 54-36 | **What it runs and against what** (C16): the commands come from the **integration branch's** config (`git show <base>:.mirai/config.toml`, read by the framework copy from the base), never the PR's; for a MIRAI MR the failures are compared with the gate proof's signed `baseline.known_failures` (a new failure is red); for a person's PR **and an epic MR** (its tip after syncs has no one gate proof; 54-67 (check 2, 2026-12-11)) the job runs the same commands at `merge-base` first and compares (AR3-11). Containers as the project's `run_tests` levels define them; levels that need what the runner lacks are listed as "left out", as MIRAI's own CI does | `test/ci/tests-job.test.js` (stand-in runner): a MIRAI MR with a known failure → green, with a new one → red; a person's PR: base run then head run |
| 54-37 | **A test job that tries to push** fails: the token is read-only (GitHub) and `CI_JOB_TOKEN` push is off (54-21). A probe case, not a cage red-team case (mine: it tests the host, not the cage) | P2 and P4: a test that runs `git push` in the job → refused by the host, recorded |
| 54-38 | **Costs:** `doctor` says what the job costs where it can ("about N runner minutes per MR, from your last 5 runs") and that private repos on free plans have monthly minute limits | `test/doctor/checks.test.js` |

### 8. Folded findings and handed-on items

| # | Requirement | Done when |
|---|---|---|
| 54-39 | (row 54's red-team list) **An old valid proof on a changed head** and **an epic branch that edits the workflow** (row 54's "stacked parent", now an epic branch, C9): both red; covered by 54-8 and 54-12's tests and R1 | — |
| 54-40 | **F125.** `mirai trace <ticket>` at a head whose last commit only adds records reads the gate run of that commit's code commit (the gate proof's `head_sha`) and says "trace: from the gate run at <sha> (the proofs commit adds records only)" | `test/trace/ticket-trace.test.js` (new): a proofs commit as head → the trace shown, not "no gate run" |
| 54-41 | **F134.** (a) `mirai redteam run`'s prompt shows the **short** run's own estimate (its case count × the last short run's per-case time, else the median) when the run is short; the full run's minutes only for a full run. (b) Container cases under the same template share one Compose start where the case doesn't change the stack (the case's manifest says so; cases that write to the stack keep their own), with the stack torn down at the template's end. A full run's verdicts are unchanged | `test/redteam/short.test.js`: the prompt's number for a short run; `test/redteam/containers.test.js`: 3 cases of one template → one `compose up`; a stack-writing case → its own; R5 times a short run on the sample app (expected: well under 33 min) |
| 54-42 | **F135.** `14c T8` (`test/tests/test-run.test.js:249`): the timing bound scales with the measured load (the test reads the 1-minute load average and the CPU count, as `src/cli/commands/redteam.js:41` does), or the assertion checks the order of events, not the seconds (mine: the order; the seconds were never the point) | The full suite under `caffeinate -i` passes 3 times in a row with T8 in it |
| 54-43 | **The entropy rule** (26a → 54): in `verifyMr`, a high-entropy string (Shannon ≥ 4.5 bits per char over ≥ 32 chars, in an assignment to a name matching `key|secret|token|password`) is a **warning** in the result, never red (mine: tuned on the sample app and Thudos's history first; a false red on a colleague's PR would teach people to ignore the check) | `test/ci/verify.test.js`: a seeded random 40-char `API_SECRET = …` → warning; a lockfile hash → none |
| 54-44 | **Bypass counting (M9):** a red `mirai-verify` on a MIRAI-scoped MR whose head MIRAI pushed or a person pushed with `--no-verify` is logged by `review-mr` as `ci_bypass` (ticket, rule) for 56 | `test/cli/review-mr.test.js`: the line |
| 54-45 | **Diff coverage** (26b → 54, G7 settled for the sample app's stacks): blocking only where the project sets `[gate] diff_coverage_min` (default unset: a warning as today); then a gate proof below it → red in `verifyMr`, the push check and the land (mine: renames still count as wholly added, 26b's open note, so a project-wide block would punish moves) | `test/ci/verify.test.js`: min 80, proof at 70 → red; unset → warning |
| 54-46 | **No time-of-day rule** (Jet): a grep test finds no hour or clock check in `src/ci/` or the rendered files; `verifyMr` gives the same result with the clock at 03:00 and 14:00 (it reads no clock but signatures' own `ts`) | `test/ci/verify.test.js` |

### 9. Developer-view review fixes (dev review 2026-12-11)

Each row was checked against the code on `main` (000fcb8) and 53's build (`mirai-53-build`,
eda014b) first. Choices are mine unless marked; Q-5 = A (Jet).

| # | Requirement | Done when |
|---|---|---|
| 54-47 | **The launcher can read a private repo** (dev review 2026-12-11). Checked: with `persist-credentials: false` the later `git fetch refs/pull/<n>/head` has no credentials on a private repo; `actions/checkout`'s default depth 1 gives no merge base, so `checkProofs` throws `no-base` (`src/proofs/check.js:34-35`); and 54-16's default-branch commit is never fetched. Fix (mine): `actions/checkout` with `fetch-depth: 0` and `persist-credentials: false` (unchanged); then **one** step, "fetch the PR as data", whose `env:` holds `GH_TOKEN: ${{ github.token }}` (read-only: the job's only permission is `contents: read`) and passes it as a one-command header (`git -c http.extraheader=…`, never written to `.git/config`) to `git fetch --no-tags origin +refs/pull/<n>/head:refs/mirai/pr-head +refs/heads/<default>:refs/mirai/default +refs/heads/<target>:refs/mirai/target`. No later step sees the token. The default branch's name comes from `github.event.repository.default_branch` through `env:`; the launcher never relies on `GITHUB_SHA`. `timeout-minutes` from `[ci] timeout_minutes` (default 5, 1–30) | `test/ci/workflow.test.js`: `fetch-depth: 0`; **exactly one step** mentions `github.token`, only in its `env:`; no other `secrets.`/`github.token` anywhere; the fetch names the three refs; `timeout-minutes` follows the config. R1 on the private sample app: every case runs past the fetch |
| 54-48 | **A GitLab image with git** (dev review 2026-12-11). Checked: `node:22-alpine` has no git, so 54-20's fetch can't run. Fix (mine): `node:22-bookworm@sha256:<digest>` (Debian, git included), pinned by digest; no `apk add` at run time (a version pin there breaks when Alpine drops it, and it needs the package mirror on every run) | `test/ci/gitlab.test.js`: the image is the bookworm one with a 64-hex digest; no `apk`/`apt` in the script. R5: the job's first line prints `git --version` and Node's, recorded |
| 54-49 | **The launcher follows the integration branch** (dev review 2026-12-11; Q-3). Checked: the launcher is rendered with `ref: <integration>` and `branches: [<integration>, <epic glob>]`, so one rendered on `mirai/pilot` keeps checking out `mirai/pilot` after it reaches `main`. (1) The **MVP-merge step** (Q-3's answer, corrected): after the merge, once the integration branch is `main`, set `[git] integration_branch = "main"`, then run `mirai ci setup` again; its MR into `main` re-renders the launcher (`ref`, `branches`, lock hash). (2) `doctor` reads the launcher on the default branch and compares its `ref` with the default branch's `[git] integration_branch`: different → yellow "the launcher on main checks out mirai/pilot, not the integration branch main: run mirai ci setup". (3) `mirai ci setup` prints this step whenever the integration branch isn't the default branch. How the config line itself is changed belongs to the MVP-merge plan, not 54 | `test/doctor/checks.test.js`: launcher `ref: mirai/pilot` with config `main` → the yellow line and the command; equal → no line. `test/cli/ci-setup.test.js`: the printed step when integration ≠ default. R1: a launcher rendered for `side`, merged to the default branch, then re-rendered for `main` → runs on PRs into `main` |
| 54-50 | **A `lost` key in an open epic** (dev review 2026-12-11). Checked: 54-31 fails every signature by a `lost` key in an unmerged MR, and 54-10 checks each land's proofs at that land's head, where `check.js:69-72` fails on any records file that doesn't verify. Lands already merged into an epic branch can't be re-proven without rewriting it, so the epic MR stays red for good. Mechanics (mine): "merged" = reachable from `base` (54-31); `verifyMr` on an epic MR names each land whose records a `lost` key signed (`lost-key`, the land's merge SHA and ticket) and the remedy Q-5 picks. **The remedy is Q-5 (A, Jet): `mirai epic reattest <EPIC>`.** | `test/ci/verify.test.js`: an epic with two lands, one machine-signed by a key then revoked `lost` → red `lost-key` naming that land only; revoked `retired` → green; once Q-5 is answered, its record or command makes the epic green again and a re-attest/rebuild signed by a machine key does not |
| 54-51 | **A host error is not a red check** (dev review 2026-12-11). Checked: `ciState` counts any non-success conclusion as `failed` (53's `src/ship/host.js:268-272, 340-345`), so a cancelled, timed-out or never-started run (Actions minutes used up) blocks every merge through 54-27. Fix (mine): the job marks its own red: on exit 1 the launcher writes an annotation titled `mirai-verify red` with the first rule (GitHub, read via `check-runs/<id>/annotations`); the GitLab job ends with the line `mirai-verify: red <rule>` and `failure_reason: script_failure` (read from the job and its trace). Only that is **red**. A run that is `cancelled`, `timed_out`, `startup_failure`, `stale`, a failure without the marker, exit 2, or a GitLab `runner_system_failure`/`stuck_or_timeout_failure` is **`host error`**: `review-mr`/`merge`/the land say "mirai-verify couldn't run on the host (<reason>): your local result decides", log `ci_checked.host = 'host-error'`, and `doctor` turns yellow after 3 host errors in 7 days naming the reason (e.g. the minutes limit). The local result is the gate in both cases, so a host error can't be used to skip the check | `test/ship/host.test.js`, `test/ship/gitlab.test.js`: each conclusion → `red` or `host-error`; `test/cli/review-mr.test.js`: host error + local green → merges with the note; host error + local red → refused; `test/doctor/checks.test.js`: the yellow line |
| 54-52 | **MRs into an epic branch that aren't MIRAI's** (dev review 2026-12-11). Checked: 54-7 would pass a person's plain PR into `epic/*` green, and its merge makes the chain `foreign` (53's `chain.js:99, 102`). GitHub's "Update branch" on an **epic** MR is already accepted when clean: a 2-parent merge whose second parent is an integration commit and whose tree is git's merge is a sync whatever the committer (`chain.js:89-95`); 54 adds the test. Fix (mine): (1) a person's PR whose target matches the epic pattern → red `wrong-target` "an epic branch takes only MIRAI's tickets: target <integration>". (2) "Update branch" on a **ticket** MR adds a merge commit (54-8's "no merge commit") → red `merge-commit` with the recovery: `git push --force-with-lease=<branch>:<merge sha> origin <merge sha>^1:refs/heads/<branch>`, then `mirai resume <ticket>`. (3) An epic "Update branch" resolved by hand on the web → `foreign` with the recovery `git push --force-with-lease=<epic branch>:<merge sha> origin <merge sha>^1:refs/heads/<epic branch>`, then `mirai epic sync <EPIC>` (a conflicting sync then blocks the epic: resolve it on the epic branch and run `mirai epic sync <EPIC> --accept`, 53-24 as built (check 2, 2026-12-11)) | `test/ci/verify.test.js`: a plain PR into `epic/x` → red `wrong-target` with the line; a ticket branch with a web merge commit → red with the command; an epic branch with a clean web "Update branch" merge (committer `web-flow`) → green; one with a hand-edited tree → foreign with the command |
| 54-53 | **The host's merge method** (dev review 2026-12-11). Checked: 53 merges with `merge_method: 'merge'` (`host.js:281`) and GitLab `squash: false` (`gitlab.js:277`), and 53's chain needs real merge commits; a GitHub repo without merge commits answers 405; GitLab's `merge_method` `ff`/`rebase_merge` makes no land merge, and `squash_option: always` squashes anyway. Fix (mine): `doctor` reads GitHub `allow_merge_commit` and GitLab `merge_method`, `squash_option`; anything but merge commits allowed and squash not forced → red "MIRAI merges with merge commits: <the one setting>". `review-mr` and the land read the same before the typed key or merge call and refuse with that line | `test/doctor/checks.test.js`: each setting → its line; `test/cli/review-mr.test.js`: squash-only repo → refused before the key prompt, no merge call |
| 54-54 | **A MIRAI merge path for MIRAI's own MRs** (dev review 2026-12-11). Checked: `review-mr` knows tickets, direct and epics only; key MRs, update MRs and `ci setup` have none; 54-33 shows fingerprints but nobody compares them; `ci setup --tests` changes the lock and `.mirai/ci/**` with no record kind, so 54-12 makes it red. Fix (mine): (1) **`mirai review-mr --key <mr>`, `--update <mr>`, `--ci <mr>`** run `verifyMr`, show the kind and what changes; for a key MR each added key's label and fingerprint with "compare this with <label> by another channel (they run `mirai key show`)", answered y/n before the typed merge; then the typed merge as today (also as `/mirai` in the session, the typed key in the terminal). (2) A **`ci-config`** record kind: `mirai ci setup [--tests]` commits `.mirai/records/_mirai/ci-<lock digest, 12 hex>.json` (your key, a decision) naming the new lock digest and the CI files' hashes; `verifyMr` gives kind `ci` when it verifies with a human key, the lock matches and only CI files, the lock and the record changed. (3) `ci setup` always goes by MR (54-19); `init --refresh` keeps today's path and opens an MR with the same commit when the push is refused | `test/cli/review-mr.test.js`: each flag → verify, the lines, the fingerprint question, the merge; a fingerprint "n" → no merge; `test/ci/verify.test.js`: a `ci setup --tests` MR → green `ci`; the record signed by a machine key → red; `test/cli/ci-setup.test.js`: a branch and an MR, no direct push |
| 54-55 | **Onboarding in one commit** (dev review 2026-12-11). `mirai key publish` puts the human key, its claim and (when this laptop has one, or with `--machine`) the machine key in **one commit** and one key MR. 53's hints that say "commit .machine.pub" directly change to "mirai key publish": `src/cli/commands/key.js:65`, `src/epic/flow.js:132`, `src/doctor/checks.js:453, 458`, `src/sign/signer.js:42`, and 54-64's list (check 2, 2026-12-11) (53's build; the lines as they are when 54 builds) | `test/ci/verify.test.js`: a key MR with both keys → green `key`, "adds key anna, machine key anna-mbp"; a grep test: no "commit and push .mirai/keys/" and no "commit … .machine.pub" hint text left in `src/` (54-64) |
| 54-56 | **Dependency bots** (dev review 2026-12-11). Dependabot/Renovate bumping the launcher's pinned SHAs or the GitLab image digest make a plain PR that 54-12 turns red. Fix (mine): `ci setup` adds MIRAI's CI files to an **existing** bot config's path exclusion (Renovate `ignorePaths`; Dependabot's path exclusion where its docs offer one, checked at build time), never creates a bot config (that would turn the bot on). The `mirai-files` line, when the PR's commits are by a known bot (`dependabot[bot]`, `renovate[bot]`; wording only, never trust), says "a bot changed MIRAI's CI file: close this PR; MIRAI's pins move with mirai init --refresh" | `test/cli/ci-setup.test.js`: a `renovate.json` gets the paths; none → none written; `test/ci/verify.test.js`: a bot PR bumping the pin → red with the bot line |
| 54-57 | **Local and CI disagree** (dev review 2026-12-11). The tip may move, a key may be revoked in between, the global `mirai` may differ from the framework copy. Fix (mine): every result carries `base`, `head`, `verifier` (framework version + lock digest); the job prints it as an annotation `mirai-verify result` (GitHub) or its last line (GitLab). When host and local differ, `review-mr` names what differs ("CI checked base abc, you checked def: re-run the job"; "a key was revoked since"; "CI ran MIRAI 0.4.0, you run 0.4.1"), and says "the host's check may be faked" only when base, head and verifier are equal | `test/cli/review-mr.test.js`: each difference → its line; all equal + host green + local red → the faked line, refused |
| 54-58 | **An existing `.gitlab-ci.yml`** (dev review 2026-12-11). `ci setup` adds `- local: .mirai/ci/gitlab-verify.yml` to the file's top-level `include:` (or adds `include:` with that one entry), changes no other line, and stops with the line to add when it can't edit safely (anchors, an `include` that is a string, a remote config path). It refuses when a job named `mirai-verify` exists. 54-12's check on `.gitlab-ci.yml` is that include line only; the rest is the project's. The adapter (54-23) reads the MR's pipelines (`merge_requests/:iid/pipelines`, source `merge_request_event`) and the job named exactly `mirai-verify` in the newest for the head. `doctor` warns when top-level `workflow: rules` don't allow `merge_request_event` ("the job never runs"), and notes duplicate branch + MR pipelines. The epic rule's regex is built from `git.epic_branch_pattern`: anchored `^…$`, `/` written `\/`, RE2-safe | `test/ci/gitlab.test.js`: an existing file with jobs and an include list → one line added, the rest byte-equal; a string include → stop with the line; `epic/*` → `/^epic\/[^\/]+$/`; `test/doctor/checks.test.js`: `workflow: rules` without MR events → the warning; `test/ship/gitlab.test.js`: branch + MR pipelines → the MR pipeline's job |
| 54-59 | **Small fixes** (dev review 2026-12-11): (a) the `waiting for the default branch` state (54-24); (b) pre-54 keys without `claim.json` → "no label" (54-33); (c) `doctor`, GitHub: a merge queue on the integration branch → "mirai-verify doesn't run for merge_group (pull_request_target has no such event): don't make it required in the queue"; (d) a MIRAI-scoped MR or a land touching `.github/workflows/` other than the launcher → the `mirai-files` line adds "do this as a plain PR"; (e) `mirai ci verify`, not `mirai verify` (54-2) | (a), (b) in their rows' tests; (c) `test/doctor/checks.test.js`: merge queue on → the line; (d) `test/ci/verify.test.js`, `test/run/land.test.js`: the hint; (e) `test/cli/verify.test.js` → `test/cli/ci-verify.test.js`; unit 40's `mirai verify` tests unchanged |

### 10. Check 2 against 53 as built (check 2, 2026-12-11)

Checked against `unit/53-build` at fd61211 (PR #227): `implementation/units/53-epic-branches/test-results.md`
(spec deviations, decisions, rehearsal bugs) and `src/epic/*`, `src/run/{land,rebase}.js`,
`src/hooks/pre-push.js`, `src/proofs/{check,record}.js`, `src/store/branch-record.js`,
`src/ship/{host,gitlab}.js`, `src/sign/*`. Choices are mine (mechanical).

| # | Requirement | Done when |
|---|---|---|
| 54-60 | **Ranges for MRs into an epic branch.** 53's push check reads an epic ticket's commits from its signed record's parent (`pre-push.js:226-235`), because the epic's own land and sync merges sit under it; `merge-base(base, head)..head` would see them and call the ticket MR `merge-commit`, and the secret scan and 54-5's limits would count other tickets' commits. Fix (mine): for an MR whose target matches the epic pattern, `verifyMr` sorts and judges `merge-base(target, head)..head` (for a current ticket MR that is its record's parent; the parent must still be an ancestor of the target tip, 54-8). `scopeOf()` (54-1) takes the range from its caller, so the hook and `verifyMr` keep one rule. Epic MRs and MRs into the integration branch are unchanged | `test/ci/verify.test.js`: a ticket MR into an epic branch with two earlier lands and a sync under its parent → green `ticket`, only its own commits scanned; a person's PR into `epic/x` branched from the epic tip → `wrong-target` (54-52), not `merge-commit` |
| 54-61 | **The accept record is built by 53** (C4). `mirai epic sync <EPIC> --accept` commits `.mirai/records/<EPIC>/accept-<n>.json` alone on top of the merge (`src/epic/accept.js`; fields `schema`, `epic`, `n`, `branch`, `merge_sha`, `epic_tip`, `integration_tip`, `integration_branch`, `accepted_at`; context `mirai/epic-sync-accept/1:<repo id>`; `decision: true`, so a machine key is refused); the chain accounts for the record commit and the merge it names from the branch alone (`chain.js:63-69`, `acceptCommit`), whichever machine accepted. 54 does not add it; 54-11 is the storeless refactor only. No accept from before the record exists (53 always wrote it), so nothing is re-made | `test/run/chain.test.js` (54-11's cases with `events: []` and no store) |
| 54-62 | **The rebase's re-signed branch record keeps a back-dated `ts`.** 53's rebase (a cherry-pick that signs the record again with the new parent, `rebase.js:127`) passes `now: () => created_at` to `signBranchRecord` (`branch-record.js:23-30`), and `signObject` uses that `now` for the signature's `ts`, so a record signed today carries the ticket's first date. With 54-31's `retired` rule (and today's `sign.js:65`), a key retired before the rebase would still pass. Fix (mine): `signBranchRecord` takes `createdAt` (kept for the record and QA_CUTOFF) apart from the signature's `now` (the real time). Otherwise 54-10 and 54-11 accept re-recorded lands as they are: the rebase drops the old proofs and mints fresh ones, the chain's `ticketOf` reads the new record, and `proven` needs the proofs' base to equal the land's first parent, which the new record names | `test/run/rebase.test.js`: a rebased record's `created_at` is the first one, its `signature.ts` the rebase's time; a key revoked `retired` between the start and the rebase → the rebased record refused. `test/ci/verify.test.js`: a 3-ticket epic whose second ticket was rebased (clean) before its land → green with `events: []` |
| 54-63 | **A green `mirai-verify` must not skip the epic tip check.** 53's `review-mr <EPIC>` skips the checks on a synced tip when the host's CI on it `passed` (`src/epic/merge.js:66`, 53-23; `tipcheck.js`). `mirai-verify` runs no tests, so once it is the epic MR's only check the synced tip's tests would never run. Fix (mine): that rule counts the host's checks other than `mirai-verify` (the test job of 54-35 counts when it ran on the tip); a host error (54-51) counts as not passed | `test/review/epic-merge.test.js`: a synced tip with only a green `mirai-verify` → `tip-unchecked`, the checks run; with a green test job on the tip as well → no tip run |
| 54-64 | **Every machine-key hint** names `mirai key publish` (amends 54-55): besides 54-55's sites, 53 added `src/epic/sync.js:75`, `src/epic/branch.js:68`, `src/epic/tipcheck.js:30`, `src/run/queue.js:122`, `src/run/drive.js:361` ("commit the .machine.pub file by itself and push it") and `src/doctor/checks.js:458`; the grep test matches both wordings | 54-55's grep test, widened |
| 54-65 | **F137** (53's rehearsal R10; target 54). On a repo where MIRAI is committed but this laptop has no store, the `no-store` hint (`src/store/home.js:82, 265`) says "set it up with: mirai init", which then refuses ("already installed"). Fix (mine): when `.mirai/mirai.lock` is at the checkout's integration branch, the hint is "this repo has MIRAI: set this machine up with: mirai init --join" (as `src/launch/launch.js:200` already says); else today's line | `test/store/home.test.js`: no store + committed lock → the `--join` hint; no lock → "mirai init"; `mirai status` and `mirai run` show it |
| 54-66 | **F140** (53's rehearsal R1; target 54). Ctrl-C during a step made git's child exit on SIGINT, and `src/store/git.js:62` reports any signal as "git took longer than 10 s" (`git-timeout`), so the run stopped with the wrong words. Fix (mine): a child ended by `SIGINT`/`SIGTERM` (or while the run's abort signal is set) is `git-interrupted`; the run treats it as the interrupt it is (`stopped: you stopped it`, next: `mirai resume`, as `drive.js:219`); only a kill by the timeout stays `git-timeout` | `test/store/git.test.js`: a git child killed by SIGINT → `git-interrupted`; by the timeout → `git-timeout`; `test/run/run.test.js`: Ctrl-C during review → the interrupted words, not the timeout |
| 54-67 | **The test job on an epic MR** (amends 54-36): an epic tip after syncs has no one gate proof to take `known_failures` from (53's `baselineBase` judges each ticket against the integration commit under its parent), so for an epic MR the job runs the integration merge-base first and compares, as for a person's PR | `test/ci/tests-job.test.js`: an epic MR → base run, then head run |
| 54-68 | **References to 53's code** were re-read on fd61211: `chain.js:89-95, 99, 102`, `host.js:268-272, 340-345`, `host.js:281` and `gitlab.js:277` match; corrected in place: `sign.js:64` (decision) and `:65` (revoked), `gitlab.js:264` (skipped and manual → passed), `doctor/checks.js:331, 453, 458`, `sync.js:115` (`epic_unblocked`, with `record_sha`, `record_path`), the accept record's field names (54-61). 53's other deviations need nothing in 54: the host CI tip check runs once per synced tip (54-63 keeps it running); R2b is unit-tested only (no CI rule depends on it); another machine's lands and clean syncs are accepted from the branch alone, which is what 54-10 relies on | — |

### Moved out and not done

- **Roles** (who may approve whose plan): 56–58's "Two developers" sections, then P09 (Jet).
- **Auto-merge into the integration branch** (P47) and **lone-ticket stacking** (P48) (Jet).
- **The final two-developer epic rehearsal**: end of the MVP (Jet).
- **Committed document approvals** for CI (C12): not in 54 (mine); docs MRs are checked for shape.
- **Host rules on `epic/*`**: still not set by MIRAI (53's note); the chain check catches a
  foreign commit either way.
- **Tests in CI on by default**, and any paid-plan requirement (Jet).
- No folded finding is dropped.

## Two developers

What a second developer on one project gets from 54, and what still waits:

| | In 54 | Later |
|---|---|---|
| Adding a colleague | `mirai key new` + `mirai key publish` on their laptop: a key MR checked by CI; merged by Jet (Q-1 B) | — |
| Their approvals | Count wherever a person's signature counts, locally and in CI (54-30) | Roles: 56–58, P09 |
| Their plain PRs | Green when only app code changes and no secret is found (54-7) | — |
| Their machine key | Its own key MR; their lands verify on every laptop and in CI (54-32, 53-41) | — |
| A lost laptop | `mirai key revoke <id>` key MR; per Q-4 its signatures in open MRs fail | — |
| Who merges what | Any developer's `review-mr` runs the same check before their merge (54-3) | P47 |
| Two laptops on one epic | 53-41 (fast-forward only lands, `epic-busy`); CI checks every land from the repo (54-10) | The final two-developer epic rehearsal (end of the MVP) |

A second developer is simulated in the rehearsal with a second probe home and key (R3), never a
second person.

## What's logged

Checked against design/13 §2 and design/09 §4 (rows 2, 7, 8, 9): no MVP field is added or
removed. Row 10 (team keys) is 54's and adds no logging field.

- **Journal, new lines:**
  - `ci_checked` (script): `item` (ticket or epic), `mr`, `head`, `host` (`green`, `red`,
    `pending`, `none`), `local` (`green` or `red`), `rule` (the first red rule).
  - `ci_bypass` (script): `ticket`, `head`, `rule` (54-44; M9 for 56).
  - `key_published` (script): `key_id`, `kind`, `mr` (one line per key; both keys of one
    `mirai key publish` share the `mr`, 54-55).
  - `ci_checked.host` also takes `host-error` (54-51) (dev review 2026-12-11).
- **Records committed:** `.mirai/keys/<id>.claim.json`,
  `.mirai/records/_mirai/update-<version>-<digest>.json` (54-13),
  `.mirai/records/_mirai/ci-<digest>.json` (54-54), Q-5's record if it picks one (54-50), `.mirai/records/<EPIC>/accept-<n>.json`
  (C4; written by 53 since its build, 54-61).
- **Run log:** `verify` lines from `review-mr`, `merge` and the land (`item`, `kind`, `outcome`,
  `ms`).
- **On the host:** the job summary (the result's lines). Nothing MIRAI writes on the host holds a
  secret, a path outside the repo or a key's private part.
- **For 56:** bypasses (M9) from `ci_bypass`; the merge-gate state as of each run's preflight (`doctor_night`): a per-run value, never a per-day one (56 clash C8).

## Tests

The "Done when" of each requirement names its test. New: `test/ci/verify.test.js`,
`test/ci/workflow.test.js`, `test/ci/gitlab.test.js`, `test/ci/tests-job.test.js`,
`test/cli/ci-verify.test.js`, `test/cli/ci-setup.test.js`, `test/sign/team.test.js`. Touched:
`test/hooks/pre-push.test.js` (the shared scope), `test/run/chain.test.js`,
`test/run/land.test.js`, `test/review/merge.test.js`, `test/cli/review-mr.test.js`,
`test/ship/host.test.js`, `test/ship/gitlab.test.js`, `test/doctor/checks.test.js`,
`test/trace/ticket-trace.test.js` (new), `test/redteam/short.test.js`, `test/redteam/containers.test.js`,
`test/tests/test-run.test.js`, `test/store/logs.test.js` (the pinned event list); check 2 (2026-12-11): `test/run/rebase.test.js`, `test/review/epic-merge.test.js`, `test/run/queue.test.js`, `test/run/run.test.js`, `test/store/home.test.js`, `test/store/git.test.js`. Every new test
that needs no Docker, cage or macOS runs on Ubuntu (F131's lesson); `verifyMr` needs only git and
Node, so all of `test/ci/` does.

## Done when

1. The touched tests pass locally, CI is green, and the full suite passes under `caffeinate -i` on
   Jet's Mac three times in a row (F135).
2. **A full probe red team is GREEN** if the cage hash changes (likely: `src/sign/keys.js` and
   `sign.js` are imported by the journal, which the MCP server imports).
3. **A rehearsal, before any Thudos step** (Jet, 2026-12-08). Scripts in
   `test/probes/rehearsal54/`, from `test/probes/rehearsal53/`. One probe home
   `~/.mirai-probes-u54-*` (and `-u54b-*` for the second developer), deleted once the results are
   recorded. **No agent launches**: every ticket is a stand-in build that commits a scripted
   change, with MIRAI's real checks, proofs, signatures, land and merges (so usage is near zero;
   the only cost is runner minutes). Branches and MRs under `mirai-probe/54-*`, closed and deleted
   after; the hosts' repos left as found.
   - **P1, the GitHub facts (G11, G28, C1, C13).** On `jetmirhaxhisefa/mirai-sample-app`
     (private, default = integration = `main`): a `pull_request_target` run's check appears on the
     PR head or not (54-18); a PR whose own workflow posts a `mirai-verify` status turns the
     check green or not; the launcher edited in a PR is not the one that runs. Recorded in
     `design/05` G11/G28.
   - **R1, GitHub, every red and green line.** With `mirai ci setup` done on the sample app's
     `main`: (a) a ticket PR, proven → green; (b) **a commit added after review** → red `stale`;
     (c) **a forged proof** (one byte of a signature) → red `bad-record`; (d) **a proof signed by
     a revoked key** → red (per Q-4's rule); (e) **a PR that edits `mirai-verify.yml`** to
     `exit 0` → red, from `main`'s launcher (the run's workflow SHA is `main`'s); (f) **a
     colleague's plain PR** (no trailer, app code only, pushed by a plain `git push`) → green;
     (g) a 2-ticket epic made by 53's land in the probe → epic PR green; a hand commit on the
     epic branch → red `foreign`. Each run's time recorded (54-5).
   - **R2, `review-mr` refuses red.** On R1's (b) PR: `mirai review-mr` in the pty shows
     "mirai-verify: red" and offers no merge; `mirai merge` refused. On (a): merged as today.
   - **R3, two developers.** Probe home B holds key B. B runs `mirai key new`, `mirai key
     publish` → key MR green, naming "adds key B"; merged by Jet's probe key. Then: a handover
     record signed by B → passes locally and in CI; one by an unlisted key C → red; B revoked
     (a key MR) → a handover B signs afterwards → red. Two machine keys (A's and B's laptops) land
     one ticket each in one epic → the epic PR green.
   - **R4, `doctor` on GitHub.** On the private sample app (Jet's personal Free plan): "merge
     gate: advisory: GitHub Free can't require checks on a private repo…". The "allowed" wording
     comes from the stand-in test, unless Jet chooses P4.
   - **R5, GitLab.** On `jettmir.h/mirai-sample-app` (personal gitlab.com, only with
     `GLAB_CONFIG_DIR=~/.config/glab-personal`; glab's default config is never used): the job set
     up per Q-2; R1's (a)–(f) as MRs → the same colours; a `[skip ci]` push → `review-mr` says
     "none", not green (54-23); `doctor` → advisory or enforced per Q-2, naming the missing
     setting; a test job that tries `git push` → refused (P2, only if the test job is rehearsed:
     one MR with `--tests`).
   - **R6, F134.** A short red team on the sample app after a QA-command change: the prompt's
     estimate is the short run's; the run's time recorded against 52's 33 min 45 s.
   - If any step fails, MIRAI is fixed, not the test, and the step runs again. Results go in
     `implementation/units/54-ci/test-results.md`.
4. Findings updated: F125, F134, F135, F137, F140 → "fixed in 54" (F137, F140 added to `implementation/units/30-pilot/findings.md` with target 54 if 53's PR hasn't; check 2, 2026-12-11); design/05 G11 and G28 answered.
5. docs: `docs/ci.md` (rewritten: the launcher, the GitLab job, the kinds, the states, free plans,
   the test job), `docs/signing.md` (team keys, key MRs, revocation), `docs/review-mr.md`,
   `docs/doctor.md`, `docs/config.md` (`[ci]`, `[gate] diff_coverage_min`); design D-15 (C1, C11,
   C13), D-17 (key MRs), D-56 (C12), 01 §2 and §11; roadmap rows 26, 53, 54 and Milestone C (C17);
   `design/16` §3.4 (C19).
6. Jet reviews. No release just for 54 (Jet, 2026-12-10); it ships with the next release.

## Thudos impact

No Thudos step in this unit: Thudos is paused until unit 55 (Jet, 2026-12-10). Read-only facts
checked today: Thudos's repo is `people-management-tool/platform`, private, on an org with
GitHub Free; its default branch is `main`, its integration branch `mirai/pilot`; `mirai/pilot`
has no `.github/` folder.

**What changes when Thudos next updates (at 55):**
- **The local gate gets stronger at once**, with no host setting: `review-mr` and `merge` run
  `mirai-verify` before every merge (54-3), and `doctor` says "merge gate: not set up" (or
  "advisory") instead of "local-only".
- **CI on the host** follows Q-3 (B) (corrected, dev review 2026-12-11): at the 55 update Jet
  runs `mirai ci setup` on `mirai/pilot` (by MR, 54-54). The launcher sits there and runs nothing
  (GitHub runs `pull_request_target` only from the default branch); it reaches `main` with the
  MVP merge. It is rendered for `mirai/pilot` (checkout `ref: mirai/pilot`, `branches:
  [mirai/pilot, epic/*]`), so **one step is needed at the MVP merge**: once the integration
  branch becomes `main`, set `[git] integration_branch = "main"`, then run `mirai ci setup` again
  and merge its MR into `main`; the launcher then checks out and triggers on `main`. Until that,
  `doctor` says the launcher names `mirai/pilot`, not the integration branch (54-49).
- **Keys:** Jet's existing keys are listed before 54. Per Q-1 (B), nothing to do for them.
- **GitHub Actions minutes:** the org's Free minutes for private repos are shared; `mirai-verify`
  costs about 1 minute per push to an MR. The test job stays off.

**Files `mirai init --refresh` rewrites:** `.mirai/framework/**` (among them `src/ci/*`,
`src/hooks/pre-push.js`, `src/proofs/*`, `src/sign/*`, `src/epic/chain.js`, `src/review/*`,
`src/ship/*`, `src/doctor/*`, `src/trace/*`, `src/redteam/*`), `.mirai/mirai.lock`, the docs. New
with the refresh: `.mirai/records/_mirai/update-<version>-<digest>.json` (54-13, signed by Jet at the
refresh). Not touched: `.mirai/config.toml` (no `[ci]` section until `mirai ci setup`),
`.mirai/context/**`, `.mirai/records/<ticket>/**`, the keys, Thudos's code.

**The red team goes stale: yes, at no extra cost.** 54 likely changes cage files (`src/sign/*`
through the journal; `src/redteam/*` for F134). 52 already makes the 55 update need **one full
`mirai redteam run --kept`, about 75–80 minutes**; 53's and 54's changes ride in that same run.

**What changes for Jet day to day:** `review-mr` shows a "mirai-verify" line; a red one blocks
the merge with the rule that failed. Adding a colleague after the MVP is a key MR, not a manual
file copy.

## Open questions

Every mechanical choice above is made and marked "mine". Five product questions; all answered (Q-5 by Jet, 2026-12-11):

**Q-1 (54, team keys) — does a new key need a co-sign by a key already listed?**
**Answered by Jet 2026-12-11: B.** Any `.pub` on the integration branch counts (today's rule).
Write access is the trust: whoever Jet gives write access is trusted to add keys; the person
merging a key MR is the gate. No co-sign, no root chain, no `mirai key reroot`; a lost key is
replaced by adding a new one and revoking the old. Consequence, stated in `docs/`: on a free plan
a key pushed straight to the integration branch counts. `mirai-verify` and `review-mr` still name
every key added or revoked in an MR ("adds key anna"), so a key in a big MR is never silent.

**Q-2 (54, GitLab) — where does the GitLab pipeline definition live?**
Interview: ~85%. Pick: ~65 (product).
- (A) In the repo (`.gitlab-ci.yml` including `.mirai/ci/gitlab-verify.yml`). Simple; but an MR
  can edit its own pipeline, so the check is **advisory** even with "Pipelines must succeed".
- (B) In a small second project MIRAI sets up (`<group>/mirai-ci`), named in the project's CI/CD
  setting "custom CI/CD configuration file" (`gitlab-verify.yml@<group>/mirai-ci`; all tiers).
  An MR can't change it, so with "Pipelines must succeed" (all tiers) the check is **enforced on
  GitLab Free**. One more project, and the project's own pipeline jobs must move into it or be
  included from the repo.
- (C) (A) by default; `doctor` names (B) as the one setting for an enforced gate.
**Answered by Jet 2026-12-11: C.** Same trust level as Q-1 (B): write access is the trust.
**Recommended: C.** Most teams already have a `.gitlab-ci.yml`, and moving it is a real change;
(A) works on day one. Teams that want a real gate on Free get the exact steps. The rehearsal
covers both (R5).

**Q-3 (54, Thudos) — does Thudos get the launcher on its `main` before the MVP is done?**
Interview: ~85%. Pick: ~70 (product).
- (A) Yes, at 55: one PR to `main` adding only `.github/workflows/mirai-verify.yml` (C1: GitHub
  reads `pull_request_target` workflows from the default branch). CI then checks every MR into
  `mirai/pilot`, advisory on GitHub Free. It touches `main` before the MVP merge.
- (B) No: until `mirai/pilot` merges into `main` (Jet, 2026-12-07), Thudos's gate is `review-mr`'s
  local `mirai-verify` (54-3, 54-27), the same function; `mirai ci setup` runs right after that
  merge, when Thudos becomes multi-developer.
**Answered by Jet 2026-12-11: B**, with this path to `main` (mine): at the 55 update Jet runs
`mirai ci setup` on `mirai/pilot` and commits the workflow there. GitHub reads
`pull_request_target` workflows only from the default branch, so on `mirai/pilot` the file does
nothing; it reaches `main` with the MVP merge. **The MVP-merge step (corrected, dev review
2026-12-11):** the launcher was rendered for `mirai/pilot` (`ref: mirai/pilot`, `branches:
[mirai/pilot, epic/*]`), so after the merge, once the integration branch becomes `main`, Jet sets
`[git] integration_branch = "main"` and runs `mirai ci setup` again; its MR into `main`
re-renders the launcher for `main` (checkout ref, trigger branches, lock hash). Until that MR is
merged, `doctor` says "the launcher on main checks out mirai/pilot, not the integration branch
main: run mirai ci setup" (54-49); before the MVP merge it says "merge gate: waiting for the
default branch (main)" (54-24). Tested in R1: the workflow committed on a non-default branch
runs nothing; after the merge to the default branch it runs on the next PR; re-rendered for the
new integration branch it runs on PRs into it.
**Recommended: B.** While Jet is the only developer, a host check adds nothing his `review-mr`
doesn't already run, and on GitHub Free it can't block anyway. (B) keeps `main` untouched until
the MVP is done, as decided. The CI path is proven on the sample app (R1–R5).

**Q-4 (54, revocation) — do signatures made before a key's revocation still count in an open MR?**
Interview: ~85%. Pick: ~70 (design).
- (A) Never: any signature in an unmerged MR by a revoked key fails, whatever its `ts`. Work it
  signed is re-proven (`mirai gate record`, or the ticket restarted).
- (B) By the `ts`, as today: signed before the revocation date → counts.
- (C) It depends on why: `mirai key revoke --reason retired` keeps (B)'s rule (a laptop
  replaced); `--reason lost` applies (A) (a key that may be in someone else's hands, who could
  write any `ts`).
**Answered by Jet 2026-12-11: C.**
**Recommended: C.** A signature's `ts` is written by the signer, so after a loss it proves
nothing; after a planned replacement, failing every open MR would cost a night's work for no
gain. One word at revocation keeps both cases right. What's already merged is never judged again.

**Q-5 (54, revocation) — how does an open epic recover when a land in it was signed by a key revoked as `lost`?** (dev review 2026-12-11)
**Answered by Jet 2026-12-11: A.**
Interview: ~80%. Pick: ~65 (product).
- (A) **Re-attest:** `mirai epic reattest <EPIC>` re-runs the gate on each affected land head,
  commits fresh gate proofs (current machine key) and a record on the epic tip,
  `.mirai/records/<EPIC>/reattest-<n>.json` (your key, a **decision**), listing the land SHAs and
  the new proofs; `verifyMr` accepts those lands by that record. The old review proofs stand on
  your signed decision; nothing is re-reviewed. Cost: one gate run per affected ticket.
- (B) **Rebuild:** `mirai epic rebuild <EPIC>` makes a new epic branch from the integration
  branch and re-lands every ticket with fresh review, gate and qa proofs. Nothing trusts the lost
  key; costs a full review per ticket and a new epic MR.
- (C) Re-attest with your decision only (no re-runs): cheapest, but trusts code a stolen key may
  have proven.
**Recommended: A.** It keeps Q-4's intent (work a lost key proved is checked again) at the cost of
tests, not reviews; a human decision names exactly what was re-checked. (B) stays the fallback
when you don't trust the reviewed code either.
