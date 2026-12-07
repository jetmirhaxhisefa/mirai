# Pilot checkpoint numbers (Thudos), 2026-12-07

Success = ticket merged without hand edits and at most 30 min of active review (stop below 40%).
BKT-51 not counted. Review minutes are Jet's own estimate (MIRAI recorded none: tickets were merged with `mirai merge`).

| Ticket | Merged | Active review | Hand edits | Counted as |
|---|---|---|---|---|
| BKT-52 | PR #6, 39857e3 | about 10 min | none | success |
| BKT-53 | PR #7 | about 5 min | none | success |
| BKT-54 | PR #10, 0eb4cd1 | about 5 min | none | success |

**3 of 3 counted tickets met the rule (100%, the stop line is 40%).**

What the numbers don't show (findings F-numbers in `findings.md`):
- Time to merge, not review: BKT-52 needed three stops and two framework releases (F86, F92); the cost was Jet's waiting and re-running, not review.
- Reviewer depth: BKT-53 and BKT-54 passed with 0 findings while the reviewer read less than the change (F96, F102).
- Dead ends, not in the count: BKT-59 (a lone ticket found in review) had no way onto `mirai/pilot` and no re-plan once red-locked (F98–F100); BKT-51's re-plan (F63).
- Working: red round before the lock (F103), review packet answering the owner's earlier questions (F97).

## After the checkpoint

| Ticket | Merged | Active review | Hand edits | Note |
|---|---|---|---|---|
| BKT-55 | PR #11 (head 52770c5), merge pending Jet | about 6–7 min (two questions, both answered by the code) | none, no changes requested | Rex: 0 blocking, 1 follow-up (two duplicate tests); read only the diff and the plan (F102 again); red round: 4 red, 2 passed on old code |
| BKT-56 | merged (PR number in the session's report), by Jet | ? (ask Jet) | none reported | a lock-in ticket: tests only, no red check (F104) |
| BKT-57 | merged, PR #13 (epic done) | about 5 min | none | e2e step cost 114 turns, 1.1 M tokens, 21 min (F106) |

Jet, 2026-12-07: "all PRs were pretty small". The epic was cut into small tickets (+48 to +224 lines), which is
what makes a 5-minute review possible; the numbers say nothing yet about a large ticket.
