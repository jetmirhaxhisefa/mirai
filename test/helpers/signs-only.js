import assert from 'node:assert/strict';

import { readJournal } from '../../src/store/journal.js';

// An approval in the terminal only signs (Jet, 2026-12-25): after its signed line it asks nothing,
// starts no agent, and names one next step, the session's command first. `r`: { out }; `command`: the
// next command, without its `mirai`. Give the run spare `y` answers: they must have nothing to answer.
const RUNS = ['design_run', 'tess_run', 'design_research'];
export const runsOf = (store) => readJournal(store).events.filter((e) => RUNS.includes(e.type)).length;
export function signsOnly(r, { store, command, runs = 0 }) {
  const after = r.out.slice(r.out.search(/^(?:approved|accepted): /m));
  assert.doesNotMatch(after, /\[[^\]\n]*y\/n[^\]\n]*\]/i, 'no question after the signature');
  assert.doesNotMatch(r.out, /\bstart (?:Arlo|Tess)\b|run now\?|Skip them/i);
  assert.equal(runsOf(store), runs, 'no agent run started');
  assert.equal((r.out.match(/^Next: /gm) ?? []).length, 1, 'one next step');
  assert.ok(r.out.endsWith(`\nNext: in your Claude session: /mirai ${command}\n(or in a terminal: mirai ${command})\n`), r.out.slice(-500));
}
