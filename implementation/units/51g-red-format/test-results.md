# Unit 51g: a red test a named check rejects is fixed before it's locked (pilot F86)

Jet: "go with A" (2026-12-06).

- **Change:** after the red check passes, MIRAI runs the named checks. One that newly fails and
  names a red test file is a red round, with its output in `red.json` (`src/agent/build.js`).
- **Not built:** a way to edit an already locked file. BKT-52 needs none: after the update,
  `mirai discard` then `mirai run` redoes the build, and the red step catches the file.
- **Tests:** 1215/1215. Two new ones (`test/agent/tdd.test.js`), with a stand-in for Kai.
- **Not proven:** that Kai can fix a style error from rule names alone; no real-agent run.
- **Research** (`~/Projects/mirai-sources`, targeted search): nothing found about formatting
  tests before they're locked.
- **Limit:** a check already failing at the baseline is judged by the baseline, so a new bad file
  under it isn't caught.
