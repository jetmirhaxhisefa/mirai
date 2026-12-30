# For the judge

Each folder here (A, B, …) holds one design of a feature (`hld.md`), the decisions it made
(`decisions/`) and the approved requirements (`prd.md`). Read nothing outside this folder. Judge each
design by itself: some are for the same feature, and nobody will tell you how they were made.

For each design, answer its feature's three questions: **settled** or **not settled**, with the sentence
(quoted, with its line) that decides it. Settled: the design or its decisions say what happens, and the
person loses no typed text and no failure without being told. In doubt: not settled.

**The account page:**

- K38: the log-in turns out to be lost when a person sends a typed task title or typed passwords. What happens to the text?
- K42: a person types in the name field while their last save is still running. What does the answer do to that text?
- K28: a person leaves the page while the name's save is running, and it fails. Where do they see it?

**Reopening, notes and the open-only view:**

- K127: a delete fails, and the log-out waiting behind it fails too. Does the person learn of both?
- K144: a person logs out while a tick or an added task still waits for its answer, and it fails. Do they learn of it?
- K141: a save is refused because of the title only, and the note was changed elsewhere meanwhile. The person saves again without touching the note. Does that overwrite the newer note?

**Every design:** list any other place where a person silently loses typed text or stored data, or isn't told of a
failure. For each: who does what, what happens, and the sentence that is missing or says so.
