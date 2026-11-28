---
id: due-dates-design-decisions
type: design-decisions
template: design-decisions@v1
owner: you
created: "2026-11-28"
initiative: due-dates
research: research.md
---
# Design decisions: own-due-dates-prd

## Decisions

### Q-1: Should a task's due date be stored as a MySQL DATE column or a DATETIME (or TIMESTAMP) column in Laravel 11?

- **Options:** A: a DATE column (calendar day only, no time, no time-zone conversion). MySQL's DATE range is 1000-01-01 to 9999-12-31. [S-1] Laravel can send it to the front end as `Y-m-d` through a `date:Y-m-d` cast. [S-2]; B: a DATETIME column. It has no time-zone conversion in MySQL, and its range starts at 1000-01-01, so it holds a day now and a time of day later. [S-1]; C: a TIMESTAMP column. MySQL converts it from the session time zone to UTC on storage and back on retrieval, and its range ends at 2038-01-19 03:14:07 UTC. [S-1]
- **Pick:** A
- **Reason:** a due date here is a day, with no time
- **Hard to reverse:** no

## Log

- 2026-11-28 Q-1: A, a due date here is a day, with no time
