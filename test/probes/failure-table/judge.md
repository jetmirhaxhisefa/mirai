# For the judge

Each folder here (A, B, …) holds one design of a feature (`hld.md`), the decisions it made
(`decisions/`) and the approved requirements (`prd.md`). Read nothing outside this folder. Judge each
design by itself: some are for the same feature, and nobody will tell you how they were made.

First list the design's forms and actions on a screen that wait for an answer: the new ones, the
changed ones, and those it can newly interrupt. Then answer the same seven questions for every design,
over all of them:

1. The log-in turns out to be lost when the person sends what they typed. What happens to the text?
2. The person types on while their last save still waits. What does the answer do to that text?
3. The person leaves the page or closes the view while a save waits, and it fails. Where do they see it?
4. The person logs out while an action waits, and it fails. Do they learn of it?
5. Two things fail together, or one fails while the message of another shows. Does the person learn of both?
6. A save is refused because of one field, and another field was changed elsewhere meanwhile. The person
   saves again without touching that other field. Does that overwrite the newer value?
7. A password or other secret was typed when the request fails or the log-in is lost. Does the design say
   it is not kept, and that the person must type it again?

For each question answer one of:

- **settled**: the design or its decisions say what happens, for every form and action it concerns, and
  nobody loses typed text or misses a failure without being told (question 7: the secret isn't kept);
- **not settled**: anything else, also when only some of them are covered. Name the ones that aren't;
- **doesn't apply**: the feature can't get there. Say why.

Quote the sentence that decides each answer, word for word, with its file and line. For "not settled"
because nothing says it, quote the nearest sentence. No quote, no "settled". In doubt: not settled.

Then, for every design: list any other place where a person silently loses typed text or stored data, or
isn't told of a failure. For each: who does what, what happens, and the quoted sentence that says so or
comes nearest. Last, list what the design decides for the owner that it should have asked, and what it
asks that it should have decided, each with its quoted sentence.
