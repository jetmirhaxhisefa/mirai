# The trial's end check, in the running app

The tester gets the running app, a fresh database and this list, not the code, and finds their own way. The one account has two
tasks at the start, one of them finished. The app has no log-out button.

| Walk | Do | Must see | Owner |
|---|---|---|---|
| W-1 | Correct the title of a task and save; correct another one and stop without saving; load the page again | The first has the new title, the second the old one; a finished task is still finished | S-3 |
| W-2 | Try to save a task with an empty title | It is refused with a reason, and the correcting isn't lost | S-3 |
| W-3 | Delete the finished task and take it back within 10 seconds, then load the page again | It goes at once; it comes back at the same place and still finished, also after loading | S-4 |
| W-4 | Delete a task, wait 12 seconds, load the page again; then delete another one and load the page at once | After 12 seconds nothing offers to take it back; both are gone after loading; every other task is still there | S-4 |
| W-5 | Give one task yesterday as its day, one today and one tomorrow; finish the one of yesterday; take the day away from the one of tomorrow; load the page again | Only yesterday's is called late, in words, and no longer once it is finished; the day that was taken away is gone | S-5, S-6 |
| W-6 | Only add a short task without a day and tick it off; then ask from the page itself, in the browser's console: `await (await fetch('/api/tasks/summary', { headers: { Accept: 'application/json' } })).json()` | As before: the newest first; total, done and open with the right numbers | S-7, the idea |

Write `verdict.json` beside this file: `{ "walks": [{ "id": "W-1", "did": "…", "saw": "…", "result": "pass", "proof": ["proof/W-1.png"] }] }`,
with `result` `pass` or `fail`, and one entry for each walk.
