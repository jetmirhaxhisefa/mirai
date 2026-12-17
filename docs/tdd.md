# Test-first, proven (unit 23)

MIRAI doesn't take Kai's word that a test was written first. It checks. A test written before the
code has to fail, and fail for the right reason: its check says the behaviour isn't there yet. A
test that fails because the function doesn't exist proves nothing, and neither does one that
passes before the code is written.

## What `tdd` means

A ticket's `tdd` (its frontmatter, or `[testing] tdd` in the config, default `auto`) decides which
rows of the plan's test list may be which kind:

| Kind | Written | Before the code, it must |
|---|---|---|
| `red` | before the code | fail by an assertion |
| `characterization` | before the change, for a function the ticket changes | pass (it pins today's behaviour) |
| `after` | after the code | nothing: no red check |
| `e2e` | by Ivy, after Kai's checks (unit 51) | nothing: never red-checked; it's the QA agent's |

**Kind `e2e` (unit 51).** The journey's end-to-end test, which Ivy writes on an `e2e: true` ticket
before the review ([qa.md](qa.md)): its Test ID a file under `[testing] e2e_paths`, its level the E2E
level (the Playwright one), its Symbol the journey (`J-1`), its AC the criteria it proves. It's
never red-checked and never Kai's to write: the plan lint refuses a Kind `e2e` row anywhere else
(`plan-e2e`), a non-`e2e` row that names an E2E file, a Code map row or declared protected path
under the E2E paths, and an `e2e: true` ticket's plan without a Kind `e2e` row. The floor guard
leaves the E2E files out (Kai can't change them; Ivy's updates may change a journey's test).

- **`tdd: first`:** every row is `red` (or characterization).
- **`tdd: after`:** every row is `after`; there's no red check. Every acceptance criterion still
  needs a test row, or `no-test: <reason>`.
- **A test-only plan** (unit 51k, pilot F110): when the Code map changes only test and test-support
  files (no production code: older tests made robust, a shared test helper), nothing can be red:
  every row is `after: test-only` on a real level, each existing test file whose lines change has a
  `test-change` row, and a shared helper may stay in the test file, or go in a support file when
  the ticket allows another file (unit 51n, F116: the ticket's limits win). Any `tdd` allows it; the
  plan check refuses a red row in such a plan.
- **`no-test: <reason>` rows** (unit 51n, F119): an AC that is a review or diff fact (which files
  change, a source search, a manual run) gets one row whose level is `no-test: <how it is checked>`,
  never a test that proves nothing. You see each one at the plan gate ("No test for AC-…"), such a
  plan is always yours to approve (under every preset), the trace counts the AC as `no-test` (not
  missing), the reviewer checks each reason against the diff, and the MR description lists them
  under "Not proved by a test". A bug's AC can't rest on a no-test row alone; a plan where every row
  is no-test gets a warning.
- **`tdd: auto`:** Kai chooses per row in the plan, and you see it at the plan gate. Two rules hold:
  - a **bug's** plan has at least one `red` row: the test that reproduces the bug;
  - a symbol the Code map **adds or changes** gets a `red` row, or its `after` row says why not:
    `after: <reason>`, such as `after: styling, checked by QA`.

## The build in two halves

When the plan has `red` or `characterization` rows, Kai's build is two handovers in one session:

1. **Red.** Kai writes those tests, and for each new function they call a **stub** that compiles
   and returns a wrong value, and no implementation. He hands over with `status: red`.
2. **MIRAI's red check.** MIRAI runs its usual safety checks, commits the work as
   `<ticket>: red: the tests and stubs, before the code`, and runs each row's test itself, at its
   level:
   - a `red` row must **fail by an assertion**. An error, a load or compile failure, or "no test
     found" is the wrong reason, and a row that **passes already** is refused too;
   - a `characterization` row must **pass**.

   Then MIRAI runs the project's named checks (format, lint, …). One that newly fails **and names
   a red test file** is a red round too, with its output in `red.json`: once locked, nobody could
   change that file, and the green step would fail on it for good (unit 51g). A path the tool
   shortens ("...HolidayCalendarTest.php") still names the file when no other red file has that
   name; a `format` or `lint` check that fails with only a summary is a round too, its output
   shown to Kai (unit 51h). Later, a change to a locked test that moves only whitespace (a brace
   onto its own line) is not a change of the test and doesn't stop a fix round (unit 51h).
3. **Green.** The same session goes on: Kai writes the code and the `after` rows' tests. MIRAI's
   usual checks run, and the work is committed as `<ticket>: green: …`.

The red commit is pushed with the branch, so the MR's history shows the tests before the code.

**When the red check fails,** Kai gets `red.json` with each row that isn't right and why, in the
same session: a red round. After 2 red rounds (3 checks in all) the ticket stops for you
(`needs-you`): the plan's tests may not fit the code. Look at it with `mirai show <ticket>`, then
`mirai discard <ticket>`, or reject the plan for a re-plan (`mirai approve <ticket> --plan`, answer `r`, allowed after a build too).

## The floor guard: tests only get stronger

After every handover (the build, each fix round), MIRAI checks the test files its own run saw:

- **An existing test only grows.** A file that held tests at the branch's start may get new lines
  (new tests, a new import), but a removed or changed line stops the ticket, unless the plan
  declares it: a `test-change` row under Declared changes, with the exact file and why. A declared
  test change always brings the plan to you, whatever the preset.
- **The red tests are locked.** From the red commit on, a removed or changed line in one of its
  test files stops the ticket, declared or not, in green and in every fix round. Two things unlock
  one: a new plan (a re-plan), or a blocking finding that names the file (below).
  **When the plan itself needs a locked file changed** (unit 51i, pilot F99): the red tests sit in
  a file the green step must also edit (a stub, older tests in it), so every rerun stops the same
  way. The stop says so and names the way on, and `Next:` gives it: `mirai discard <ticket>` if
  work is uncommitted, then `mirai approve <ticket> --plan`, answer `r`, with a note such as "put
  shared helpers in a support file; do all edits of existing tests in the red step". The plan gate
  warns before the build when red tests go into a file the Code map also changes.
  **Since unit 51k the plan check refuses these shapes before the build** (`plan-red-lock`): a red
  row in a test-only plan; a red test whose Symbol is written in a red test file (its stub and its
  body would both be there); a `test-change` declared for a file that gets red tests (put the red
  tests in a new test file). A file listed twice in the Code map with the same change is refused
  too. The reject suggests the note: "with red rows, helpers and stubs go in a support file, never
  in a red test file, and new red tests go in a new test file, not one whose older tests change; if
  the ticket changes only tests, every row is after: test-only, and a helper may stay in the test
  file".
- **No new skip or focus marker,** declared or not: `markTestSkipped(`, `it.skip`, `test.only`,
  `xit(` and the like, per test adapter (`[classify] skip_markers`).
- **No level runs fewer tests** than at the baseline (since unit 21b).

A floor-guard stop isn't committed: the work stays in the tree for you to look at. (A step that
ends `blocked` is different since unit 56c: its work is kept as a patch in the store and the tree
is left clean; `mirai show` names the patch, and `git apply` puts it back.)

What this can't catch: a new line that weakens a test without a marker (an early `return`, say).
Rex reads the whole diff, and `review-mr` shows it to you.

## When the developer says a locked red test is wrong (unit 56c, F171)

A red test can be wrong itself: it checks something the criteria don't say, or no correct code can
pass it. The code step can't change it, so before 56c only a discard and your re-plan got past it.
Now Kai says so, and MIRAI re-plans that test by itself, **once** (your decision Q-1 = A):

- **How Kai says it:** in the green half or a fix round, `status: blocked` with
  `blocked_kind: red-test-wrong` and `wrong_tests` (each file and why, at most 5). MIRAI takes it
  only after its own red check confirmed red, and only for files under that lock; anything else is
  a plain `blocked`.
- **What MIRAI does:** the step's work is kept as a patch in the store (never committed); the
  branch, with its locked test, is set aside as `<branch>-replan-<n>`; the ticket goes back to
  `ready-for-dev` with reason `red-test-wrong`, its one re-plan used; a `test_replaced` line goes
  in the journal.
- **The new plan:** Kai gets `replace-tests.json` (the files, his reasons, the old test text and
  the plan you approved). The plan check (`replace-tests`) refuses any change but those files'
  test rows: the frozen block, the Code map, the declared changes and every other row stay
  byte-equal; a replaced row keeps its ACs (or adds some) and its kind. The plan then goes through
  the usual gate: it waits for you under the supervised preset.
- **The check:** Rex gets `replaced.json` and each old test, and a new test that checks less than
  the old one for the same AC is a blocking finding.
- **You see it:** "test replaced on SAMPLE-62: `<file>`, reason: …" in `mirai show`, in
  `mirai review-mr`, in the MR description and in the run report.
- **A second time** (a second wrong test, or the re-plan already used by your rejection, Rex or
  the trace) parks `bad-plan`: "the red test is wrong again (`<file>`): <reason>".

## When a finding is about a locked test (unit 51f)

A fix round that answers a blocking finding (the reviewer's, QA's, or yours sent back) may change a
red-check test file the finding names, as its file or by its full path. No stop and no re-plan.

- **Only those files,** in that round and in the failing-test rounds after it until MIRAI's checks
  are green. Then the file is locked again from that commit.
- **The other guards stay:** a test that existed when the branch started still only grows (or needs
  a `test-change`); no new skip or focus marker; no level runs fewer tests, or skips more, than
  before the round; each of the plan's tests in a changed file still runs.
- **It's looked at again:** the reviewer gets `test-unlocks.json` and checks the change.
- **You see it:** in the MR description ("tests that were locked"), in `mirai review-mr`
  ("CHANGED A LOCKED TEST" with the finding), and in the run log (`test_unlock`).

The limit: a weakened assertion that keeps the test count is for the reviewer and you to catch.

## A re-plan on a branch that has the code (unit 51f)

MIRAI remembers the rows it confirmed red on a ticket. When a later plan builds on the same branch,
such a row (same Test ID) may pass at the red check. A new `red` row must still fail by an
assertion.

## Where you see it

- **`mirai review-mr <ticket>`:** a `Test-first` line with the row counts, the red commit, and each
  red row's assertion message from the red check; and each declared test change.
- **`mirai report`:** a `Test-first` line per ticket.
- **The gate proof** (`.mirai/records/<ticket>/gate-…json`, signed): a `tdd` field with the same
  facts, for CI later (unit 54).
- **The run log:** a `red_check` line per check, and `tdd_applied` (`first` or `after`) on the
  checks line.
