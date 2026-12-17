## Request 1: Let people rename and delete their tasks

**Why it matters**
Today a task is stuck once it's added. A typo in a title can't be fixed. A task that's no longer relevant stays in the list forever, and finished or abandoned tasks pile up. People end up with a cluttered list they don't trust. The system already supports renaming and deleting a person's own tasks, but nobody can do it from the screen.

**What should happen**
This is two pieces of work. The team can ship them one after the other.

- **Piece A, rename:**
  - Next to each task, the person can choose to edit its title, change the text and save. They can also cancel and keep the old title.
  - The same rules apply as when adding: a title can't be empty (a title of only spaces counts as empty) and can't be longer than 120 characters. The person sees a clear message when a rule is broken.
  - Example: "Buy milk" becomes "Buy oat milk" and the list shows the new title straight away. It is still there after a page reload.
  - Example: clearing the title and saving shows "A title is required." and the old title stays.
  - Renaming doesn't change whether the task is done.
- **Piece B, delete:**
  - Next to each task, the person can choose to delete it. They must confirm first, because there is no undo.
  - After confirming, the task disappears from the list. It is still gone after a reload.
  - Example: with "Buy milk" and "Call the bank" in the list, deleting "Buy milk" leaves only "Call the bank".
  - Deleting the last task shows the "No tasks yet." message.
  - If deleting fails, for example because the task was already removed in another browser tab, the person sees a short, friendly message and the list stays accurate.
  - Both completed and open tasks can be deleted.

**Out of scope**
- Undo or a trash bin for deleted tasks.
- Deleting several tasks at once.
- Un-completing a finished task.
- Changing who owns a task, or sharing tasks.
- Any other fields on a task, such as due dates or notes.

---

## Request 2: Add a "Log out" button

**Why it matters**
Once someone is logged in there is no way to leave. They can't log out when they share a computer, and they can't switch to another account. People on shared or public computers are left with their task list open to the next person. Logging out is already supported behind the scenes, but there is nothing in the page to click.

**What should happen**
- When logged in, a clearly labelled "Log out" button is visible at the top of the tasks page, near the "Tasks for <name>" heading.
- Clicking it ends the session and shows the login form straight away.
- Example: Dana logs in and sees "Tasks for Dana". She clicks "Log out" and sees the login form. If she reloads the page, she still sees the login form and not her tasks.
- After logging out, someone can log in again, including as a different person. They then see only that person's tasks, with nothing left over from the previous person.
- If logging out fails, for example because the connection dropped, the person sees a short message and stays on the tasks page. They can try again.

**Out of scope**
- "Remember me" or automatic logout after inactivity.
- Logging out of all devices.
- Account settings, password changes and sign-up.
- Redesigning the page header.

---

## Request 3: When the task list fails to load, the page says "No tasks yet." instead of showing an error

**Why it matters**
People trust this list to hold what they have to do. If it can't be loaded, for example because of a brief network drop or a server problem, the page tells them they have no tasks. That is wrong and alarming, because it looks like their data is gone. They may then re-enter tasks or stop trusting the app. The same wrong message also flashes briefly on every login and page load while the tasks are still being fetched.

**Steps to see it**
1. Log in with an account that has several tasks.
2. Make the task list request fail. For example, go offline just after logging in, or have the server return an error for the task list.
3. Reload the page, or log in again, so the page tries to load the tasks.
4. The page shows "Tasks for <name>" and the "New task" form, and below them it says "No tasks yet." There is no error and no way to retry.
5. Add a new task while in this state. Only that one task appears, which makes it look as if the rest were lost.

A milder version needs no failure at all. On a slow connection, "No tasks yet." shows for a moment on every load, even for people with many tasks.

**What should happen instead**
- While tasks are loading, the page shows a loading indication such as "Loading tasks…". It never shows "No tasks yet."
- If loading fails, the page shows a clear message, for example "Your tasks could not be loaded. Try again." It has a "Try again" action. "No tasks yet." is not shown.
- After a successful retry, the person's tasks appear and the error message goes away.
- "No tasks yet." appears only when the person really has no tasks.
- Adding a task while the list has failed to load is not offered. Alternatively, it is made clear that the list is incomplete.

**Out of scope**
- Automatic background retries or offline support.
- Handling an expired login (being sent back to the login form). That should be a separate request.
- Changes to how tasks are added or completed.
