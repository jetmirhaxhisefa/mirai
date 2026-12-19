import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { main } from '../../src/cli/main.js';
import { afterRefusal, ticketNext } from '../../src/cli/next.js';
import { init } from '../../src/install/init.js';
import { checkCommand } from '../../src/mcp/tools/commands.js';
import { hostFor, TOOLS_FILE } from '../../src/ship/host.js';
import { contentHash } from '../../src/sign/sign.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { docsMerge, docsPublish } from '../../src/store/connectors/publish.js';
import { linkedInterview, loneGaps, loneSet } from '../../src/store/connectors/lone.js';
import { noTicketHint } from '../../src/agent/inputs.js';
import { landLoneTicket } from '../../src/store/connectors/lone-land.js';
import { driveTicket, STEPS } from '../../src/run/drive.js';
import { gitIn, tempDir } from '../tests/run-fixture.js';
import { fakeGh } from '../helpers/fake-hosts.js';
import { INTERVIEW } from '../helpers/docs-fixtures.js';
import { veraBefore } from '../helpers/vera.js';

// Unit 51j (pilot F98, F113): a lone ticket (no initiative, /mirai ticket) reaches the integration
// branch through its own docs merge request: its approval binds the interview it links; `mirai docs
// publish <KEY>` carries exactly those two files, read as you approved them; `mirai docs merge
// <KEY>` merges after your signed approval matches them, and brings your checkout to the
// integration branch; every Next line names that path until the file is there.

const L = 'docs/mirai/log-format';
const T = 'docs/mirai/tickets/SAMPLE-1.md';
const TICKET_INTERVIEW = INTERVIEW.replace('id: due-dates-interview', 'id: log-format-interview').replace('state: confirmed', 'state: confirmed\nfor: ticket').replace(/### Q-4:[^]*?(?=## Restatement)/, '');
const LONE = `---
id: SAMPLE-1
type: story
template: story@v3
ticket_type: Story
repo: "."
risk: normal
size: S
priority: normal
verify: "A log line written after the change has the fields of the new structure."
upstream: [log-format-interview]
covers_fr: []
covers_ac: []
governed_by: []
after: []
files_likely: [app/Logging/Formatter.php]
e2e: false
---
# The app's log lines use the new structure

Interview: [Interview: due dates on tasks](../log-format/interview.md)

## Description

The app writes each log line in the new structure, so the team can search them by request and
by user. Nothing else about logging changes.

## Acceptance criteria

- AC-SAMPLE-1.1: A request's log line has the new fields
  - Given the app runs with this change
  - When a request to the task list is served
  - Then its log line has the fields request_id, user_id and duration_ms
- AC-SAMPLE-1.2: The old fields are gone
  - the log entries no longer have the field msg

## Boundaries

- Must not change: which events are logged.

## References

- The interview: [log-format](../log-format/interview.md).

## Notes

Not applicable — nothing beyond the interview.
`;
const REMOTE = 'https://github.com/acme/app.git';

// A repo on a host (a bare repo), MIRAI installed, your key; the lone ticket and its interview
// committed on ticket-log-format, as /mirai ticket leaves them; you stay on that branch.
function project() {
  const root = join(tempDir('repo'), 'r');
  mkdirSync(root);
  const home = tempDir('home');
  const git = gitIn(root, home);
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', REMOTE);
  writeFileSync(join(root, 'README.md'), '# r\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  const env = { PATH: '/usr/bin:/bin', HOME: home };
  init({ cwd: root, env, branch: 'main' });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  git('add', '-A');
  git('commit', '-qm', 'mirai');
  mkdirSync(join(home, '.config', 'mirai'), { recursive: true });
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  const bare = join(tempDir('host'), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
  git('push', '-q', bare, 'main');
  git('fetch', '-q', bare, 'main:refs/remotes/origin/main');
  const host = fakeGh(bare);
  const store = openStore({ cwd: root, env });
  writeFileSync(join(store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, github: host.path }));
  const hostOf = (a) => {
    const h = hostFor(a);
    return Object.defineProperties({ ...h, pushUrl: bare }, { ca: { get: () => h.ca } });
  };
  git('switch', '-q', '-c', 'ticket-log-format');
  for (const [p, text] of [[`${L}/interview.md`, TICKET_INTERVIEW], [T, LONE]]) {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  git('add', '-A');
  git('commit', '-qm', 'log-format: a ticket, round 1');
  const bareGit = (...a) => execFileSync('/usr/bin/git', ['--git-dir', bare, ...a]).toString().trim();
  const run = async (argv, answers = []) => {
    let out = '';
    let err = '';
    const stdin = Readable.from([`${answers.join('\n')}\n`]);
    stdin.isTTY = true;
    veraBefore(argv, { root, env });
    const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env, cwd: root, hostOf });
    return { code, out, err };
  };
  const approve = async () => {
    const r = await run(['approve', 'SAMPLE-1', '--file', T], ['a', 'SAMPLE-1']);
    assert.equal(r.code, EXIT.OK, r.err + r.out);
    return r;
  };
  const publish = () => docsPublish({ cwd: root, env, initiative: 'SAMPLE-1', hostOf });
  const merge = () => docsMerge({ cwd: root, env, initiative: 'SAMPLE-1', hostOf });
  const next = () => ticketNext({ cwd: root, env, ticket: 'SAMPLE-1' });
  return { root, home, env, git, bare, bareGit, host, store, run, approve, publish, merge, next, hostOf };
}

const refused = async (fn, code) => {
  try {
    await fn();
  } catch (err) {
    assert.equal(err.code, code, err.message);
    return err;
  }
  return assert.fail(`expected ${code}`);
};

test('51j, 57-59 (F190): the approval of a lone ticket binds the interview it links; its Next line is the run (which lands the docs itself, 56d-11)', async () => {
  const p = project();
  const ok = await p.approve();
  assert.match(ok.out, /approved: SAMPLE-1 is ready-for-dev/);
  const line = readJournal(p.store).events.filter((e) => e.type === 'approval' && e.item === 'SAMPLE-1').at(-1);
  assert.deepEqual(line.files, [{ path: `${L}/interview.md`, content_hash: contentHash(Buffer.from(TICKET_INTERVIEW)) }]);
  assert.match(ok.out, /Next: in your session: \/mirai run SAMPLE-1 · in your terminal: mirai run SAMPLE-1\n/);
  assert.doesNotMatch(ok.out, /Next: .*docs (publish|merge)/);
  assert.deepEqual(p.next(), { command: 'mirai run SAMPLE-1' });
  assert.equal(linkedInterview(T, LONE), `${L}/interview.md`);
});

test('51j: docs publish <KEY> carries exactly the ticket and its interview on docs/ticket-<key>; from another branch it reads the branch that holds them; merge lands the checkout on the integration branch', async () => {
  const p = project();
  await p.approve();
  // From the integration branch, where neither file is: read from ticket-log-format.
  p.git('switch', '-q', 'main');
  const first = await p.publish();
  assert.equal(first.outcome, 'opened');
  assert.equal(first.branch, 'docs/ticket-sample-1');
  assert.equal(first.source, 'the branch ticket-log-format');
  const changed = p.bareGit('diff', '--name-only', 'main', first.head).split('\n').sort();
  assert.deepEqual(changed, [`${L}/interview.md`, T]);
  const pr = p.host.read().prs[0];
  assert.equal(pr.title, 'Docs: ticket SAMPLE-1');
  assert.match(pr.body, /your signed approval/);
  // Unit 57 (57-59): the run lands it (a docs publish of yours stays allowed); the Next is the run.
  assert.deepEqual(p.next(), { command: 'mirai run SAMPLE-1' });
  // The merge: your approval covers both files; then your checkout is on main, with the ticket.
  p.git('switch', '-q', 'ticket-log-format');
  const m = await p.merge();
  assert.equal(m.outcome, 'merged', JSON.stringify(m));
  assert.deepEqual(m.notes, []);
  assert.equal(p.git('rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(readFileSync(join(p.root, T), 'utf8'), LONE);
  assert.equal(p.git('rev-parse', 'HEAD'), p.bareGit('rev-parse', 'refs/heads/main'));
  // On the integration branch now: the ticket's next step is its run.
  assert.equal(p.next().command, 'mirai run SAMPLE-1');
  const again = await p.merge();
  assert.equal(again.outcome, 'already-merged');
});

test('51j: an interview changed after the approval is a gap; an approval from before 51j names the approve that binds it', async () => {
  const p = project();
  await p.approve();
  writeFileSync(join(p.root, `${L}/interview.md`), `${TICKET_INTERVIEW}\nA line added after the approval.\n`);
  await p.publish();
  const err = await refused(() => p.merge(), 'docs-gaps');
  assert.equal(err.gaps.length, 1);
  assert.equal(err.gaps[0].path, `${L}/interview.md`);
  assert.match(err.gaps[0].gap, /changed after its approval: it was signed with the ticket SAMPLE-1/);
  assert.match(err.gaps[0].hint, /mirai approve SAMPLE-1 --file docs\/mirai\/tickets\/SAMPLE-1\.md, then mirai docs publish SAMPLE-1/);
  // An approval line without `files` (before 51j): the interview isn't bound.
  const events = [{ type: 'approval', by: 'human', kind: 'ticket', item: 'SAMPLE-1', decision: 'accepted', path: T, content_hash: contentHash(Buffer.from(LONE)) }];
  const set = loneSet({ events, key: 'SAMPLE-1', docsRoot: 'docs/mirai', integration: 'main' });
  const gaps = loneGaps({ set, docs: [{ rel: T, bytes: Buffer.from(LONE) }, { rel: `${L}/interview.md`, bytes: Buffer.from(TICKET_INTERVIEW) }] });
  assert.equal(gaps.length, 1);
  assert.match(gaps[0].gap, /isn't bound by SAMPLE-1's approval/);
  assert.match(gaps[0].hint, /approve the ticket again, which binds it: mirai approve SAMPLE-1 --file docs\/mirai\/tickets\/SAMPLE-1\.md/);
  // Anything else in the request is a gap; a missing ticket too.
  const other = loneGaps({ set, docs: [{ rel: 'docs/mirai/other.md', bytes: Buffer.from('x') }] });
  assert.deepEqual(other.map((g) => g.path), ['docs/mirai/other.md', T]);
});

test('51j: refusals name the way: no approval, a ticket of an initiative, the interview folder published as an initiative, run\'s missing ticket', async () => {
  const p = project();
  await refused(() => p.publish(), 'not-approved');
  assert.throws(() => loneSet({ events: [{ type: 'approval', by: 'human', kind: 'ticket', item: 'SAMPLE-51', decision: 'accepted', path: 'docs/mirai/due-dates/tickets/SAMPLE-51.md', content_hash: 'sha256:00' }], key: 'SAMPLE-51', docsRoot: 'docs/mirai', integration: 'main' }), /isn't a lone ticket/);
  await p.approve();
  const folder = await refused(() => docsPublish({ cwd: p.root, env: p.env, initiative: 'log-format', hostOf: p.hostOf }), 'lone-ticket-interview');
  assert.equal(folder.hint, 'mirai docs publish SAMPLE-1');
  assert.equal(p.host.read().prs.length, 0, 'nothing opened');
  // Unit 57 (57-51, F181): the lone ticket's hint names mirai run, never docs publish / docs merge.
  assert.match(noTicketHint(p.store, 'SAMPLE-1', 'docs/mirai'), /^mirai run SAMPLE-1 /);
  assert.doesNotMatch(noTicketHint(p.store, 'SAMPLE-1', 'docs/mirai'), /docs publish|docs merge/);
  assert.match(noTicketHint(p.store, 'SAMPLE-9', 'docs/mirai'), /^merge the approved ticket into the integration branch first/);
  // A refused docs command for a lone ticket still ends with the ticket's step.
  assert.match(afterRefusal({ argv: ['docs', 'publish', 'SAMPLE-1'], io: { cwd: p.root, env: p.env }, err: { hint: 'look at the branch on the host, then run it again' } }), /^Next: .*mirai run SAMPLE-1/);
});

test('51j: the session takes docs publish and docs merge with a lone ticket\'s key, or an initiative, one of them', () => {
  assert.deepEqual(checkCommand({ command: 'docs publish', ticket: 'SAMPLE-1' }).args, { command: 'docs publish', ticket: 'SAMPLE-1' });
  assert.deepEqual(checkCommand({ command: 'docs merge', initiative: 'due-dates' }).args, { command: 'docs merge', initiative: 'due-dates' });
  assert.match(checkCommand({ command: 'docs merge' }).refused, /needs initiative .* or ticket/);
  assert.match(checkCommand({ command: 'docs publish', ticket: 'SAMPLE-1', initiative: 'due-dates' }).refused, /one of them/);
});

// Unit 56d (56d-11, F98, F113): `/mirai run <KEY>` publishes and merges an approved lone ticket's
// docs merge request itself, before the plan; it decides nothing new (51j's checks are the gate).

test('56d-11: landLoneTicket publishes, then merges, the approved lone ticket\'s docs PR; the ticket is on main; again, nothing to do', async () => {
  const p = await (async () => { const x = project(); await x.approve(); return x; })();
  p.git('switch', '-q', 'main'); // as prepareCheckout leaves it
  const notes = await landLoneTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-1', hostOf: p.hostOf });
  assert.equal(notes.length, 2, notes.join('\n'));
  assert.match(notes[0], /^SAMPLE-1 is a lone ticket whose file isn't on the integration branch yet: MIRAI published its ticket and interview, as you approved them, as pull request #1/);
  assert.match(notes[1], /^MIRAI merged SAMPLE-1's docs pull request \(.*\) into main: its ticket is on the integration branch$/);
  assert.equal(p.host.read().prs[0].state, 'MERGED');
  assert.equal(p.git('rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(readFileSync(join(p.root, T), 'utf8'), LONE);
  const types = readJournal(p.store).events.filter((e) => e.item === 'SAMPLE-1' && /^docs_/.test(e.type)).map((e) => `${e.type}:${e.by}`);
  assert.deepEqual(types, ['docs_published:script', 'docs_merged:script']);
  assert.deepEqual(await landLoneTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-1', hostOf: p.hostOf }), []);
});

test('56d-11: published already: only the merge; nothing for a resume, an unapproved key, or a ticket not ready-for-dev', async () => {
  const p = project();
  assert.deepEqual(await landLoneTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-1', hostOf: p.hostOf }), [], 'not approved: nothing');
  await p.approve();
  assert.deepEqual(await landLoneTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-1', resume: { runId: 'r' }, hostOf: p.hostOf }), []);
  assert.deepEqual(await landLoneTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-9', hostOf: p.hostOf }), []);
  await p.publish();
  const calls = [];
  const notes = await landLoneTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-1', hostOf: p.hostOf, publish: async () => { calls.push('publish'); return {}; }, merge: async (o) => { calls.push('merge'); return docsMerge(o); } });
  assert.deepEqual(calls, ['merge']);
  assert.match(notes[0], /^MIRAI merged SAMPLE-1's docs pull request/);
});

test('56d-11: a docs PR the host still holds stops the run with mirai run again; a gap refusal stands as docs merge\'s own', async () => {
  const p = project();
  await p.approve();
  const waiting = await refused(() => landLoneTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-1', hostOf: p.hostOf, publish: async () => ({ outcome: 'opened', mr: { number: 3, url: null } }), merge: async () => ({ outcome: 'waiting', waitingFor: 'its checks are still running (ci)' }) }), 'lone-docs-waiting');
  assert.equal(waiting.exitCode ?? EXIT.BLOCKED, EXIT.BLOCKED);
  assert.match(waiting.message, /SAMPLE-1's docs merge request isn't merged yet, so its plan doesn't start: waiting for its checks are still running \(ci\)/);
  assert.equal(waiting.hint, 'run it again once the host lets it merge: mirai run SAMPLE-1');
  // The interview changed after your approval: docs merge's gap refusal, unchanged; nothing merged.
  writeFileSync(join(p.root, `${L}/interview.md`), `${TICKET_INTERVIEW}\nA line added after the approval.\n`);
  const gaps = await refused(() => landLoneTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-1', hostOf: p.hostOf }), 'docs-gaps');
  assert.match(gaps.gaps[0].hint, /mirai approve SAMPLE-1 --file/);
  assert.notEqual(p.host.read().prs[0].state, 'MERGED');
});

test('56d-11: driveTicket (mirai run SAMPLE-1) lands the lone ticket before the plan, and goes on to the plan', async () => {
  const p = project();
  await p.approve();
  const planned = [];
  const steps = { ...STEPS, probeUsage: async () => ({ outcome: 'ok' }), recordBaseline: async () => ({ baseline: { complete: true }, reused: true }), runPlan: async ({ ticket }) => { planned.push({ ticket, onMain: readFileSync(join(p.root, T), 'utf8') === LONE, prs: p.host.read().prs.map((x) => x.state) }); return { outcome: 'waiting' }; } };
  const r = await driveTicket({ cwd: p.root, env: p.env, ticket: 'SAMPLE-1', steps, launchOptions: { hostOf: p.hostOf }, preflight: null, caffeinate: () => ({ stop: () => {}, note: null }), recheck: async () => ({ ok: true, line: 'ok' }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null });
  assert.ok(r.notes.some((n) => /^MIRAI merged SAMPLE-1's docs pull request/.test(n)), r.notes.join('\n'));
  assert.deepEqual(planned, [{ ticket: 'SAMPLE-1', onMain: true, prs: ['MERGED'] }], JSON.stringify(r.stop ?? r));
});

// Unit 57 (57-59 (1), F190): the inbox lists a lone ticket /mirai ticket wrote and Vera passed, not
// yet approved, with its approve command; once approved it is gone from that list.
test('57-59 (F190): mirai inbox lists a written, checked lone ticket waiting for your approval, with its approve command', async () => {
  const { collectInbox } = await import('../../src/inbox/collect.js');
  const { appendEvent } = await import('../../src/store/journal.js');
  const p = project();
  const box = (await collectInbox({ cwd: p.root, env: p.env, redTeam: async () => ({ state: 'green' }) })).needs.filter((n) => n.kind === 'ticket');
  assert.deepEqual(box, [], 'no ticket request on record: nothing listed');
  appendEvent(p.store, { type: 'tess_run', by: 'script', item: 'log-format', run_id: 'r-20261219-100000-abcd', state: 'running', mode: 'one', ticket: 'SAMPLE-1' });
  appendEvent(p.store, { type: 'tess_run', by: 'script', item: 'log-format', run_id: 'r-20261219-100000-abcd', state: 'done', mode: 'one', ticket: 'SAMPLE-1', rounds: { lint: 1, verify: 1 } });
  const waiting = (await collectInbox({ cwd: p.root, env: p.env, redTeam: async () => ({ state: 'green' }) })).needs.filter((n) => n.kind === 'ticket');
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].item, 'SAMPLE-1');
  assert.deepEqual(waiting[0].argv, ['approve', 'SAMPLE-1', '--file', T]);
  assert.match(waiting[0].text, /waits for your approval/);
  await p.approve();
  const after = (await collectInbox({ cwd: p.root, env: p.env, redTeam: async () => ({ state: 'green' }) })).needs.filter((n) => n.kind === 'ticket' && n.item === 'SAMPLE-1' && n.argv?.[0] === 'approve');
  assert.deepEqual(after, [], 'approved: no longer waiting');
});
