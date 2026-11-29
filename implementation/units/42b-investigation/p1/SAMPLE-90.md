---
id: SAMPLE-90
type: investigation
template: investigation@v2
ticket_type: Investigation
repo: "."
risk: normal
size: S
priority: normal
order: 1
verify: "The finding answers each criterion, each claim with its source."
covers_fr: []
covers_ac: []
after: []
---
# Which jobs run on the queue today

## Question

Which of our jobs run on the queue today, and would the CSV import need new infrastructure to move there? The choice between a synchronous and a queued import waits on this answer.

## Acceptance criteria

- AC-SAMPLE-90.1: The queued jobs are named
  - Given the app as it is on the integration branch
  - When the investigation is finished
  - Then the finding lists each job class that runs on the queue, with its file
- AC-SAMPLE-90.2: The infrastructure gap is named
  - Given the queue setup in the app's configuration
  - When the investigation is finished
  - Then the finding says whether a queued CSV import needs anything the app doesn't have, and what

## Looked at

- `backend/app/` (whole folder, by file list and a search for `ShouldQueue`, `dispatch`, `Job`, `Queueable`): looking for job classes
- `backend/config/queue.php` (lines 16–45): the queue setup
- `backend/database/migrations/0001_01_01_000002_create_jobs_table.php` (lines 12–30): the queue tables
- `backend/phpunit.xml`, `docker-compose.yml`, `docker/php/entrypoint.sh`: how the queue is set for tests and what runs in the containers
- run_tests `unit`, run t-20261128-220710-c3249f: how the app behaves today

## Finding

**AC-SAMPLE-90.1 (queued jobs):** No job class runs on the queue today, so there is no list of classes and files. `backend/app/` holds only Providers, Models, a Policy, Http Requests and Controllers. It has no `Jobs` folder. A search of `backend/` for `ShouldQueue`, `dispatch` and `Queueable` found nothing outside the queue config and the jobs migration. The only queue-related hits are the `jobs` table migration [C-2] and the test setting [C-3]. No CSV import code exists in the project either (a search for "csv" outside the tooling and docs folders found nothing).
**AC-SAMPLE-90.2 (infrastructure gap):** The app already has the queue plumbing a queued import would use, but no worker is defined to run it [C-1][C-2][C-5].
- The default queue connection is `database` [C-1].
- The `jobs` table is created by a migration [C-2], and the container entrypoint runs `php artisan migrate` [C-4].
- Tests force the `sync` connection [C-3], so a queued import would run inline under test.
- The services in `docker-compose.yml` are app, nginx, frontend, mysql and playwright [C-5]. The entrypoint only runs migrate and seed [C-4]. A search for "queue" in `docker-compose.yml` and `docker/` found nothing. So no queue worker process (`php artisan queue:work`) is defined [C-5][C-4].
- A queued CSV import would therefore need a worker process added to the deployment, for example another service or a supervised process [C-5][C-4]. It would not need a new queue backend or a new table, since the `database` connection and the `jobs` table already exist [C-1][C-2].
- The import job class and the import itself would be new code, since a search found no job classes and no CSV code in the project [C-2].
**Tests:** The `unit` level has 32 passing tests and 1 failing test, `KnownFailureSeedTest::test_known_failure_seed` [T-1], which is unrelated to queues. None of the tests cover jobs or queues, so the tests show nothing about queue behaviour [T-1].

## Next steps

- Decide sync or queued import knowing that queueing needs a worker process but no new backend. If queued, write a ticket that adds the worker to `docker-compose.yml` or the deployment, and one for the import job.
- Nothing in the code shows where production runs its workers. The owner should confirm that deployment setup.

## Sources

- **Start:** the app's jobs folder and its queue configuration
- **Start:** the test levels, for how the app behaves today
- **C-1:** `backend/config/queue.php` line 16 — "'default' => env('QUEUE_CONNECTION', 'database'),"
- **C-2:** `backend/database/migrations/0001_01_01_000002_create_jobs_table.php` line 14 — "Schema::create('jobs', function (Blueprint $table) {"
- **C-3:** `backend/phpunit.xml` line 29 — "<env name="QUEUE_CONNECTION" value="sync"/>"
- **C-4:** `docker/php/entrypoint.sh` line 24 — "php artisan migrate --force"
- **C-5:** `docker-compose.yml` line 30 — "  nginx:"
- **T-1:** run_tests run `t-20261128-220710-c3249f`, level `unit` — fail

## Notes

Not applicable — nothing beyond the question and its sources.
