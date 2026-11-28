---
id: due-dates-research-questions
type: research-questions
template: research-questions@v1
owner: you
created: "2026-11-28"
initiative: due-dates
---
# Design questions: due dates on tasks

## Stack summary

Laravel 11 on PHP 8.3 with MySQL 8, a React front end calling a JSON API; one app server.

## Questions

### Q-1: Should a task's due date be stored as a MySQL DATE column or a DATETIME (or TIMESTAMP) column in Laravel 11?

Why it matters: it decides the migration, how "overdue" is compared, and whether a time of day can be added later without a data migration.

### Q-2: Should the API validate a due date with Laravel's built-in date rules (such as after_or_equal:today) or with a custom rule that uses the browser's time zone?

Why it matters: the built-in "today" is the server's, which can be a day off for the user.
