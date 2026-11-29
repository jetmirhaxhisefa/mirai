---
id: SAMPLE-91
type: story
template: story@v2
ticket_type: Story
repo: "."
risk: normal
size: S
priority: normal
order: 1
verify: "An integration check runs docker compose config and confirms a queue worker service exists with the queue command; the service is started and shows as running."
covers_fr: []
covers_ac: []
governed_by: []
after: []
upstream: [SAMPLE-90]
files_likely:
  - docker-compose.yml
e2e: false
---
# A queue worker runs with the app's services

## Description

The app's services include a queue worker, so work put on the queue is picked up and run apart from the web request. The queue connection and the jobs table already exist; this adds the one missing piece, the long-running worker process. It is only needed if the owner chooses a queued CSV import: this story stands or falls with that choice, and it does not build the import.

## Acceptance criteria

- AC-SAMPLE-91.1: The worker is a service of the app
  - Given the project's `docker-compose.yml`
  - When `docker compose config --services` is run
  - Then the list includes a service named `queue`, next to `app`, `nginx`, `frontend`, `mysql` and `playwright`
- AC-SAMPLE-91.2: The worker runs the queue command
  - Given the `queue` service is defined
  - When `docker compose config` prints it
  - Then its command is `php artisan queue:work`, and it uses the same image, the same backend mount and the same network as `app`
- AC-SAMPLE-91.3: The worker waits for the database
  - Given the stack is stopped
  - When `docker compose up -d queue` is run
  - Then `mysql` is healthy before `queue` starts, and `queue` shows as running 60 seconds after it starts
- AC-SAMPLE-91.4: The worker takes a job from the queue
  - Given the `queue` service is running and a test-only closure job, `dispatch(function () { logger('queue-check'); });` run in `php artisan tinker` on `app`, has put one row in the `jobs` table
  - When 30 seconds have passed
  - Then the row is gone from the `jobs` table and the worker's log shows the job as processed
- AC-SAMPLE-91.5: A failing job is recorded
  - Given the `queue` service is running and a test-only closure job that throws an exception, `dispatch(function () { throw new Exception('queue-check'); });`, has been dispatched the same way
  - When 30 seconds have passed
  - Then the row is gone from the `jobs` table and one row with the exception text `queue-check` is in the `failed_jobs` table
- AC-SAMPLE-91.6: A stopped worker leaves the app working
  - Given the stack is running with the `queue` service stopped
  - When a person opens Log in and then Tasks, as in J-1
  - Then both screens load as they do today

## Boundaries

Logging in, listing tasks and adding a task (J-1, J-2) must behave as they do today. The tests keep the `sync` queue connection, so no test waits on the worker. No job class and no CSV import is added here; the check jobs are closures typed in `tinker` and are not committed, and no port is published for the worker.

## References

- [SAMPLE-90](SAMPLE-90.md): the finding that names the missing worker service
- `docker-compose.yml`: the services as they are today

## Notes

From: [SAMPLE-90](SAMPLE-90.md)

The finding's second next step, a progress or status view for the import, is not in this ticket: there is no import yet, so the view has no data to show. Open: whether the owner chooses a queued import at all, since the finding makes the worker conditional on that choice. Answer it with `/mirai ticket fix SAMPLE-91 "<your answer>"`, or drop this ticket before approving if the import stays synchronous.

This story stands or falls with that choice: if the import stays synchronous, the worker is not needed.
