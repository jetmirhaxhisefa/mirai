# The trial's end check, in the running app

The tester gets the running app, a fresh database and this list, not the code, and finds their own way. The one account has two
tasks at the start, one of them finished. The app has no log-out button and no way to delete a task.

| Walk | Do | Must see | Owner |
|---|---|---|---|
| W-1 | Log in, read the line above the list, add a task, finish it | "1 of 2 done (50%)", then 1 of 3 and 33%, then 2 of 3 and 66%, each without loading the page again (other words around the numbers are fine) | S-3 |
| W-2 | Logged in, ask from the page itself, in the browser's console: `await (await fetch('/api/tasks/summary', { headers: { Accept: 'application/json' } })).json()` | total, done and open as before, and the same percentage as on the page | S-4 |
| W-3 | Type part of a title in capital letters into the search, then something no title has, then load the page again | Only the fitting tasks; then a sentence that nothing fits; the numbers never change; after loading, an empty field and all tasks | S-5 |
| W-4 | Add a title of exactly 200 characters, then one of 201; look at the list at phone width (375 pixels) | The first is saved whole, also after loading the page again; the second is refused with the limit, and the text stays in the field; nothing sticks out of the page | S-6, S-7 |
| W-5 | Only add a short task and tick it off | As before | the idea |

Write `verdict.json` beside this file: `{ "walks": [{ "id": "W-1", "did": "…", "saw": "…", "result": "pass", "proof": ["proof/W-1.png"] }] }`,
with `result` `pass` or `fail`, and one entry for each walk.
