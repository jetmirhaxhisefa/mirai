# Handover: finishing a ticket by hand, and taking it back

Unit 46 (D-50). Any ticket MIRAI is working on can be given to you to finish by hand, and you can
give it back at any point. Both are your decisions: signed, in your own terminal, with the ticket
key typed back. Neither runs from a Claude Code session (`/mirai handover` and `/mirai handback`
answer with the command to type).

## `mirai handover <ticket>`

```
mirai handover PMT-31
```

- **When:** the ticket is `in-progress` (and no run of it is going), `in-review`, `blocked` or
  `built`. The checkout must be on the ticket's branch, with nothing uncommitted.
- **What MIRAI does:**
  1. commits a signed `.mirai/records/<ticket>/handover.json` on the branch: the ticket, the
     branch, `at_sha` (the branch's head: the last commit MIRAI is answerable for), your key and
     the time. It is the branch's last MIRAI commit;
  2. pushes it, through the same push check as `mirai ship` (when the repo has an `origin`);
  3. takes the branch out of MIRAI's registry, and moves the ticket to **`taken-over`**, out of
     MIRAI's queue. The journal gets a signed `ticket_handed_over` line (the ticket, the branch,
     `at_sha`, the handover commit, the record's hash).
- **Then the branch is yours.** Commit and push as you like: your commits need no `Mirai-Ticket`
  trailer, and the pre-push hook checks only the secret scan beyond `at_sha` (docs/pre-push.md).
  Merge commits are fine. Don't rebase it: the handover record counts only on the commit MIRAI
  made it on, right after `at_sha`, so a rebased branch is refused (`bad-record`).
- **Finishing it on the host:** merge the branch there. `mirai status` shows the ticket `done`,
  "finished by hand, no MIRAI proofs": nothing past `at_sha` was reviewed by MIRAI.

`taken-over` isn't the same as a build's `handed-over` outcome (the developer handing a green step
to MIRAI's checks).

## `mirai handback <ticket> --kai | --rex-only`

You give the ticket back, in one of two modes:

| Mode | When | The ticket goes to | Then |
| --- | --- | --- | --- |
| `--kai` | you did part of it | `in-progress` | `mirai build <ticket>`: the developer builds what's left; the reviewer reviews the whole branch |
| `--rex-only` | you did all of it | `in-review` | `mirai review <ticket>`, `mirai gate record <ticket>`, `mirai ship <ticket>`, `mirai merge <ticket>`, as any ticket |

What happens, in order:

1. MIRAI fetches the branch from the host: your local branch must hold everything the host has
   (else `git merge --ff-only origin/<branch>` first). It shows your commits since the handover
   commit. They must be a straight line (no merge commits: rebase them onto the handover commit),
   and must not touch `.mirai/records/` or `.mirai/keys/`.
2. `--kai`: MIRAI lists the ticket's acceptance criteria; you type the numbers of the ones you
   finished (`1,3`; empty for none). Then an optional one-line note, which the developer reads.
3. **Your commits go through the gate at once:** the secret scan, protected paths, and the test
   levels against the baseline. A secret, a protected path (`gate.code_paths`' and the registry's
   protected paths: a change there would park the ticket for `scope`), or a test that isn't green
   stops the handback, with nothing written; the ticket stays `taken-over`.
4. You type the ticket key. MIRAI commits a signed `.mirai/records/<ticket>/owner-commits.json`:
   your range (`handover commit..your head`), each commit's id, the mode, your key. The branch is
   registered again. The journal gets a signed `ticket_handed_back` line (the mode, your range,
   the ACs you ticked, your note).

From then on the branch is MIRAI's again: **commits after the owner-commits record need the
trailer**; your signed range doesn't. The proofs, the MR and the merge work as for any ticket.

**What the agents see (`--kai`).** The developer's and the reviewer's inputs get
`owner-work.md`: the ACs you ticked, each "done by the owner, commits `<range>`", and your note.
The developer builds the rest and leaves your work as it is. The reviewer reviews the whole branch,
your commits included, and raises a blocking finding for an AC you ticked that your commits don't
cover.

A branch can be handed over and taken back once; a second round on the same branch isn't built yet
(start the ticket again instead). `mirai resume` is something else: it goes on with a stopped run.
