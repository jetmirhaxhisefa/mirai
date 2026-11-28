---
id: ADR-0002
type: adr
template: adr@v1
status: proposed
date: "2026-11-28"
decision_makers: []
confidence: high
gate: [hard-to-reverse]
initiative: due-dates
upstream: [own-due-dates-prd]
components: [the tasks table, the Task model]
owner: mirai-architect
created: "2026-11-28"
---
# Store a task's due date as a nullable MySQL DATE column

PRD: [Due dates on my own tasks](../mirai/due-dates/prd.md)

## Summary

In the context of due dates on each person's own tasks, facing a day that must not shift between time zones, we decided for a nullable DATE column on the tasks table to achieve a stored day that is exactly the day the owner picked, accepting a column change and a data migration if tasks ever need a time of day.

## Context and problem

Decided by the owner: design-decisions.md Q-1. The PRD defines a due date as a calendar day in the owner's own time zone, with no time of day (FR-1, FR-3, A-1). The column type is fixed once dates are stored, since every later change rewrites them. A task without a date must stay as it is today (FR-5).

## Options considered

### A nullable DATE column

- Good, because MySQL stores a DATE with no time zone, so 2027-01-15 is read back as 2027-01-15 in every zone (per dev.mysql.com, the MySQL 8.0 manual on date types).
- Good, because "late" is then one comparison of two days: the stored day against the owner's today (FR-3).
- Bad, because a time of day later needs a column change and a migration of every stored date.

### A nullable DATETIME or TIMESTAMP column

- Good, because a time of day could be added later without a column change.
- Bad, because MySQL converts a TIMESTAMP from the session's zone to UTC and back, which can move a day across midnight (per dev.mysql.com, the MySQL 8.0 manual on date types).
- Bad, because a DATETIME needs the app to fix and store a time and a zone that the PRD doesn't have.

## Decision

We chose a nullable DATE column because it stores the owner's day as it is, with no zone to convert. The PRD asks for no time of day.

## Consequences

- Good, because a stored date never shifts when the server's or the session's time zone changes.
- Good, because a task without a date holds NULL and reads as today (FR-5).
- Bad, because a time of day later means a new column type and a data migration of every stored date.
- Neutral, because the API sends the date as `YYYY-MM-DD`, with no time part.

## Confirmation

review: each change to the tasks table or the Task model keeps `due_date` a nullable DATE, cast to a `Y-m-d` date, never a DATETIME or TIMESTAMP.

## Revisit when

- A requirement asks for a time of day on a task, or a reminder at a set time.

## Links

- [The due-dates HLD, Data](../mirai/due-dates/hld.md)
