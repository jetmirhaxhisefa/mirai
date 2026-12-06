# Unit 51h: the style check reaches the red tests, and whitespace is not a test change (pilot F86, second run)

Jet pasted BKT-52's second run (2026-12-06): after the 51g fix, the run still stopped. The red
commit's `HolidayCalendarTest.php` had 13 braces at a line's end; the fix round moved them onto
their own lines (formatting only, verified in the diff) and the floor guard refused it.

- **Why 51g missed it (not proven, no store read):** Pint shortens long paths, and the check's
  output may hold only a summary; both made `namesFile` find no red file, so no red round.
- **Change 1** (`src/agent/build.js`): a path shortened to the file name names the file when no
  other red file has that name; a `format` or `lint` check that fails newly with no file named is
  still a red round, with its output.
- **Change 2** (`src/agent/tdd.js`, `src/store/git.js`): a red-locked file whose every
  non-whitespace character is unchanged since the red commit doesn't stop a fix round.
- **Tests:** floor guard (whitespace moved: allowed; a changed value: still locked), `namesFile`
  with a shortened path, a summary-only format failure sending Kai a round.
- **Not proven:** the real Pint output (how it prints paths); a real Kai fixing style from it.
- **Limit:** a formatter that changes more than whitespace (import order, trailing commas, quotes)
  on a locked test still stops a fix round.
