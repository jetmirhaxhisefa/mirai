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

- **Option A:** a DATE column (calendar day only, no time, no time-zone conversion). MySQL's DATE range is 1000-01-01 to 9999-12-31. [S-1] Laravel can send it to the front end as `Y-m-d` through a `date:Y-m-d` cast. [S-2]
- **Option B:** a DATETIME column. It has no time-zone conversion in MySQL, and its range starts at 1000-01-01, so it holds a day now and a time of day later. [S-1]
- **Option C:** a TIMESTAMP column. MySQL converts it from the session time zone to UTC on storage and back on retrieval, and its range ends at 2038-01-19 03:14:07 UTC. [S-1]
- **Pick:** A (DATE). The PRD defines a due date as a calendar day, with no time. Late means "from the day after" the date, in the owner's time zone (PRD A-1, FR-3). A DATE stores exactly that day, and MySQL does no time-zone conversion on DATE. [S-1] Laravel can serialize the value as a plain `Y-m-d` day for the React client. [S-2] Comparing it with the owner's local "today" is then a day-to-day comparison. Reading the PRD, the "today" in that comparison has to come from the owner's time zone, not the server's. That follows from how MySQL treats time zones. [S-1]
- **Runner-up:** B (DATETIME), when the owner later wants a time of day on a due date (reminders are a non-goal today, NG-1). DATETIME is not converted by MySQL, so it can hold a local time as is. [S-1] Moving from DATE to DATETIME is then a column change plus a decision on what time the old dates get. TIMESTAMP (C) is the weakest fit: its stored value shifts if the session time zone changes, and its range ends in 2038. [S-1]
- **Against the pick:** DATE cannot hold a time of day, so adding one later means a migration that changes the column type, or a second column. The stored day also carries no time zone, so the app must decide on every comparison which time zone "today" is in. [S-1]

## Sources

- **S-1:** [MySQL 8.0 Reference Manual: Date and Time Data Types](https://dev.mysql.com/doc/refman/8.0/en/datetime.html) — accessed 2026-11-28 — "MySQL converts `TIMESTAMP` values from the current time zone to UTC for storage, and back from UTC to the current time zone for retrieval. (This does not occur for other types such as `DATETIME`.)"
- **S-2:** [Eloquent: Serialization (Laravel 11.x)](https://laravel.com/docs/11.x/eloquent-serialization) — accessed 2026-11-28 — "'birthday' => 'date:Y-m-d',"

## Sources consulted

- https://laravel.com/docs/11.x/migrations: fetched, but the page was too large for me to read the column-type descriptions, so nothing is cited from it. The Laravel `date`, `dateTime` and `timestamp` migration methods map to the MySQL types of the same name, but I did not verify that from the Laravel 11 page.

## Suspicious pages

None.
