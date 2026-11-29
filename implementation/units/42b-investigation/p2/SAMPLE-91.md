---
id: SAMPLE-91
type: investigation
template: investigation@v2
ticket_type: Investigation
repo: "."
risk: normal
size: S
priority: normal
order: 1
web: true
verify: "The finding answers each criterion, each claim with its source."
covers_fr: []
covers_ac: []
after: []
---
# Is the framework's job batching fit for a large import

## Question

Is the framework's job batching fit for a 10,000-row import in this app? Splitting the CSV import into batched jobs waits on this answer.

## Acceptance criteria

- AC-SAMPLE-91.1: Batching's limits are named with their source
  - Given the framework's current documentation
  - When the investigation is finished
  - Then the finding names what batching needs (a table, a queue driver) and its limits, citing the docs
- AC-SAMPLE-91.2: The app's readiness is named
  - Given the app as it is on the integration branch
  - When the investigation is finished
  - Then the finding says whether the app has what batching needs, citing its files

## Looked at

- `backend/database/migrations/0001_01_01_000002_create_jobs_table.php` (lines 1–59): jobs, job_batches, failed_jobs tables
- `backend/config/queue.php` (lines 16, 105–108): default queue driver and batching config
- `backend/phpunit.xml` (line 29): test queue driver
- `docker-compose.yml`, searched for "queue" and "worker": no match
- `research.md`: the earlier web run (read only partly the Laravel 13.x Queues page)

## Finding

Batching limits (AC-1): the only documented fact I can cite is that batch records are kept and finished batches older than 24 hours are pruned by default [S-1]. The research run also said it did not read the docs on the `job_batches` migration, failure handling or DynamoDB storage, so I make no claim about those. The docs' full list of what batching needs, and its other limits, is not established here.
App readiness (AC-2): the app already has a `job_batches` table, created in its migration [C-1]. The default queue connection is `database` [C-2], and batching is configured to use the `job_batches` table [C-3]. Whether this meets batching's requirements is unconfirmed until the docs are read, and no queue worker was found (see Gaps).
Gaps: the test suite runs the queue as `sync` [C-4], so tests won't exercise real queued batches. I found no queue worker in `docker-compose.yml` and no `queue:work` or `queue:listen` anywhere in the project outside `composer.lock`, so a worker may not run in the app's setup. This is an absence in a search, not a confirmed fact. The batching config falls back to the `sqlite` connection if `DB_CONNECTION` is unset [C-3].

## Next steps

- Write a ticket to research the Laravel docs on batching in full (requirements, failure handling, `allowFailures`, pruning). Cite them by page text.
- Confirm how a queue worker would run in docker and in production, since none is defined in the repo.
- Decide on scheduling `queue:prune-batches` once the docs are read. Neither the code nor the research gives anything on a 10,000-row import's performance, and I found no pruning schedule in the app.

## Sources

- **Start:** the framework's documentation on job batching
- **Start:** the app's queue configuration and migrations
- **C-1:** `backend/database/migrations/0001_01_01_000002_create_jobs_table.php` lines 24–25 — "Schema::create('job_batches', function (Blueprint $table) {"
- **C-2:** `backend/config/queue.php` line 16 — "'default' => env('QUEUE_CONNECTION', 'database'),"
- **C-3:** `backend/config/queue.php` lines 105–107 — "'table' => 'job_batches',"
- **C-4:** `backend/phpunit.xml` line 29 — "<env name="QUEUE_CONNECTION" value="sync"/>"
- **S-1:** web, from research.md: [Queues (Laravel 13.x)](https://laravel.com/docs/13.x/queues) — "By default, all finished batches that are more than 24 hours old will be pruned."

## Notes

Not applicable — nothing beyond the question and its sources.
