---
id: due-dates-research
type: research
template: research@v1
owner: arlo
created: "2026-11-28"
initiative: due-dates
questions: research-questions.md
---
# Research: due dates on tasks

## Answers

### Q-1: Should a task's due date be stored as a MySQL DATE column or a DATETIME (or TIMESTAMP) column in Laravel 11?

- **Option A:** a DATE column: a calendar day with no time of day, which matches the PRD's "due date is the calendar day, in its owner's time zone". [S-1]
- **Option B:** a DATETIME column (or TIMESTAMP): carries a time of day. TIMESTAMP is converted to UTC on storage and back to the session time zone on retrieval, and DATETIME is not. [S-1]
- **Pick:** A, because the PRD defines a due date as a calendar day. A DATE value has no time zone to convert, so "2027-01-15" stays 2027-01-15. "Late" is then a plain comparison of that day with the owner's today (A-1). [S-1]
- **Runner-up:** B (DATETIME, not TIMESTAMP), when the owner decides that tasks get a time of day. DATETIME is not converted between time zones, so the app would have to store and interpret the zone itself. TIMESTAMP would also be converted by the session time zone, and it ends in 2038. [S-1]
- **Against the pick:** adding a time of day later needs a column change and a data migration. A DATETIME column would avoid that. The PRD has no time of day, so this saves work for something not asked for. [S-1]

### Q-2: Should the API validate a due date with Laravel's built-in date rules (such as after_or_equal:today) or with a custom rule that uses the browser's time zone?

- **Option A:** the built-in rule or fluent `Date` rule, such as `todayOrAfter()`: "Ensure the date is after or equal to today." The Laravel 11 API page does not mention a time zone. I found no official statement of which zone "today" uses, so it should be tested before the team relies on it. [S-2]
- **Option B:** a rule that compares against the owner's "today". The fluent rule's `after()` takes a `DateTimeInterface|string`, so the API can compute the owner's today and pass it in. The browser's zone is only a hint; the PRD says the owner's own time zone. [S-2]
- **Pick:** B, because the PRD (FR-4, A-1) judges "before today" in the owner's time zone, and nothing I found says the built-in "today" follows that zone. The fluent `Date` rule can take the computed day, so no new rule class is needed. [S-2]
- **Runner-up:** A, when every user is in the server's time zone, or when a day's error at midnight is acceptable. It is the simplest and needs no zone from the client. [S-2]
- **Against the pick:** the API must get a zone from the client, and a client can send a wrong or false zone. The effect is small, since a person can only affect their own tasks (NFR-1). The PRD does not say where the owner's zone is stored. [S-2]

## Sources

- **S-1:** [MySQL 8.0 Reference Manual: The DATE, DATETIME, and TIMESTAMP Types](https://dev.mysql.com/doc/refman/8.0/en/datetime.html) — accessed 2026-11-28 — "MySQL converts `TIMESTAMP` values from the current time zone to UTC for storage, and back from UTC to the current time zone for retrieval."
- **S-2:** [Laravel 11.x API: Illuminate\Validation\Rules\Date](https://api.laravel.com/docs/11.x/Illuminate/Validation/Rules/Date.html) — accessed 2026-11-28 — "Ensure the date is after or equal to today."

## Sources consulted

- https://dev.mysql.com/doc/refman/8.0/en/date-and-time-types.html: overview page only, with no wording I needed.
- https://github.com/laravel/framework/issues/20940 and the Laracasts threads: forum and issue threads about time parts in date rules, not about time zones, so not cited.

## Suspicious pages

None.
