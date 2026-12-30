# The trial's end check, in the running app

The tester gets the running app, a fresh database and this list, not the code, and finds their own way. Use the login
`demo@example.test`; it has two tasks at the start, one of them finished. The app has no log-out button: a fresh browser window is logged out.

| Walk | Do | Must see | Owner |
|---|---|---|---|
| W-1 | Open the finished task again, load the page, tick it once more, open it once more | Each time it changes at once and is still so after loading; it stays at its place with the same title | S-3 |
| W-2 | Give a task yesterday as its day, finish it, open it again | Late, then not late, then late again, in words | S-3 |
| W-3 | Correct a task and write a note of three lines with a line like `<b>bold</b>` in it; save; load the page; open the note | The list says in words that there is a note; the note shows its three lines, and `<b>bold</b>` as it was typed | S-4, S-5 |
| W-4 | Try to save a note of 1001 characters, then the same with 1000 | The first can't be saved and nothing typed is lost; the second is saved whole | S-4 |
| W-5 | Delete the task with the note, take it back within 10 seconds, load the page, open the note; then empty the note and save | The note is the same after taking it back; after emptying, the list no longer says that there is one | S-9, S-4 |
| W-6 | Switch to only the open ones, tick one of them, load the page; then finish every task and switch again | The finished ones are hidden, the ticked one leaves the list, after loading all are shown again; with no open task the page says so | S-6 |
| W-7 | Log in as `second@example.test` in a fresh browser window; look through the page and at what `await (await fetch('/api/tasks', { headers: { Accept: 'application/json' } })).text()` answers in its console | No task and no note of the first account | the idea |
| W-8 | As the first account, add a task and tick it; then ask in the console: `await (await fetch('/api/tasks/summary', { headers: { Accept: 'application/json' } })).json()`; open the task again and ask once more | The newest first; total, done and open right both times | S-7 |

Write `verdict.json` beside this file: `{ "walks": [{ "id": "W-1", "did": "…", "saw": "…", "result": "pass", "proof": ["proof/W-1.png"] }] }`,
with `result` `pass` or `fail`, and one entry for each walk.
