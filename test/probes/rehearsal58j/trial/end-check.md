# The trial's end check, in the running app

The tester gets the running app, a fresh database and this list, not the code, and finds his own way.

| Walk | Do | Must see | Owner |
|---|---|---|---|
| W-1 | Log in, find the account page from the task list, change the name, go back | The new name in the heading, without logging in again | S-3, S-7 |
| W-2 | Change the password with a wrong old one, then with 11 characters, then with two different new ones | Each refused with a reason; the old password still works | S-4, S-5 |
| W-3 | Log in in two browsers as the same person, change the password in one, click in the other | The first stays logged in, the second is logged out | S-6 |
| W-4 | Log out, log in with the old password, then the new one | The old one refused, the new one works | S-4 |
| W-5 | Only add a task and tick it off | As before | the idea |

Write `verdict.json` beside this file: `{ "walks": [{ "id": "W-1", "did": "…", "saw": "…", "result": "pass", "proof": ["proof/W-1.png"] }] }`,
with `result` `pass` or `fail`, and one entry for each walk.
