// The frozen inputs (58j's trials): the app and the approved PRD as they were when the trial's architect
// started; none holds that feature's own HLD, LLD, ADRs, tickets, design-notes or tech-note (one.mjs checks).
// `extra`: the design research he also had. `trial`, `tickets`: what he and Tess wrote then (the dry run's
// stand-ins). task-fixes is the unseen case: the table's text was written without it.
// The trial homes are only read (git archive).
export const OLD = 'e90f676a';
export const CLAUDE = '.mirai-probe-results/claude-code/2.1.339'; // the trials' Claude Code, kept
export const CASES = Object.freeze({
  'account-page': {
    repo: '.mirai-probes-old-u58t-zDhT6F/repo', base: 'ceefff1', trial: 'a054e50', extra: [],
    prd: '00f802d04b91dc1912b6750eda0fb617581aad2b3a61f813681fb555e9e599ed',
  },
  'reopen-notes-open-only': {
    repo: '.mirai-probes-u58t-20DGjv/repo', base: 'f5d83e9', trial: '7720438', tickets: 'a2d04fb', extra: ['design-decisions.md', 'research.md', 'research-questions.md'],
    prd: 'fbe7557582ef62912fb80cd0c82211c18b2a95ebda447965582a1986d4f34614',
    business: { before: '509e8f7', after: '202fca0af081664c65be8b7cdcaa1ba712f57d2d8492915a8882d18012b42b08' },
  },
  'task-fixes-and-due-days': {
    repo: '.mirai-probes-u58t-20DGjv/repo', base: 'c58c835', trial: 'f5ba2be', extra: ['design-decisions.md', 'research.md', 'research-questions.md'],
    prd: 'd613f08bf794d411580b1b56d76d051d12ae2a2e20780ab81bf229ab526f167a',
    business: { before: 'dc20344', after: 'ab5f2d727a337651e2303471eb423866ca8ee472127dfcdd57e2ec388d5e0c13' },
  },
});
// `short`: the HLD with its lint fixes and one check by Vera, whose findings stay unfixed. `full`: MIRAI's whole
// loop for the HLD (her findings go back to the architect, the reader test). `tickets`: that, then the LLD,
// the design's approval with the home's own key, and the tickets. The long ones start first.
export const RUNS = Object.freeze([
  ['reopen-notes-open-only', 'new', 'tickets'], ['account-page', 'new', 'full'],
  ['task-fixes-and-due-days', 'new', 'short'], ['task-fixes-and-due-days', 'old', 'short'],
  ['account-page', 'old', 'short'], ['account-page', 'new', 'short'],
  ['reopen-notes-open-only', 'new', 'short'], ['reopen-notes-open-only', 'old', 'short'],
].map(([name, arm, mode]) => ({ name, arm, mode, id: `${name}-${arm}-${mode}` })));
