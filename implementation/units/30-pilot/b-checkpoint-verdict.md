# B checkpoint verdict (Thudos), 2026-12-07

**Decision asked: GO.** Release the hold on units 52–58, after the fix unit 51i.

## The rule and the result

The stop rule (Jet's decision 2026-11-30): stop and rethink before Milestone C if under 40% of the
supervised pilot tickets merge without hand edits, or a ticket needs over 30 min of active review.

| Ticket | Active review | Hand edits | Counted |
|---|---|---|---|
| BKT-52 | about 10 min | none | yes |
| BKT-53 | about 5 min | none | yes |
| BKT-54 | about 5 min | none | yes |
| BKT-55 | about 6–7 min | none | after the checkpoint |
| BKT-56 | not given | none reported | after the checkpoint |
| BKT-57 | about 5 min | none | after the checkpoint |

**Counted: 3 of 3 (100%), every review under 30 min. The epic `german-public-holidays` (BKT-51 to
57) is merged.** Numbers: [checkpoint-numbers.md](checkpoint-numbers.md).

## What the numbers don't say

1. **Small tickets.** Every PR was +48 to +224 lines (Jet: "all PR were pretty small"). The result
   holds for small tickets in a known feature, not yet for a large or messy one.
2. **Review minutes are Jet's estimates.** MIRAI recorded none (merged with `mirai merge`); unit 56
   should measure them.
3. **The cost was waiting, not review.** BKT-52 stopped three times and needed two framework
   releases (F86, F92); BKT-51 needed a restart and was not counted.
4. **The reviewer reads too little.** Rex passed BKT-53, 54, 56 and 57 in about 10 seconds each,
   reading only the diff and the plan (F96, F102, F107). One real problem (BKT-53's old clock
   tests) was found by the session and Jet, not by the review.
5. **Dead ends outside the count.** A ticket whose work must change a locked test, or found during
   review, has no way out inside MIRAI (F63, F98–F100): BKT-59 is parked for that reason.
6. **Cost.** BKT-57's e2e step: 114 turns, 1.1 M tokens, 21 min for +48 lines (F106).

## What follows

1. **Unit 51i** (Jet "yes" 2026-12-07): F99/F100 (re-plan out of a lock dead end; `drop` ends a
   stopped run), F98 (a follow-up ticket reaches the integration branch), F81 (no "run" after a
   merge), F92 (`init --refresh` updates the session server), F95 (one step-by-step block at every
   gate), and a "next ticket" line in `mirai status`. Release 0.4.5.
2. **Pilot:** BKT-59 (before 2027-01-01), then BKT-58.
3. **The pilot log review** (Jet 2026-12-04), scope confirmed first.
4. **Units 52–58** in roadmap order. Rex's depth (F96, F102) and the e2e cost (F106) go to their
   units' specs (56/57) or a unit of their own, Jet decides.
5. **Later ideas, not started:** F101 (work found in review), P45 (tests at scale), the full
   rehearsal.
