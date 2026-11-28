import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { runInvestigation, ticketQuestions, ticketWithFinding } from '../../src/investigate/run.js';
import { approvedTicket } from '../proofs/fixture.js';

// Unit 42b, T2: the two launches, with a stand-in launcher (no model runs); the finding written into
// the ticket, Question and criteria untouched; committed; the states.

const INV = readFileSync(join(REGISTRY_DIR, 'examples', 'investigation.md'), 'utf8').replace(/PMT-14/g, 'PMT-40');
const CODE = 'app/Team.php';
const RUN = 't-20261128-101500-a1b2c3';
const URL1 = 'https://mail.example.com/pricing';
const PAGE = 'The Starter plan sends up to 3,000 emails a day. The Growth plan, at 20 dollars a month, sends 50,000.';

export async function investigationFixture({ web = true } = {}) {
  const text = web ? INV : INV.replace('web: true\n', '');
  const f = await approvedTicket({ extra: { 'docs/mirai/tickets/PMT-40.md': text } });
  const { tty } = await import('../proofs/fixture.js');
  const a = await tty(['approve', 'PMT-40', '--file', 'docs/mirai/tickets/PMT-40.md'], f.io, ['a', 'PMT-40']);
  assert.equal(a.code, 0, a.err);
  f.git('switch', '-qc', 'investigate-pmt-40');
  return { ...f, store: openStore(f.io) };
}

const RESEARCH = (today) => `---
id: pmt-40-research
type: research
template: research@v1
owner: arlo
created: "${today}"
initiative: PMT-40
questions: research-questions.md
---
# Research: PMT-40

## Answers

### Q-1: the daily limit

- **Option A:** stay on Starter, 3,000 emails a day [S-1]
- **Option B:** move to Growth, 50,000 emails a day [S-1]
- **Pick:** A, because the reminders stay under the limit [S-1]
- **Runner-up:** B, when the reminders pass 3,000 a day [S-1]
- **Against the pick:** a busy day could pass the limit [S-1]

## Sources

- **S-1:** [Pricing](${URL1}) — accessed ${today} — "The Starter plan sends up to 3,000 emails a day."

## Sources consulted

None.

## Suspicious pages

None.
`;
const FINDING = (o = {}) => `## Looked at

- \`${CODE}\`: the code the question is about
- run_tests \`unit\`: today's behaviour

## Finding

The code has two comment lines [C-1], and its unit tests pass [T-1].${o.web === false ? '' : '\nThe Starter plan sends 3,000 emails a day [S-1].'}

## Next steps

- Nothing: the question is answered.

## Sources

- **C-1:** \`${CODE}\` lines 2–3 — "${o.quote ?? '// one'}"
- **T-1:** run_tests run \`${RUN}\`, level \`unit\` — pass
${o.web === false ? '' : `- **S-1:** web, from research.md: [Pricing](${URL1}) — "The Starter plan sends up to 3,000 emails a day."\n`}`;

// A stand-in launcher: each call's agent, inputs and prompt are kept; `results` gives each call's
// collected record in turn. A code launch writes its test run into the store, as run_tests would.
function stand(store, results) {
  const calls = [];
  const launch = async (o) => {
    const n = calls.length;
    calls.push({ agent: o.agent, role: o.role, step: o.step, inputs: o.inputs, prompt: o.prompt, webSeed: o.webSeed ?? null });
    const launchId = `2026112810150${n}-0000000${n}`;
    if (o.agent === 'mirai-investigation') {
      const dir = join(store.dir, 'tests', RUN);
      mkdirSync(dir, { recursive: true });
      try {
        writeFileSync(join(dir, 'result.json'), JSON.stringify({ id: RUN, name: 'unit', outcome: 'pass', launch_id: launchId }), { flag: 'wx' });
      } catch {
        // the first code launch's run, kept
      }
    }
    return { outcome: 'ok', launchId, line: { tier: 'standard', model: 'claude-sonnet-5-5' }, collected: results[n] };
  };
  return { calls, launch };
}

const today = () => new Date().toISOString().slice(0, 10);
const web = (text) => ({ text, listed: [URL1], evidence: [{ url: URL1, code: 200, result: PAGE }], searches: 2 });

test('42b T2: web: true → the web launch (the ticket only), then the code launch with research.md; the finding in the ticket, Question and criteria untouched; committed; in-review', async () => {
  const f = await investigationFixture();
  const { calls, launch } = stand(f.store, [web(RESEARCH(today())), { text: FINDING() }]);
  const r = await runInvestigation({ cwd: f.root, env: f.env, key: 'PMT-40', nextToken: mintLaunchToken, launch });
  assert.equal(r.state, 'done', r.why);
  assert.deepEqual(calls.map((c) => [c.agent, c.step]), [['mirai-design-research', 'design-research'], ['mirai-investigation', 'investigation']]);
  // The web launch saw only the ticket (and the question list MIRAI made from it): no code, no PRD.
  assert.deepEqual(Object.keys(calls[0].inputs).sort(), ['checklist-research.md', 'index.json', 'research-questions.md', 'template-research.md', 'ticket.md']);
  assert.match(calls[0].inputs['research-questions.md'], /### Q-1: How many emails a day/);
  assert.ok(calls[1].inputs['research.md'].includes(URL1));
  const after = readFileSync(join(f.root, 'docs/mirai/tickets/PMT-40.md'), 'utf8');
  const part = (t, h) => t.split(`## ${h}\n`)[1].split('\n## ')[0];
  for (const h of ['Question', 'Acceptance criteria']) assert.equal(part(after, h), part(INV, h), h);
  assert.match(part(after, 'Finding'), /two comment lines \[C-1\]/);
  assert.match(part(after, 'Sources'), /\*\*Start:\*\* The mail settings/);
  assert.match(part(after, 'Sources'), /\*\*T-1:\*\* run_tests run/);
  assert.ok(readFileSync(join(f.root, 'docs/mirai/tickets/PMT-40-research.md'), 'utf8').includes('# Research: PMT-40'));
  assert.equal(f.git('status', '--porcelain').trim(), '');
  assert.match(f.git('log', '-1', '--format=%s'), /finding/);
  assert.equal(readTicketStatus(f.store, 'PMT-40').status.state, 'in-review');
  const lines = readJournal(f.store).events.filter((e) => e.type === 'investigation');
  assert.deepEqual(lines.map((e) => e.state), ['running', 'done']);
  assert.equal(lines[1].web, true);
  assert.equal(lines[1].launches, 2);
});

test('42b T2: no web → the code launch only; a finding that fails its lint gets one fix round, then the run fails and the ticket is back to ready-for-dev with the reason', async () => {
  const f = await investigationFixture({ web: false });
  const ok = stand(f.store, [{ text: FINDING({ web: false, quote: 'not in the file' }) }, { text: FINDING({ web: false }) }]);
  const r = await runInvestigation({ cwd: f.root, env: f.env, key: 'PMT-40', nextToken: mintLaunchToken, launch: ok.launch });
  assert.equal(r.state, 'done', r.why);
  assert.deepEqual(ok.calls.map((c) => c.agent), ['mirai-investigation', 'mirai-investigation']);
  assert.ok(ok.calls[1].inputs['lint.json'].includes('quote isn'));
  assert.equal(ok.calls[0].inputs['research.md'], undefined);

  const g = await investigationFixture({ web: false });
  const bad = stand(g.store, [{ text: FINDING({ web: false, quote: 'nope nope' }) }, { text: FINDING({ web: false, quote: 'still nope' }) }]);
  const s = await runInvestigation({ cwd: g.root, env: g.env, key: 'PMT-40', nextToken: mintLaunchToken, launch: bad.launch });
  assert.equal(s.state, 'failed');
  assert.match(s.why, /still has 1 lint problem/);
  assert.equal(readTicketStatus(g.store, 'PMT-40').status.state, 'ready-for-dev');
  assert.equal(g.git('status', '--porcelain').trim(), '', 'nothing written');
  const last = readJournal(g.store).events.filter((e) => e.type === 'investigation').at(-1);
  assert.equal(last.state, 'failed');
});

test('42b T2: the ticket\'s question list for the web launch, and the ticket with the finding (comments and Notes kept)', () => {
  const q = ticketQuestions({ ticket: { text: INV, fm: { id: 'PMT-40' } } }, '2026-11-28');
  assert.match(q, /^initiative: PMT-40$/m);
  assert.match(q, /Why it matters: the finding must state AC-PMT-40\.1: The daily limit is named with its source; AC-PMT-40\.2/);
  const t = ticketWithFinding(INV, FINDING());
  assert.ok(!t.includes('Not applicable — written by the investigation run.'));
  assert.match(t, /## Notes\n\nNot applicable — nothing beyond the question and its sources\.\n$/);
});
