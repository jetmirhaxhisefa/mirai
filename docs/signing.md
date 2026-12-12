# Signing in MIRAI

Some moves only you may make: approving a ticket, dropping one, resuming a stopped run,
unparking. MIRAI signs each of them with a key on your machine, so it can tell your decisions
apart from anything else that writes a file (decision D-17). A signature proves your key was
used, not that you were there: see "What it does and doesn't protect" and unit 18e's limits in
`docs/agent-safety.md`.

## Set up (once per machine, once per repo)

1. In the repo, in your own terminal:
   ```
   mirai key new
   ```
   - **On a machine with no key yet,** this makes an Ed25519 key pair. The private key goes in
     `~/.config/mirai/` (yours only). The public key goes in `.mirai/keys/<key-id>.pub`, in the
     repo.
   - **On a machine that already has a key,** it writes that key's public file into this repo.
     There's one key per machine.
2. **Commit that file by itself, and push it to the integration branch yourself.** MIRAI never
   commits keys.
3. `mirai key show` tells you when the key is on the integration branch and signatures verify.

## Every day

- `mirai approve <ticket> --file <ticket file>`:
  - asks "accepted as is / edited / rejected", with an optional one-line reason;
  - asks you to type the ticket key to confirm;
  - signs your decision over the file's exact bytes.
- `mirai drop <ticket>`: the same confirmation, then a signed move to `dropped`.
- Both need a terminal; a piped or headless agent-run command is refused. A process that makes its
  own terminal isn't (below).

## Plan approvals (unit 08b; recorded by the plan gate, unit 21)

Approving a plan signs `approvalHash` over:
- its frozen block (Intent, Boundaries, Edge cases);
- its Declared changes rows;
- the fields `ticket`, `acs`, `risk`, `tdd`, `tests` and `round`.

The signing context is `mirai/plan-approval/1:<repo-id>`, its own, so a plan approval can't
pass for a journal line (`mirai/journal/<version>:<repo-id>`), where document approvals go. An edit to any
signed part needs a new approval. The code map, the tasks and the logs may change.

## Branch records (unit 22)

Every ticket branch MIRAI makes starts with a commit of `.mirai/records/<ticket>/branch.json` (D-15): the ticket, the branch, the commit it started from and when. It's signed with your key, or the machine key once it's set up, under its own context, `mirai/branch-record/1:<repo-id>`. So CI and the pre-push hook (unit 26) can see the branch is MIRAI's even without the store. `mirai branch verify [<branch>]` checks it with the integration branch's public keys, as CI will. Unattended, only the machine key signs one (unit 29b). An epic's branch starts with a signed epic branch record the same way (`.mirai/records/<EPIC>/epic-branch.json`, unit 53).

## Proofs (unit 25a)

`mirai gate record <ticket>` mints a ticket's **proofs** after Rex's review passed: a `review` proof and a `gate` proof in `.mirai/records/<ticket>/`, each its own immutable file (`review-r1-<hash>.json`, `gate-r1-<hash>.json`), signed with your key, or the machine key once it's set up, under `mirai/proof/1:<repo-id>`, and committed on the ticket's branch by MIRAI. They're bound to the ticket's **code hash** (D-16): a clean rebase keeps them, any code change doesn't. They say only that the review and the gate passed for that code, never what was found. **Unit 51 adds a third, the `qa` proof** (`qa-r<n>-<hash>.json`): minted only from QA's pass of the reviewed code (with the `qa` gate `human`, after your approval), it carries the QA run (its number, its commit, its record's hash), the criteria by result and Ivy's launches. It's required beside the other two for a branch whose signed branch record was created on or after **`QA_CUTOFF`** (one line in `src/proofs/records.js`, set in unit 51's approval commit, as `TRACE_CUTOFF` was); a branch created before needs `review` and `gate` only. A branch with no branch record that verifies counts as created now. `mirai gate check <ticket>` recomputes the hash and checks them with the integration branch's public keys only, as the pre-push hook (unit 26) and CI (unit 54) will. With the machine key set up (unit 29b), `mirai run` signs them with it, from your session too. Without it, they're signed in your terminal only.

## Your passphrase and the machine key (unit 29b)

Two keys, each for its own kind of signature:

| Your key | The machine key |
|---|---|
| your decisions: approving a ticket or a plan, merge, drop, unpark, resume, accepting a red-team blocker | MIRAI's records: the baseline, red-team results, the tested Claude Code, branch records, review, gate and QA proofs; and MIRAI's own acts, a land and an epic sync (unit 53) |
| `~/.config/mirai/signing.ed25519`, **encrypted with your passphrase** | `~/.config/mirai/machine.ed25519`, plain (MIRAI signs with nobody there) |
| `.mirai/keys/<id>.pub` | `.mirai/keys/<id>.machine.pub` |

**A decision signed by the machine key never counts**: the journal, plan approvals and accepted blockers verify only with your key. Records verify with either, so everything your key signed before stays valid.

## MIRAI's own acts in the journal: `by: 'machine'` (unit 53)

Two things MIRAI does on its own are journal lines signed with the **machine key**, marked
`by: 'machine'`:

- **`landed`:** MIRAI merged a proven ticket into its epic branch ([run.md](run.md), "The land").
  The line names the ticket, the epic, the MR, the head, the parent it landed on, the code hash
  and the three proofs' file hashes. It's written before the host is asked to merge.
- **`epic_synced`:** MIRAI merged the integration branch's new commits into an epic branch.

Such a line must be signed, and verifies only with a `.machine.pub` key committed on the
integration branch and not revoked; one signed with your key, or with none, is refused. **It never
counts as your decision**: nothing that needs your signature (an approval, a merge, an ok on a
landed ticket) is satisfied by a machine line. Your decisions on an epic stay `by: 'human'`: your
`ticket_reviewed` ok, a send-back, `mirai restart`, `mirai epic sync <EPIC> --accept`, and the
`approval` of kind `epic-merge` when you merge the epic.

**No machine key, no land.** An epic ticket is refused before its run starts until the machine
key is set up: `mirai key new --machine`, then `mirai key publish` (one key MR into the integration
branch). MIRAI never lands with your key instead.

**Several laptops:** each one has its own machine key (`mirai key new --machine` on each), and
each `.machine.pub` reaches the integration branch by its own key MR (`mirai key publish`). Every committed machine key verifies,
so a land made on one laptop checks on the other, and in CI.

Setting it up, in your terminal:

```
mirai key protect          # your existing key, encrypted; same id, so its signatures still verify
mirai key new --machine    # the machine key
mirai key publish          # your key and the machine key, with their claims, in one key MR
mirai key status           # both keys, and whether yours is unlocked
```

Each decision asks **your passphrase in place of typing the ticket key**. (A key that isn't protected still takes the typed key.) With the machine key on the integration branch, `/mirai run` from your session signs the proofs with it and goes on to the MR, so you're asked only at the plan and the merge. `mirai key passphrase` changes the passphrase; a forgotten one can't be recovered: `mirai key new --replace`, then revoke the old key. **Its length is yours to choose** (no minimum, only not empty): the key file stays readable, encrypted, so a copy can be guessed at offline with no lockout, and Node's encryption makes each guess cheap. A long passphrase keeps that impractical; a short one may not.

**How long it stays unlocked is your setting:** `[signing] unlock` in `~/.config/mirai/config.toml` (your global file only; a project can't set it).

- `"each"` (the default): your passphrase for each decision; nothing stays unlocked.
- a duration up to 30 days (`"8h"`, `"3d"`): after you type it, a small MIRAI process keeps your key unlocked that long. `mirai key unlock` asks your passphrase and starts that time now. `mirai key lock` locks it, so does a restart.
- **The cost:** while it's unlocked, any program running as you, a Claude session included, can ask that process to sign. The real-terminal check stays, but a session can fake a terminal (`expect`, `script`). So for the time you choose, a session can sign as you; outside it, it can't. `mirai doctor` and `mirai key status` show "unlocked until".

Touch ID is later work: a key behind biometry needs an Apple-signed helper (the data-protection keychain refuses an unsigned one, error -34018).

The Claude login token stays a plain file (only you can read it): a session already runs on your own Claude login, so MIRAI's token gives it nothing new. `mirai key new`, `key protect` and `token set` add MIRAI's deny rules (no reading or editing `~/.config/mirai` and MIRAI's home) to your user-level Claude Code settings, in each config that's there (`~/.claude-private`, which links to your synced `~/claude-config`, and `~/.claude`), so no session reads them by accident.

## When a key changes

- **Publish (unit 54):** `mirai key publish` puts your key, its claim (your label, signed by the key
  itself) and, when this laptop has one, the machine key and its claim in **one commit** on
  `mirai/keys-<id>`, pushes it and opens one key MR into the integration branch. A colleague with a
  listed key merges it with `mirai review-mr --key <number>`: it shows each new key's label and
  fingerprint, and asks whether it matches what you read them (`mirai key show`) by another channel.
- **Rotate:** `mirai key new --replace`, `mirai key publish`, then
  `mirai key revoke <old id> --reason retired`.
- **A lost or stolen laptop:** from another machine, `mirai key revoke <its id> --reason lost`.
  Each revocation goes by its own key MR and names its reason:
  - `retired`: signatures made before the revocation still verify, later ones fail;
  - `lost`: every signature by that key in an **unmerged** MR fails, whatever its time, and that work
    is proven again. Merged work is never judged again. In an open epic, `mirai epic reattest <EPIC>`
    re-checks the lands it signed (docs/ci.md).
- **Any listed key counts (unit 54):** every person's key on the integration branch, not revoked,
  can sign any decision, locally and in CI; who may approve whose plan is later work. `mirai doctor`
  lists every key by its label (a key from before unit 54, without a claim, shows "no label"), its
  kind, whether it's revoked, its fingerprint and the commit and author that added it.
- **Never delete or edit a `.pub`:** every line it signed would stop verifying. Revoke it
  instead. The key-change rule refuses deleting or editing one.

## What it protects, honestly

This resists accidental and casual forgery:
- an agent can't approve by writing a line or by editing a status file;
- an approval stops verifying when the file changes afterwards;
- a signed line copied into another repo, or passed off as another kind of record, doesn't
  verify;
- CI can check signatures with only the committed public keys, so a pull request can't steal a
  secret.

Agents run as your own user, without a container, so it is only as strong as what keeps them
away from three things:
- **The private key** (`~/.config/mirai/signing.ed25519`; encrypted with your passphrase since unit 29b).
- **The human-only commands** (`mirai approve | drop | key`). The real-terminal check stops piped
  input and headless runs. It doesn't stop a process that drives a terminal itself, such as
  `expect`, `script`, `unbuffer` or a pty.
- **Git's own files.** Locally, "committed on the integration branch" means "on your local
  branch". A process that can move that ref could make its own key look committed.

The deny rules and the sandbox (units 13 and 18) close those paths for headless agents. Your own
sessions have no sandbox, and a wrapped command there read the key and signed through `script`
(unit 18e, probed). Since unit 29b, your key file is encrypted: a session that reads it gets nothing
it can sign with, and one that drives a terminal doesn't know your passphrase (probed: R1). That
holds while your key is locked (`signing.unlock = "each"`, or outside the time you set). The final check for code is CI, against the
remote's base commit (unit 54), but a stolen key's signature passes it.

A signature's time is written by the signer. Someone who holds a revoked key could backdate a
signature: revocation stops later use, not a stolen key used with an old date. CI can also
compare against commit times.
