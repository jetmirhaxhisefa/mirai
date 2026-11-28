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

- **Options:** A: a DATE column: a calendar day with no time of day, which matches the PRD's "due date is the calendar day, in its owner's time zone". [S-1]; B: a DATETIME column (or TIMESTAMP): carries a time of day. TIMESTAMP is converted to UTC on storage and back to the session time zone on retrieval, and DATETIME is not. [S-1]
- **Pick:** A
- **Reason:** the research run's pick fits: a due date has no time of day here
- **Hard to reverse:** yes

### Q-2: Should the API validate a due date with Laravel's built-in date rules (such as after_or_equal:today) or with a custom rule that uses the browser's time zone?

- **Options:** A: the built-in rule or fluent `Date` rule, such as `todayOrAfter()`: "Ensure the date is after or equal to today." The Laravel 11 API page does not mention a time zone. I found no official statement of which zone "today" uses, so it should be tested before the team relies on it. [S-2]; B: a rule that compares against the owner's "today". The fluent rule's `after()` takes a `DateTimeInterface|string`, so the API can compute the owner's today and pass it in. The browser's zone is only a hint; the PRD says the owner's own time zone. [S-2]
- **Pick:** (Arlo's call)
- **Hard to reverse:** no

## Log

- 2026-11-28 Q-1: A, the research run's pick fits: a due date has no time of day here
- 2026-11-28 Q-2: your call, Arlo
