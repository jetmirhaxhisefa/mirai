// The frozen inputs (58j's trials): the app and the approved PRD as they were when the trial's architect
// started. `extra`: the design research he also had. `trial`: the HLD he wrote then (the dry run's stand-in).
// The trial homes are only read (git archive).
export const OLD = 'e90f676a';
export const CLAUDE = '.mirai-probe-results/claude-code/2.1.339'; // the trials' Claude Code, kept
export const CASES = Object.freeze({
  'account-page': {
    repo: '.mirai-probes-old-u58t-zDhT6F/repo', base: 'ceefff1', trial: 'a054e50', extra: [],
    prd: '00f802d04b91dc1912b6750eda0fb617581aad2b3a61f813681fb555e9e599ed',
  },
  'reopen-notes-open-only': {
    repo: '.mirai-probes-u58t-20DGjv/repo', base: 'f5d83e9', trial: '7720438', extra: ['design-decisions.md', 'research.md', 'research-questions.md'],
    prd: 'fbe7557582ef62912fb80cd0c82211c18b2a95ebda447965582a1986d4f34614',
    business: { before: '509e8f7', after: '202fca0af081664c65be8b7cdcaa1ba712f57d2d8492915a8882d18012b42b08' },
  },
});
// The order alternates, so a change in the service during the test hits both sides.
export const RUNS = Object.freeze([
  ['account-page', 'new'], ['account-page', 'old'], ['reopen-notes-open-only', 'new'], ['reopen-notes-open-only', 'old'],
  ['account-page', 'new'], ['reopen-notes-open-only', 'new'], ['set3', 'new'],
].map(([name, arm], i, all) => ({ name, arm, n: all.slice(0, i + 1).filter(([c, a]) => c === name && a === arm).length })).map((r) => ({ ...r, id: `${r.name}-${r.arm}-${r.n}` })));
