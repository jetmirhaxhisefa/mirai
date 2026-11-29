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

- `backend/app/` (file listing): Http, Models, Policies and Providers only, with no Jobs folder
- searched `backend/app`, `backend/routes`, `backend/tests`, `docker`, `scripts`, `docker-compose.yml` and `README.md` for csv, dispatch and `queue:work`: no matches
- searched the whole checkout for `ShouldQueue`: no match in the app
- `backend/config/queue.php` (lines 14–45): default queue connection and the database driver
- `backend/database/migrations/0001_01_01_000002_create_jobs_table.php`: the jobs table
- `backend/phpunit.xml` (line 29): the queue setting in tests
- `docker-compose.yml`: the services the app runs
- No test level run: how the code reads answers the question.

## Finding

No job class runs on the queue today: the only queue wiring in the app is configuration, and the file listing of `backend/app` (Http, Models, Policies and Providers, no `Jobs` folder) and searches for `ShouldQueue`, `dispatch` and `csv` found no job and no import [C-1][C-5]. AC-SAMPLE-90.1 therefore has an empty list. The app has no CSV import yet either.
The queue is set up in configuration, but nothing in the app uses it and no service runs it [C-1][C-5]:
- The default connection is `database` [C-1]. The `database` connection reads the `jobs` table [C-2], and a migration creates that table [C-3].
- Tests force the `sync` connection, so queued work would run inline in tests [C-4].
- `docker-compose.yml` has the services `app`, `nginx`, `frontend`, `mysql` and `playwright`. None is a queue worker [C-5].
A queued CSV import would need one thing the app doesn't have: a long-running worker process, such as `php artisan queue:work`, as a new service [C-5]. The queue connection and the jobs table are already in place [C-1][C-3]. The import would also need its own job class, because none exists. That is app code and not infrastructure.

## Next steps

- Write a ticket for the worker service in `docker-compose.yml` if the owner chooses a queued import. Add a progress or status view to it, since the import would then run apart from the upload request.
- Nothing else: the question is answered.
- Ticket written from this finding: [SAMPLE-91](SAMPLE-91.md)

## Sources

- **Start:** the app's jobs folder and its queue configuration
- **Start:** the test levels, for how the app behaves today
- **C-1:** `backend/config/queue.php` lines 16–16 — "'default' => env('QUEUE_CONNECTION', 'database'),"
- **C-2:** `backend/config/queue.php` lines 38–41 — "'driver' => 'database',"
- **C-3:** `backend/database/migrations/0001_01_01_000002_create_jobs_table.php` line 14 — "Schema::create('jobs', function (Blueprint $table) {"
- **C-4:** `backend/phpunit.xml` line 29 — "QUEUE_CONNECTION"
- **C-5:** `docker-compose.yml` lines 6–7 — "services:"

## Notes

Not applicable — nothing beyond the question and its sources.
