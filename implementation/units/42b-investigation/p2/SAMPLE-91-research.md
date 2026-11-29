---
id: sample-91-research
type: research
template: research@v1
owner: arlo
created: "2026-11-28"
initiative: SAMPLE-91
questions: research-questions.md
---
# Research: SAMPLE-91

Scope notes for the owner:
- The inputs do not name the framework, and I see no project. I assumed Laravel, because the template example uses it. Please confirm. If the app is not Laravel, this answer does not apply.
- I read only part of the Laravel 13.x Queues page. My fetches covered the pruning part of "Job Batching" in detail. I did not get word-for-word text on the `job_batches` migration, failure handling (`allowFailures`) or DynamoDB storage. I have not claimed any of those as fact. The page's table of contents lists "Batch Failures", "Pruning Batches" and "Storing Batches in DynamoDB".
- I did not check the 12.x docs, so I don't know whether they match.
- AC-SAMPLE-91.2 (the app's readiness) cannot be answered here, because I can't see the app's files. Someone with the code must check for a `job_batches` table, the queue driver config and a running worker.

## Answers

### Q-1: Is the framework's job batching fit for a 10,000-row import in this app? Splitting the CSV import into batched jobs waits on this answer.

- **Option A:** Use Laravel's job batching. It keeps batch records in a `job_batches` table, and those records pile up unless you schedule pruning. [S-1]
- **Option B:** Run the import as queued jobs without batching, for example one job that reads the CSV in chunks. It needs no batch table, but it gives no per-batch tracking. I have no quote for this option's limits. [S-1]
- **Pick:** A, provisionally. Batching fits a 10,000-row import by splitting it into chunked jobs with batch-level tracking. The documented cost is the `job_batches` table and a scheduled prune. The pick holds only if the app is Laravel and already has a database table and a queue worker, which I could not check. [S-1]
- **Runner-up:** B, when the app has no `job_batches` table, or when the team doesn't want to schedule batch pruning for a one-off import. [S-1]
- **Against the pick:** Batching adds database bookkeeping. The docs warn that batch records accumulate, and that batches which never completed (a job failed and was never retried successfully) or were cancelled leave records behind. These need `--unfinished` and `--cancelled` pruning options. For a single 10,000-row import this may be more machinery than it is worth. [S-1]

## Sources

- **S-1:** [Queues (Laravel 13.x)](https://laravel.com/docs/13.x/queues) — accessed 2026-11-28 — "By default, all finished batches that are more than 24 hours old will be pruned."

## Sources consulted

- https://laracasts.com/discuss/channels/laravel/queue-job-batching-and-database-overhead-of-job-batches: a user's report of database lock contention on `job_batches` under high volume. It is one user's experience and I did not fetch it, so I don't cite it.

## Suspicious pages

None.
