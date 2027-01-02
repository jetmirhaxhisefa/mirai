import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { setProblems } from '../../src/cli/commands/approve.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { projectOf } from '../../src/lint/lint.js';
import { openDocsStore } from '../../src/store/connectors/index.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { loadRegistry } from '../../src/config/registry.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { main } from '../../src/cli/main.js';
import { init } from '../../src/install/init.js';
import { hostFor, TOOLS_FILE } from '../../src/ship/host.js';
import { readBaseline } from '../../src/baseline/store.js';
import { doctorNight } from '../../src/doctor/night.js';
import { recordReadings } from '../../src/loop/ledger.js';
import { STEPS } from '../../src/run/drive.js';
import { createKeyPair, createMachineKey, writePublicKeyFile } from '../../src/sign/keys.js';
import { writeToken } from '../../src/sign/token.js';
import { contentHash } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { docsMerge, docsPublish } from '../../src/store/connectors/publish.js';
import { landLoneTicket } from '../../src/store/connectors/lone-land.js';
import { gitIn, tempDir } from '../tests/run-fixture.js';
import { passReader } from '../helpers/reader.js';
import { fakeGh, fakeGlab } from '../helpers/fake-hosts.js';
import { BRIEF_READY, INTERVIEW, PRD_READY } from '../helpers/docs-fixtures.js';
import { veraBefore } from '../helpers/vera.js';

// Unit 38 T4–T6, T8: the docs merge request of the repo store, through stand-in gh and glab over a
// local bare repo. Publish commits only the initiative's folder on docs/<initiative>, pushes it and
// opens one merge request; MIRAI merges it only after your signed approvals (the brief, the PRD,
// the epic over its tickets), pinned to the head it checked.

const read = (rel) => readFileSync(join(REGISTRY_DIR, rel), 'utf8');
const EPIC = read('examples/epic.md');
const TICKETS = Object.fromEntries(readdirSync(join(REGISTRY_DIR, 'examples', 'tickets')).sort().map((f) => [`tickets/${f}`, read(`examples/tickets/${f}`)]));
const D = 'docs/mirai/due-dates';
const REMOTES = { github: 'https://github.com/acme/app.git', gitlab: 'https://gitlab.com/acme/app.git' };

// A repo with a remote on the host, MIRAI installed, your key and your git name, the integration
// branch on the host (a bare repo), and the due-dates initiative written (not committed) in the
// docs root.
function project(hostName, { env: extraEnv = {} } = {}) {
  const root = join(tempDir('repo'), 'r');
  mkdirSync(root);
  const home = tempDir('home');
  const git = gitIn(root, home);
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', REMOTES[hostName]);
  writeFileSync(join(root, 'README.md'), '# r\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  const env = { PATH: '/usr/bin:/bin', HOME: home, ...extraEnv };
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
  const host = hostName === 'github' ? fakeGh(bare) : fakeGlab(bare);
  const store = openStore({ cwd: root, env });
  writeFileSync(join(store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, [hostName]: host.path }));
  const hostOf = (a) => {
    const h = hostFor(a);
    return Object.defineProperties({ ...h, pushUrl: bare }, { ca: { get: () => h.ca } });
  };
  const files = { 'brief.md': BRIEF_READY, 'interview.md': INTERVIEW, 'prd.md': PRD_READY, 'epic-due-dates.md': EPIC, ...TICKETS };
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(join(root, D, p, '..'), { recursive: true });
    writeFileSync(join(root, D, p), text);
  }
  const bareGit = (...a) => execFileSync('/usr/bin/git', ['--git-dir', bare, ...a]).toString().trim();
  const io = { cwd: root, env };
  const run = async (argv, answers = [], h = hostOf, extra = {}) => {
    let out = '';
    let err = '';
    const stdin = Readable.from([`${answers.join('\n')}\n`]);
    stdin.isTTY = true;
    const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env, cwd: root, hostOf: h, ...extra });
    return { code, out, err };
  };
  const publish = () => docsPublish({ cwd: root, env, initiative: 'due-dates', hostOf });
  const merge = () => docsMerge({ cwd: root, env, initiative: 'due-dates', hostOf });
  const at = (rel) => join(root, D, rel);
  // Your approvals, signed: the PRD with its brief (one decision), then the epic with its tickets.
  const approvePrd = async () => {
    await passReader({ root, env }, `${D}/prd.md`);
    veraBefore(['approve', 'due-dates-prd', '--file', `${D}/prd.md`], { root, env });
    const r = await run(['approve', 'due-dates-prd', '--file', `${D}/prd.md`], ['a', 'due-dates-prd']);
    assert.equal(r.code, EXIT.OK, r.err);
    return r;
  };
  const approveEpic = async (h = hostOf) => {
    await passReader({ root, env }, `${D}/epic-due-dates.md`);
    const r = await run(['approve', 'SAMPLE-50', '--file', `${D}/epic-due-dates.md`], ['a', 'SAMPLE-50'], h);
    assert.equal(r.code, EXIT.OK, r.err);
    return r;
  };
  return { root, home, env, git, bare, bareGit, host, store, io, run, publish, merge, at, approvePrd, approveEpic, hostOf };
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
// A commit on a branch, made with plain git and a private index (a teammate's code on the docs branch).
function commitOnBranch(p, branch, path, text) {
  const index = join(tempDir('index'), 'index');
  const g = (args, input) => execFileSync('/usr/bin/git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], { cwd: p.root, env: { PATH: '/usr/bin:/bin', HOME: p.home, GIT_INDEX_FILE: index, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }, input }).toString().trim();
  g(['read-tree', branch]);
  const blob = g(['hash-object', '-w', '--stdin'], text);
  g(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`]);
  const sha = g(['commit-tree', g(['write-tree']), '-p', branch, '-m', 'code on the docs branch']);
  g(['update-ref', `refs/heads/${branch}`, sha]);
  return sha;
}

test('38 T4: the first publish makes docs/<initiative> from the integration branch with only that folder, pushes it and opens one merge request; a second updates it; a code path is refused before the push', async () => {
  const p = project('github');
  const first = await p.publish();
  assert.equal(first.outcome, 'opened');
  assert.equal(first.branch, 'docs/due-dates');
  assert.equal(first.pushed, true);
  assert.equal(p.bareGit('rev-parse', 'refs/heads/docs/due-dates'), first.head);
  assert.equal(p.bareGit('rev-parse', `${first.head}^`), p.bareGit('rev-parse', 'refs/heads/main'), 'made from the integration branch');
  const changed = p.bareGit('diff', '--name-only', 'main', first.head).split('\n');
  assert.equal(changed.length, 4 + Object.keys(TICKETS).length);
  assert.ok(changed.every((n) => n.startsWith(`${D}/`)), changed.join(', '));
  // The commit: author you, committer MIRAI; your work tree and branch untouched.
  assert.equal(p.bareGit('log', '-1', '--format=%an <%ae> / %cn', first.head), 'Test Author <author@example.com> / MIRAI');
  assert.equal(p.git('rev-parse', '--abbrev-ref', 'HEAD'), 'main');
  assert.equal(p.git('status', '--porcelain'), '?? docs/');
  // One merge request, its description naming each document with its approval state.
  const prs = p.host.read().prs;
  assert.equal(prs.length, 1);
  assert.equal(prs[0].title, 'Docs: due-dates');
  assert.match(prs[0].body, /\| `docs\/mirai\/due-dates\/prd\.md` \| prd \| due-dates-prd \| not approved \|/);
  assert.match(prs[0].body, /\| `docs\/mirai\/due-dates\/tickets\/SAMPLE-51\.md` \| ticket \| — \| with its epic \|/);
  const e = readJournal(p.store).events.filter((x) => x.type === 'docs_published').at(-1);
  assert.deepEqual([e.item, e.branch, e.head, e.number, e.url], ['due-dates', 'docs/due-dates', first.head, 1, 'https://github.com/acme/app/pull/1']);
  assert.ok(e.files.some((f) => f.path === `${D}/prd.md` && /^sha256:/.test(f.content_hash)));

  // A second publish after an edit: the same branch, one commit on top, the same merge request.
  writeFileSync(p.at('prd.md'), PRD_READY.replace('# Tasks with due dates', '# Tasks with due dates,'));
  const second = await p.publish();
  assert.equal(second.outcome, 'updated');
  assert.equal(second.mr.number, 1);
  assert.equal(p.bareGit('rev-parse', `${second.head}^`), first.head);
  assert.equal(p.host.read().prs.length, 1);
  assert.equal((await p.publish()).outcome, 'unchanged');

  // A teammate's code on the docs branch: refused before the push, naming the path.
  const before = p.bareGit('rev-parse', 'refs/heads/docs/due-dates');
  commitOnBranch(p, 'docs/due-dates', 'src/app.js', 'console.log(1);\n');
  writeFileSync(p.at('prd.md'), PRD_READY);
  const err = await refused(() => p.publish(), 'not-docs-only');
  assert.match(err.message, /a docs pull request carries documents only, and docs\/due-dates changes 1 path outside docs\/mirai\/due-dates\/: src\/app\.js; nothing was pushed/);
  assert.deepEqual(err.paths, ['src/app.js']);
  assert.equal(p.bareGit('rev-parse', 'refs/heads/docs/due-dates'), before, 'nothing left the machine');
});

test('38 T5 and T8 (GitHub): docs merge refuses each gap with nothing merged, waits for the host, then merges at the checked head; every line ends with the full path and, once pushed, the GitHub link', async () => {
  const p = project('github');
  const pub = await p.run(['docs', 'publish', 'due-dates']);
  assert.equal(pub.code, EXIT.OK, pub.err);
  // 38b T7: GitHub's word (38's P2 printed "merge request 16" here).
  assert.match(pub.out, /^ {2}pull request #\d+: https:\/\/github\.com\//m);
  assert.doesNotMatch(pub.out, /merge request/);
  // T8: each document's full path and its link on the docs branch; the folder last.
  const prdAbs = p.at('prd.md');
  assert.ok(pub.out.includes(`${prdAbs}   https://github.com/acme/app/blob/docs/due-dates/${D}/prd.md\n`), pub.out);
  assert.equal(pub.out.trimEnd().split('\n').at(-1), `${join(p.root, D)}   https://github.com/acme/app/tree/docs/due-dates/${D}`);
  const mergeSha = () => p.bareGit('rev-parse', 'refs/heads/main');
  const main0 = mergeSha();

  // No approvals: every document named, and no ticket-set approval.
  let err = await refused(() => p.merge(), 'docs-gaps');
  let gaps = err.gaps.map((g) => `${g.path}: ${g.gap}`).join('\n');
  assert.match(gaps, /no ticket-set approval/);
  assert.match(gaps, /docs\/mirai\/due-dates\/prd\.md: a missing approval: the prd due-dates-prd has none/);
  assert.match(gaps, /docs\/mirai\/due-dates\/brief\.md: a missing approval: the brief due-dates-brief has none/);
  assert.match(gaps, /docs\/mirai\/due-dates\/epic-due-dates\.md: a missing approval: the epic SAMPLE-50 has none/);
  assert.equal(mergeSha(), main0);
  // Through the CLI: the gaps listed, exit 4.
  const cli = await p.run(['docs', 'merge', 'due-dates']);
  assert.equal(cli.code, EXIT.BLOCKED);
  assert.match(cli.err, /^docs\/mirai\/due-dates\/prd\.md: a missing approval: the prd due-dates-prd has none\n {2}mirai approve due-dates-prd --file docs\/mirai\/due-dates\/prd\.md$/m);

  // The PRD and its brief approved (T8: approve's last line is the PRD's path and its link, since
  // the docs branch holds these bytes); the epic not yet: no ticket-set approval.
  const prdOk = await p.approvePrd();
  assert.equal(prdOk.out.split('\nWhere you are')[0].trimEnd().split('\n').at(-1), `${prdAbs}   https://github.com/acme/app/blob/docs/due-dates/${D}/prd.md`);
  err = await refused(() => p.merge(), 'docs-gaps');
  gaps = err.gaps.map((g) => `${g.path}: ${g.gap}`).join('\n');
  assert.doesNotMatch(gaps, /prd\.md: a missing approval/);
  assert.match(gaps, /epic-due-dates\.md: a missing approval: the epic SAMPLE-50 has none/);
  assert.match(gaps, /no ticket-set approval/);
  assert.equal(mergeSha(), main0);

  // The epic approved with its tickets (unit 45: the approval publishes and merges; the host's checks
  // still run, so it waits, says so, and leaves it open); then a ticket changed after it and
  // published: refused.
  p.host.write((s) => { s.ci = [{ name: 'docs-ci', status: 'in_progress', conclusion: null }]; });
  const setOk = await p.approveEpic();
  assert.match(setOk.out, /^merged: not yet: its checks are still running \(docs-ci\); the pull request stays open, and MIRAI merges it when you run: mirai docs merge due-dates$/m);
  assert.equal(mergeSha(), main0);
  p.host.write((s) => { s.ci = []; });
  const ticket = p.at('tickets/SAMPLE-55.md');
  writeFileSync(ticket, TICKETS['tickets/SAMPLE-55.md'].replace('size: S', 'size: M'));
  // F236: a file that isn't as you signed it doesn't leave this machine any more.
  err = await refused(() => p.publish(), 'set-not-approved');
  assert.match(err.message, /SAMPLE-55\.md \(changed after its approval: it was signed with the epic SAMPLE-50, and isn't that file now\); nothing was pushed/);
  writeFileSync(ticket, TICKETS['tickets/SAMPLE-55.md']);
  writeFileSync(p.at('notes.md'), '# notes\n');
  err = await refused(() => p.publish(), 'set-not-approved');
  assert.match(err.message, /notes\.md \(not signed: your approval of the ticket set doesn't cover it\)/);
  assert.equal(mergeSha(), main0);
  execFileSync('/bin/rm', [p.at('notes.md')]);
  const clean = await p.publish();

  // A head that moved: someone pushed to the docs branch after MIRAI's publish.
  const pushedBySomeone = p.bareGit('commit-tree', '-p', clean.head, '-m', 'someone', `${clean.head}^{tree}`);
  p.bareGit('update-ref', 'refs/heads/docs/due-dates', pushedBySomeone);
  err = await refused(() => p.merge(), 'mr-head-moved');
  assert.match(err.message, /the docs pull request's head moved since MIRAI published it .*; nothing was merged/);
  assert.equal(mergeSha(), main0);
  p.bareGit('update-ref', 'refs/heads/docs/due-dates', clean.head);

  // The host holds it: checks running. MIRAI says what it waits for and leaves it open.
  p.host.write((s) => { s.ci = [{ name: 'docs-ci', status: 'in_progress', conclusion: null }]; });
  const waiting = await p.run(['docs', 'merge', 'due-dates']);
  assert.equal(waiting.code, EXIT.BLOCKED);
  assert.match(waiting.out, /waiting for: its checks are still running \(docs-ci\)\n {2}the pull request stays open/);
  assert.equal(mergeSha(), main0);
  // A required review holds it too.
  p.host.write((s) => { s.ci = []; s.mergeable = false; s.mergeableState = 'blocked'; });
  assert.match((await p.merge()).waitingFor, /a branch rule blocks it \(a review or a check it requires\)/);

  // A later run merges it at the checked head.
  p.host.write((s) => { s.ci = [{ name: 'docs-ci', status: 'completed', conclusion: 'success' }]; s.mergeable = true; s.mergeableState = 'clean'; });
  const done = await p.run(['docs', 'merge', 'due-dates']);
  assert.equal(done.code, EXIT.OK, done.err);
  assert.match(done.out, /^docs merge due-dates: merged https:\/\/github\.com\/acme\/app\/pull\/1 at [0-9a-f]{12} as [0-9a-f]{12} into main$/m);
  assert.ok(done.out.includes(`${prdAbs}   https://github.com/acme/app/blob/main/${D}/prd.md\n`), done.out);
  assert.notEqual(mergeSha(), main0);
  assert.equal(p.bareGit('show', `main:${D}/prd.md`), PRD_READY.trimEnd());
  const merged = readJournal(p.store).events.filter((x) => x.type === 'docs_merged');
  assert.deepEqual(merged.map((x) => [x.item, x.number, x.head, x.merge_sha]), [['due-dates', 1, clean.head, mergeSha()]]);
  // mirai show gives each document's link on main now.
  const show = await p.run(['show', 'due-dates']);
  assert.ok(show.out.split('\n').some((l) => /^ {2}prd\.md +prd +due-dates-prd +approved +/.test(l) && l.endsWith(`${prdAbs}   https://github.com/acme/app/blob/main/${D}/prd.md`)), show.out);
  assert.equal((await p.merge()).outcome, 'already-merged');
});

test('38 T6: GitLab: publish, update, the code-path refusal and the merge run through glab, every call with the GLAB_CONFIG_DIR given', async () => {
  const personal = join(tempDir('glab-personal'), 'glab-personal');
  mkdirSync(personal);
  const p = project('gitlab', { env: { GLAB_CONFIG_DIR: personal } });
  // Unit 44 (decision 8): approving the PRD publishes it, so the merge request is open already.
  const approved = await p.approvePrd();
  assert.match(approved.out, /^published: due-dates, opened \(merge request !1: https:\/\/gitlab\.com\/acme\/app\/-\/merge_requests\/1\)/m);
  // Unit 45: the set's approval publishes and merges; the pipeline still runs, so it waits.
  p.host.write((s) => { s.pipeline = 'running'; });
  const setOk = await p.approveEpic();
  assert.match(setOk.out, /^published: due-dates, updated \(merge request !1: /m);
  assert.match(setOk.out, /^merged: not yet: .*; the merge request stays open, and MIRAI merges it when you run: mirai docs merge due-dates$/m);
  p.host.write((s) => { s.pipeline = null; });
  const first = await p.publish();
  assert.equal(first.outcome, 'unchanged', 'the set\'s approval published it already');
  assert.equal(first.mr.url, 'https://gitlab.com/acme/app/-/merge_requests/1');
  writeFileSync(p.at('prd.md'), `${PRD_READY}\n`);
  assert.equal((await p.publish()).outcome, 'updated');
  assert.equal(p.host.read().mrs.length, 1);
  // A code path on the docs branch: refused before the push; the branch put back after.
  const kept = p.git('rev-parse', 'refs/heads/docs/due-dates');
  commitOnBranch(p, 'docs/due-dates', 'src/app.js', 'x\n');
  assert.match((await refused(() => p.publish(), 'not-docs-only')).message, /outside docs\/mirai\/due-dates\/: src\/app\.js; nothing was pushed/);
  p.git('update-ref', 'refs/heads/docs/due-dates', kept);
  // Changed after its approval: refused.
  assert.match((await refused(() => p.merge(), 'docs-gaps')).gaps.map((g) => g.gap).join('\n'), /changed after its approval: the prd due-dates-prd isn't the file you approved/);
  writeFileSync(p.at('prd.md'), PRD_READY);
  const pub = await p.run(['docs', 'publish', 'due-dates']);
  assert.equal(pub.code, EXIT.OK, pub.err);
  // 38b T7: GitLab's word.
  assert.match(pub.out, /^ {2}merge request !\d+: https:\/\/gitlab\.com\//m);
  assert.ok(pub.out.includes(`${p.at('prd.md')}   https://gitlab.com/acme/app/-/blob/docs/due-dates/${D}/prd.md\n`), pub.out);
  assert.equal(pub.out.trimEnd().split('\n').at(-1), `${join(p.root, D)}   https://gitlab.com/acme/app/-/tree/docs/due-dates/${D}`);
  // Pipeline running: waiting; then merged.
  p.host.write((s) => { s.pipeline = 'running'; });
  assert.equal((await p.merge()).outcome, 'waiting');
  p.host.write((s) => { s.pipeline = 'success'; });
  const done = await p.merge();
  assert.equal(done.outcome, 'merged');
  assert.equal(p.bareGit('show', `main:${D}/prd.md`), PRD_READY.trimEnd());
  // Every glab call had the GLAB_CONFIG_DIR given, never glab's default config folder.
  const calls = p.host.read().calls;
  assert.ok(calls.length > 10);
  for (const c of calls) assert.equal(c.env.GLAB_CONFIG_DIR, personal, c.args.join(' '));
  assert.ok(calls.every((c) => !String(c.env.GLAB_CONFIG_DIR).includes('Library/Application Support/glab-cli')));
});

test('38 follow-up: publish runs 26a\'s push check: a canary-shaped secret in a document is refused, named by file and rule, never printed; nothing is pushed; a clean document passes', async () => {
  const p = project('github');
  // A GitHub-token shape, built here so this file holds no literal one.
  const canary = `ghp_${'Canary0'.repeat(6)}`;
  writeFileSync(p.at('notes-secret.md'), `---\nid: x\n---\n# Notes\n\nthe token is ${canary}\n`);
  const err = await refused(() => p.publish(), 'secret');
  assert.match(err.message, /^the push check refused docs\/due-dates: a secret \(github-token\) in docs\/mirai\/due-dates\/notes-secret\.md in [0-9a-f]{12}; nothing was pushed$/);
  assert.ok(!err.message.includes(canary) && !String(err.hint).includes(canary) && !JSON.stringify(err.findings).includes(canary), 'the secret is never shown');
  assert.deepEqual(err.findings.map((f) => [f.pattern, f.file]), [['github-token', `${D}/notes-secret.md`]]);
  assert.throws(() => p.bareGit('rev-parse', '--verify', '-q', 'refs/heads/docs/due-dates'), 'nothing reached the host');
  assert.throws(() => p.git('rev-parse', '--verify', '-q', 'refs/heads/docs/due-dates'), 'the docs branch wasn\'t made');
  assert.equal(p.host.read().prs.length, 0);
  // Through the CLI too: exit 4, no secret in the output.
  const cli = await p.run(['docs', 'publish', 'due-dates']);
  assert.equal(cli.code, EXIT.BLOCKED);
  assert.ok(!`${cli.out}${cli.err}`.includes(canary));
  // The document without it: the push check passes and the merge request opens.
  execFileSync('/bin/rm', [p.at('notes-secret.md')]);
  const ok = await p.publish();
  assert.equal(ok.outcome, 'opened');
  assert.equal(p.bareGit('rev-parse', 'refs/heads/docs/due-dates'), ok.head);
});

test('58j: from the docs branch, the set approved and merged, then mirai run <epic>: started with no command in between', { timeout: 120_000 }, async () => {
  const p = project('github');
  const { installHooks } = await import('../../src/hooks/install.js');
  installHooks({ store: p.store, env: p.env, node: process.execPath, launcher: fileURLToPath(new URL('../../bin/launch.js', import.meta.url)) });
  const m = createMachineKey(p.env);
  writePublicKeyFile(p.root, m.keyId, m.publicPem, { machine: true });
  writeToken(p.env, `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`);
  p.git('add', '.mirai/keys');
  p.git('commit', '-qm', 'the machine key');
  p.git('push', '-q', p.bare, 'main');
  p.git('switch', '-q', '-c', 'docs-due-dates');
  p.git('add', '-A');
  p.git('commit', '-qm', 'the documents');
  await p.approvePrd();
  assert.match((await p.approveEpic()).out, /^merged: /m);
  assert.equal(p.git('branch', '--show-current').trim(), 'docs-due-dates');
  assert.notEqual(p.git('rev-parse', 'main').trim(), p.bareGit('rev-parse', 'refs/heads/main'), 'main here is behind: the case');

  const planned = [];
  const checks = { redTeam: async () => ({ state: 'green', parts: {} }), session: () => ({ state: 'current' }), images: async () => [], claudeAuth: () => ({ loggedIn: true }), dockerDisk: async () => ({ free: 50e9, used: 1e9, limit: 60e9 }) };
  let smoke = null;
  const r = await p.run(['run', 'SAMPLE-50'], [], p.hostOf, {
    doctorNight: (o) => doctorNight({ ...o, checks, smoke: async () => {
      smoke = readBaseline(p.store, p.git('rev-parse', 'main').trim())?.complete;
      recordReadings(p.env, [{ window: 'seven_day', utilization: 0.1, resets_at: Math.floor(Date.now() / 1000) + 86_400, status: 'allowed' }], { repoId: p.store.repoId, runId: 'r-20261129-010203-abc1' });
      return { pass: true, launchId: 'x', outcome: 'ok', checks: {} };
    } }),
    runSteps: { ...STEPS, probeUsage: null, writeRunReport: null, runPlan: async ({ ticket }) => {
      planned.push(ticket);
      process.emit('SIGINT');
      return { outcome: 'waiting' };
    } },
    preflight: null, usage: () => ({ go: true }), caffeinate: () => ({ stop: () => {}, note: null }), notify: null, power: () => ({ source: 'ac', percent: 100 }), sleep: async () => {},
  });
  assert.match(r.out, /^note: brought main up to date \(\d+ new commits?\)$/m, r.err);
  assert.equal(smoke, true, `the baseline of the merged commit, before the first launch\n${r.err}`);
  assert.deepEqual(planned.slice(0, 1), ['SAMPLE-51'], `${r.out}\n${r.err}`);
  assert.equal(p.git('rev-parse', 'main').trim(), p.bareGit('rev-parse', 'refs/heads/main'));
});

test('45 T6: signing the set publishes the initiative and MIRAI merges its docs MR at the head it published; the merge is the documents only', async () => {
  const p = project('github');
  await p.approvePrd();
  const main0 = p.bareGit('rev-parse', 'refs/heads/main');
  const ok = await p.approveEpic();
  assert.match(ok.out, /approved: the epic SAMPLE-50 and its 7 tickets, as they are now/);
  assert.match(ok.out, /^published: due-dates, updated \(pull request #1: https:\/\/github\.com\/acme\/app\/pull\/1\)$/m);
  assert.match(ok.out, /^merged: https:\/\/github\.com\/acme\/app\/pull\/1 at [0-9a-f]{12} as [0-9a-f]{12} into main \(documents only\)$/m);
  // The epic's line still comes last (38's rule).
  assert.match(ok.out.split('\nWhere you are')[0].trimEnd().split('\n').at(-1), /docs\/mirai\/due-dates\/epic-due-dates\.md   https:\/\/github\.com\//);
  // Unit 51f: each ticket was approved before its run; unit 58i (58i-13, F239): the set approval
  // readies its tickets, so the next step is the first ticket's run, with no per-ticket approval.
  assert.match(ok.out, /^ready-for-dev: SAMPLE-51, SAMPLE-52, SAMPLE-53, SAMPLE-54, SAMPLE-55, SAMPLE-56, SAMPLE-57 \(approved with the set/m);
  assert.match(ok.out, /\nNext: in your Claude session: \/mirai run SAMPLE-51\n\(or in a terminal: mirai run SAMPLE-51\)\n$/);
  assert.doesNotMatch(ok.out, /mirai approve SAMPLE-\d+ --file/);
  const ev = readJournal(p.store).events;
  const published = ev.filter((e) => e.type === 'docs_published').at(-1);
  const merged = ev.filter((e) => e.type === 'docs_merged');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].head, published.head);
  assert.notEqual(p.bareGit('rev-parse', 'refs/heads/main'), main0);
  const changed = p.bareGit('diff', '--name-only', main0, 'refs/heads/main').split('\n');
  assert.ok(changed.every((x) => x.startsWith(`${D}/`)), changed.join(', '));
  // Approving the same set again doesn't merge twice, and opens no second, empty pull request (F368).
  const again = await p.approveEpic();
  assert.match(again.out, /^published: due-dates, unchanged \(pull request #1: https:\/\/github\.com\/acme\/app\/pull\/1\)$/m);
  assert.match(again.out, /^merged: already \(https:\/\/github\.com\/acme\/app\/pull\/1\)$/m);
  assert.doesNotMatch(again.out, /docs merge/);
  assert.equal(p.bareGit('rev-parse', 'refs/heads/main'), readJournal(p.store).events.findLast((e) => e.type === 'docs_merged').merge_sha);
  assert.deepEqual([...new Set(readJournal(p.store).events.filter((e) => /^docs_(published|merged)$/.test(e.type)).map((e) => e.number))], [1]);
  // A teammate changed a merged document on main: approving yours again says so.
  const mate = join(tempDir('mate'), 'c');
  execFileSync('/usr/bin/git', ['clone', '-q', p.bare, mate]);
  writeFileSync(join(mate, D, 'prd.md'), `${readFileSync(join(mate, D, 'prd.md'), 'utf8')}\nTheirs.\n`);
  for (const a of [['commit', '-qam', 'theirs'], ['push', '-q', 'origin', 'main']]) execFileSync('/usr/bin/git', ['-C', mate, '-c', 'user.name=m', '-c', 'user.email=m@example.com', ...a]);
  assert.match((await p.approveEpic()).out, /^published: not yet: docs\/mirai\/due-dates\/prd\.md changed on the host's main after MIRAI merged it/m);
});

test('61 (45\'s re-check, Jet\'s "A"): an initiative\'s ADRs ride in its docs MR with the index; a proposed one is a gap; once signed it merges; another ADR folder file is still refused', async () => {
  const p = project('github');
  const ADR = read('examples/adr.md');
  const A1 = 'docs/decisions/ADR-0001-reminder-queue.md';
  mkdirSync(join(p.root, 'docs/decisions'), { recursive: true });
  writeFileSync(join(p.root, A1), ADR);
  // Another initiative's ADR in the work tree: not this MR's.
  writeFileSync(join(p.root, 'docs/decisions/ADR-0002-other.md'), ADR.replace('id: ADR-0001', 'id: ADR-0002').replace('initiative: due-dates', 'initiative: other'));
  await p.approvePrd();
  const pub = await p.publish();
  const paths = pub.files.map((f) => f.path);
  assert.ok(paths.includes(`${D}/prd.md`));
  const head = readJournal(p.store).events.filter((e) => e.type === 'docs_published').at(-1);
  const sent = head.files.map((f) => f.path);
  assert.ok(sent.includes(A1), sent.join(', '));
  assert.ok(sent.includes('docs/decisions/README.md'));
  assert.equal(sent.includes('docs/decisions/ADR-0002-other.md'), false);
  assert.match(p.bareGit('show', `refs/heads/docs/due-dates:docs/decisions/README.md`), /\| \[ADR-0001\]\(ADR-0001-reminder-queue\.md\) \| Send due-date reminders from a queue worker \| proposed \|/);
  // Another file of the ADR folder on the docs branch: refused before the push.
  const kept = p.git('rev-parse', 'refs/heads/docs/due-dates');
  commitOnBranch(p, 'docs/due-dates', 'docs/decisions/ADR-0003-sneaked.md', 'x\n');
  assert.match((await refused(() => p.publish(), 'not-docs-only')).message, /outside docs\/mirai\/due-dates\/: docs\/decisions\/ADR-0003-sneaked\.md; nothing was pushed/);
  p.git('update-ref', 'refs/heads/docs/due-dates', kept);
  // Proposed: a gap at the merge.
  await p.approveEpic().catch(() => {});
  const gaps = (await refused(() => p.merge(), 'docs-gaps')).gaps.map((g) => `${g.path}: ${g.gap}`).join('\n');
  assert.match(gaps, /docs\/decisions\/ADR-0001-reminder-queue\.md: a missing approval: the ADR ADR-0001 is proposed, with no signed line of yours/);
  // Signed: the ADR (status accepted, as signed) and the index merge with the documents.
  veraBefore(['approve', 'ADR-0001', '--file', A1], { root: p.root, env: p.env });
  const ok = await p.run(['approve', 'ADR-0001', '--file', A1], ['a', 'ADR-0001']);
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.match(ok.out, /^published: due-dates, updated/m);
  const done = await p.merge();
  assert.equal(done.outcome, 'merged');
  assert.match(p.bareGit('show', `main:${A1}`), /^status: accepted$/m);
  assert.equal(p.bareGit('ls-tree', '--name-only', 'main', 'docs/decisions/').split('\n').sort().join(','), 'docs/decisions/ADR-0001-reminder-queue.md,docs/decisions/README.md');
});

// F236: a full-track set with every document MIRAI writes into the folder: the design, its ADR, the design
// questions and picks, the research, a change to business.md.
async function fullSet(first = () => {}) {
  const p = project('github');
  first(p);
  const A1 = 'docs/decisions/ADR-0001-reminder-queue.md';
  mkdirSync(join(p.root, 'docs/decisions'), { recursive: true });
  writeFileSync(join(p.root, A1), read('examples/adr.md'));
  const own = { 'hld.md': 'hld', 'lld.md': 'lld', 'business-change.md': 'business-change' };
  // The code the HLD cites.
  for (const [, file] of read('examples/hld.md').matchAll(/`((?:backend|frontend)\/[^`:]+)(?::[0-9-]+)?`/g)) {
    mkdirSync(join(p.root, file, '..'), { recursive: true });
    writeFileSync(join(p.root, file), '// a line\n'.repeat(200));
  }
  for (const n of ['hld.md', 'lld.md', 'design-decisions.md', 'research-questions.md', 'research.md']) writeFileSync(p.at(n), read(`examples/${n}`));
  writeFileSync(p.at('business-change.md'), '---\nid: due-dates-business-change\ntype: business-change\ntemplate: business-change@v1\nowner: mirai-product-manager\ncreated: "2026-11-20"\n---\n# Business change: tasks get due dates\n\n## Changes\n\n### C-1: Due dates are in\n\nReplace:\n\n> Tasks have no due dates. (S-1)\n\nWith:\n\n> Tasks have due dates. (S-1)\n\nSource: you said, 2026-11-20 (interview.md Q-1)\n\nWhy: the owner asked for them.\n');
  const t = p.at('tickets/SAMPLE-53.md');
  writeFileSync(t, readFileSync(t, 'utf8').replace('governed_by: []', 'governed_by: [ADR-0001]\nuses: [C-1, C-2, S-1]'));
  const rendered = await p.run(['epic', 'render', p.at('epic-due-dates.md')]);
  assert.equal(rendered.code, EXIT.OK, rendered.err);
  // The proposal, the HLD and the LLD: your own signed lines.
  for (const [n, kind] of Object.entries(own)) appendEvent(p.store, { type: 'approval', by: 'human', item: `due-dates-${kind}`, kind, path: `${D}/${n}`, content_hash: contentHash(readFileSync(p.at(n))), ...(kind === 'business-change' ? { files: [] } : {}), decision: 'accepted', answered_after_s: 1 }, { signer: loadSigner(p.env, p.store) });
  await p.approvePrd();
  veraBefore(['approve', 'ADR-0001', '--file', A1], { root: p.root, env: p.env });
  const adr = await p.run(['approve', 'ADR-0001', '--file', A1], ['a', 'ADR-0001']);
  assert.equal(adr.code, EXIT.OK, adr.err);
  return p;
}

test('F236: a full-track set with every kind of document goes through publish and merge: one signature covers what has no approval of its own, and the screen names it', async () => {
  const p = await fullSet();
  const ok = await p.approveEpic();
  for (const n of ['design-decisions', 'research-questions', 'research']) assert.match(ok.out, new RegExp(`^  ${D}/${n}\\.md   nobody has approved this one on its own$`, 'm'));
  assert.doesNotMatch(ok.out, /(?:hld|business-change)\.md {3}nobody/);
  assert.match(ok.out, /^merged: https:\/\/github\.com\/acme\/app\/pull\/1 at /m, `${ok.out}\n${ok.err}`);
  assert.match(p.bareGit('show', `main:${D}/research.md`), /^type: research$/m);
  const line = readJournal(p.store).events.filter((e) => e.type === 'approval' && e.kind === 'epic').at(-1);
  assert.deepEqual(line.files.map((f) => f.path).filter((f) => !f.includes('/tickets/')), ['business-change', 'design-decisions', 'research-questions', 'research'].map((n) => `${D}/${n}.md`));
  // The set still reads as approved, its tickets too: a later change to the research stops neither.
  writeFileSync(p.at('research.md'), `${read('examples/research.md')}\n`);
  const show = (await p.run(['show', 'due-dates'])).out;
  assert.match(show, /^ {2}epic-due-dates\.md +epic \(7 tickets\) +SAMPLE-50 +approved/m);
  assert.match(show, /^ {2}design-decisions\.md .* approved /m, 'signed with the set');
  assert.match(show, /^ {2}research\.md .* not approved /m, 'changed since');
});

test('F379: a set whose change to business.md is applied already merges, also when a later change touched those lines again', async () => {
  const whole = read('examples/context/business.md');
  const line = '- Tasks have no due dates. (S-1)';
  for (const now of ['- Tasks have due dates. (S-1)', '- Tasks have due days. (S-1)']) {
    const text = (l) => whole.replace(/^- .*$/m, l);
    const p = await fullSet((x) => {
      mkdirSync(join(x.root, '.mirai/context'), { recursive: true });
      writeFileSync(join(x.root, B), text(line));
      x.git('add', B);
      x.git('commit', '-qm', 'business.md');
      x.git('push', '-q', x.bare, 'main');
    });
    writeFileSync(join(p.root, B), text(now));
    appendEvent(p.store, { type: 'approval', by: 'human', item: 'x', kind: 'context', file_type: 'business', path: B, content_hash: contentHash(Buffer.from(text(now))), proposal: `${D}/business-change.md`, decision: 'accepted', answered_after_s: 1 }, { signer: loadSigner(p.env, p.store) });
    const ok = await p.approveEpic();
    assert.match(ok.out, /^merged: https:/m, `${ok.out}\n${ok.err}`);
    assert.ok(p.bareGit('show', `main:${B}`).includes(now));
  }
});

test('F236: a file changed after the signature and one added after it are refused, at publish and at merge; so is a file outside the folder', async () => {
  const p = await fullSet();
  const main0 = p.bareGit('rev-parse', 'refs/heads/main');
  // What the host holds isn't what you sign: published before, put right in the work tree, then signed while the host is away.
  const research = read('examples/research.md');
  writeFileSync(p.at('research.md'), research.replace(/^# .*$/m, (l) => `${l}, changed`));
  writeFileSync(p.at('later.md'), research.replace('id: ', 'id: later-'));
  await p.publish();
  writeFileSync(p.at('research.md'), research);
  execFileSync('/bin/rm', [p.at('later.md')]);
  const signed = await p.approveEpic(() => { throw new Error('the host is away'); });
  assert.match(signed.out, /^published: not yet: the host is away; your approval stands/m);
  let gaps = (await refused(() => p.merge(), 'docs-gaps')).gaps.map((g) => `${g.path}: ${g.gap}`);
  assert.ok(gaps.includes(`${D}/research.md: changed after you signed it with the ticket set`), gaps.join('\n'));
  assert.ok(gaps.includes(`${D}/later.md: not signed: your approval of the ticket set doesn't cover it`), gaps.join('\n'));
  // The same two at publish: nothing leaves.
  const host0 = p.bareGit('rev-parse', 'refs/heads/docs/due-dates');
  writeFileSync(p.at('research.md'), `${research}\n`);
  writeFileSync(p.at('later.md'), research);
  const err = await refused(() => p.publish(), 'set-not-approved');
  assert.deepEqual(err.gaps.map((g) => g.path).sort(), [`${D}/later.md`, `${D}/research.md`]);
  assert.equal(p.bareGit('rev-parse', 'refs/heads/docs/due-dates'), host0);
  // A new signature covers them as they are now.
  execFileSync('/bin/rm', [p.at('later.md')]);
  p.host.write((s) => { s.ci = [{ name: 'docs-ci', status: 'in_progress', conclusion: null }]; });
  const again = await p.approveEpic();
  assert.match(again.out, /^merged: not yet: its checks are still running/m, `${again.out}\n${again.err}`);
  // Outside the folder: refused at publish, and at the merge of a head MIRAI's own record names.
  const kept = p.git('rev-parse', 'refs/heads/docs/due-dates');
  const sneaked = commitOnBranch(p, 'docs/due-dates', '.mirai/config.toml', 'x\n');
  assert.match((await refused(() => p.publish(), 'not-docs-only')).message, /outside docs\/mirai\/due-dates\/: \.mirai\/config\.toml/);
  p.git('push', '-q', p.bare, `${sneaked}:refs/heads/docs/due-dates`);
  const last = readJournal(p.store).events.filter((e) => e.type === 'docs_published').at(-1);
  appendEvent(p.store, { type: 'docs_published', by: 'script', item: 'due-dates', branch: last.branch, head: sneaked, number: last.number, files: last.files });
  assert.match((await refused(() => p.merge(), 'not-docs-only')).message, /\.mirai\/config\.toml; nothing was merged/);
  p.git('update-ref', 'refs/heads/docs/due-dates', kept);
  assert.equal(p.bareGit('rev-parse', 'refs/heads/main'), main0);
});

// F368: the merge's lint asks the head's tree for what a document links to.
const linking = (p, links) => writeFileSync(p.at('prd.md'), `${PRD_READY.trimEnd()}\n\n${links}\n`);
const onMain = (p, files) => {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(join(p.root, rel, '..'), { recursive: true });
    writeFileSync(join(p.root, rel), text);
    p.git('add', rel);
  }
  p.git('commit', '-qm', 'more');
  p.git('push', '-q', p.bare, 'main');
};

test('F368: a second initiative that links to a merged first one, to code and to the README goes from approval to merge', async () => {
  const p = project('github');
  onMain(p, { 'docs/mirai/older/prd.md': '# Older\n\n## Goals\n\nFaster.\n', 'src/app.js': '// a\n' });
  symlinkSync('README.md', join(p.root, 'RULES.md'));
  p.git('add', 'RULES.md');
  p.git('commit', '-qm', 'a link');
  p.git('push', '-q', p.bare, 'main');
  linking(p, 'After [the older one](../older/prd.md#goals), [its folder](../older), [the code](../../../src/app.js), [the readme](../../../README.md#r) and [the rules](../../../RULES.md).');
  await p.approvePrd();
  const ok = await p.approveEpic();
  assert.match(ok.out, /^merged: https:\/\/github\.com\/acme\/app\/pull\/1 at /m, `${ok.out}\n${ok.err}`);
  assert.match(p.bareGit('show', `main:${D}/prd.md`), /older\/prd\.md#goals/);
});

test('F368: a link to another initiative that is not merged yet: a note at the PRD\'s approval, a refusal at the set\'s and at the merge; merged, the set is approved with the PRD untouched', async () => {
  const p = project('github');
  mkdirSync(join(p.root, 'docs/mirai/older'), { recursive: true });
  writeFileSync(join(p.root, 'docs/mirai/older/prd.md'), '# Older\n');
  await p.approvePrd();
  // The PRD's own approval refuses a file that is nowhere, and one that's no other initiative's.
  writeFileSync(join(p.root, 'notes.md'), '# n\n');
  linking(p, 'After [the older one](../older/hld.md) and [notes](../../../notes.md).');
  await passReader({ root: p.root, env: p.env }, `${D}/prd.md`);
  veraBefore(['approve', 'due-dates-prd', '--file', `${D}/prd.md`], { root: p.root, env: p.env });
  const early = await p.run(['approve', 'due-dates-prd', '--file', `${D}/prd.md`], ['a', 'due-dates-prd']);
  assert.notEqual(early.code, EXIT.OK);
  assert.equal(early.err.match(/due-dates\/prd\.md:\d+: a link points to a file that won't be on main after the merge/g)?.length, 2);
  linking(p, 'After [the older one](../older/prd.md).');
  const noted = (await p.approvePrd()).out;
  assert.match(noted, /^note: docs\/mirai\/due-dates\/prd\.md:\d+ links to docs\/mirai\/older\/prd\.md, of the initiative older, which isn't merged yet: merge it before the tickets are approved$/m);
  await passReader({ root: p.root, env: p.env }, `${D}/epic-due-dates.md`);
  const approve = () => p.run(['approve', 'SAMPLE-50', '--file', `${D}/epic-due-dates.md`], ['a', 'SAMPLE-50']);
  veraBefore(['approve', 'SAMPLE-50', '--file', `${D}/epic-due-dates.md`], { root: p.root, env: p.env });
  const no = await approve();
  assert.notEqual(no.code, EXIT.OK);
  assert.match(no.err, /due-dates\/prd\.md:\d+: a link points to a file that won't be on main after the merge \(merge the documents of older first \(mirai docs merge older; .*\), or take the link out and approve the PRD again\)/);
  assert.match(no.err, /do what each line above says, then approve again/);
  assert.doesNotMatch(no.err, /run mirai lint/);
  assert.equal(readJournal(p.store).events.some((e) => e.type === 'approval' && e.kind === 'epic'), false);
  // Merged first (after this one's docs branch was made, at the PRD's approval), it is approved and merged.
  onMain(p, { 'docs/mirai/older/prd.md': '# Older\n' });
  const yes = await approve();
  assert.match(yes.out, /^merged: https/m, yes.err);
  // A head whose link leads nowhere, as an older MIRAI published it.
  const q = project('github');
  mkdirSync(join(q.root, 'docs/mirai/older'), { recursive: true });
  writeFileSync(join(q.root, 'docs/mirai/older/prd.md'), '# Older\n');
  linking(q, 'After [the older one](../older/prd.md).');
  await q.publish();
  const { gaps } = await refused(() => q.merge(), 'docs-gaps');
  assert.ok(gaps.some((g) => g.path.startsWith(`${D}/prd.md:`) && /a file that does not exist/.test(g.gap)), JSON.stringify(gaps));
});

// The PRD as it is, signed as an earlier MIRAI let you.
function sign(p) {
  appendEvent(p.store, { type: 'approval', by: 'human', item: 'due-dates-prd', kind: 'prd', path: `${D}/prd.md`, content_hash: contentHash(readFileSync(p.at('prd.md'))), decision: 'accepted', answered_after_s: 1 }, { signer: loadSigner(p.env, p.store) });
}
const tryEpic = async (p) => {
  await passReader({ root: p.root, env: p.env }, `${D}/epic-due-dates.md`);
  veraBefore(['approve', 'SAMPLE-50', '--file', `${D}/epic-due-dates.md`], { root: p.root, env: p.env });
  return p.run(['approve', 'SAMPLE-50', '--file', `${D}/epic-due-dates.md`], ['a', 'SAMPLE-50']);
};

test('F368: a file or heading that main lost after the docs branch was made is refused, before the signature and at the merge, though the docs head still has it', async () => {
  const older = 'docs/mirai/older/prd.md';
  for (const [link, change, why] of [
    ['../older/prd.md', (p) => { p.git('rm', '-q', older); p.git('commit', '-qm', 'gone'); p.git('push', '-q', p.bare, 'main'); }, /a link points to a file that/],
    ['../older/prd.md#goals', (p) => onMain(p, { [older]: '# Older\n\n## Aims\n' }), /no heading with the anchor #goals/],
  ]) {
    const make = async () => {
      const p = project('github');
      onMain(p, { [older]: '# Older\n\n## Goals\n' });
      linking(p, `See [it](${link}).`);
      await p.approvePrd();
      return p;
    };
    const p = await make();
    change(p);
    const no = await tryEpic(p);
    assert.notEqual(no.code, EXIT.OK);
    assert.match(no.err, why);
    // Signed before main changed; the merge was waiting for the host's checks.
    const q = await make();
    q.host.write((s) => { s.ci = [{ name: 'docs-ci', status: 'in_progress', conclusion: null }]; });
    assert.match((await q.approveEpic()).out, /^merged: not yet: its checks are still running/m);
    change(q);
    q.host.write((s) => { s.ci = []; });
    const { gaps } = await refused(() => q.merge(), 'docs-gaps');
    assert.deepEqual([gaps.length, why.test(gaps[0].gap)], [1, true], JSON.stringify(gaps));
  }
});

test('F368: a file a teammate deleted on the host, not fetched here: the merge fetches the branch itself and refuses; it says git fetch only when it can\'t', async () => {
  const p = project('github');
  onMain(p, { 'docs/mirai/older/prd.md': '# Older\n' });
  linking(p, 'See [it](../older/prd.md).');
  await p.approvePrd();
  const mate = join(tempDir('mate'), 'c');
  execFileSync('/usr/bin/git', ['clone', '-q', p.bare, mate]);
  const g = (...a) => execFileSync('/usr/bin/git', ['-C', mate, '-c', 'user.name=m', '-c', 'user.email=m@example.com', ...a]);
  g('rm', '-q', 'docs/mirai/older/prd.md');
  g('commit', '-qm', 'gone');
  g('push', '-q', 'origin', 'main');
  const away = (a) => Object.defineProperties({ ...p.hostOf(a) }, { pushUrl: { value: join(tempDir('gone'), 'none.git') }, ca: { value: null } });
  await p.approveEpic(away);
  await refused(() => docsMerge({ cwd: p.root, env: p.env, initiative: 'due-dates', hostOf: away }), 'fetch-first');
  const { gaps } = await refused(() => p.merge(), 'docs-gaps');
  assert.deepEqual(gaps.map((x) => /a link points to a file that does not exist/.test(x.gap)), [true], JSON.stringify(gaps));
});

test('F368: a teammate pushed to the integration branch, not fetched here: the set\'s approval still publishes and merges its documents', async () => {
  const p = project('github');
  await p.approvePrd();
  const mate = join(tempDir('mate'), 'c');
  execFileSync('/usr/bin/git', ['clone', '-q', p.bare, mate]);
  const g = (...a) => execFileSync('/usr/bin/git', ['-C', mate, '-c', 'user.name=m', '-c', 'user.email=m@example.com', ...a]);
  g('commit', '-q', '--allow-empty', '-m', 'theirs');
  g('push', '-q', 'origin', 'main');
  assert.match((await p.approveEpic()).out, /^merged: /m);
});

test('F368: a link to another initiative\'s unmerged ADR, or to a context file nobody signed for this one, is refused before the signature; this initiative\'s own ADR goes along', async () => {
  const adr = (id, initiative) => read('examples/adr.md').replaceAll('ADR-0001', id).replace(/^initiative:.*$/m, `initiative: ${initiative}`);
  for (const [path, text, ok] of [['docs/decisions/ADR-0007-other.md', adr('ADR-0007', 'older'), false], ['.mirai/context/business.md', '# B\n', false], ['docs/decisions/ADR-0001-reminder-queue.md', adr('ADR-0001', 'due-dates'), true]]) {
    const p = project('github');
    mkdirSync(join(p.root, path, '..'), { recursive: true });
    writeFileSync(join(p.root, path), text);
    linking(p, `See [it](../../../${path}).`);
    sign(p);
    const r = await tryEpic(p);
    if (ok) assert.doesNotMatch(r.err, /a link points to/);
    else assert.match(r.err, /due-dates\/prd\.md:\d+: a link points to a file that won't be on main after the merge/, path);
    assert.equal(readJournal(p.store).events.some((e) => e.type === 'approval' && e.kind === 'epic'), ok, r.err);
  }
});

test('F368: the planner\'s own check names a link that leads nowhere, yours in the PRD and hers in the epic, and not one that waits for another initiative', async () => {
  const p = project('github');
  mkdirSync(join(p.root, 'docs/mirai/older'), { recursive: true });
  writeFileSync(join(p.root, 'docs/mirai/older/prd.md'), '# Older\n');
  writeFileSync(join(p.root, 'notes.md'), '# n\n');
  linking(p, 'See [it](../older/prd.md).\n\nAnd [n](../../../notes.md).');
  writeFileSync(p.at('epic-due-dates.md'), `${EPIC.trimEnd()}\n\nSee [it](../older/prd.md).\n\nAnd [n](../../../notes.md).\n`);
  const config = trustedConfig(snapshot({ cwd: p.root, env: p.env }));
  const conn = openDocsStore({ store: p.store, config });
  const found = setProblems({ path: `${D}/epic-due-dates.md`, store: p.store, registry: loadRegistry(REGISTRY_DIR), config, project: projectOf(config), base: conn.base, conn, now: () => new Date() }).filter((x) => /after the merge/.test(x.reason));
  assert.deepEqual(found.map((x) => [x.file, Boolean(x.yours)]), [[`${D}/epic-due-dates.md`, false], [`${D}/prd.md`, true]]);
});

// ---- 58j: journeys.md and business.md go along (Jet's narrow permission, 24 December 2026) ------------
const J = '.mirai/context/journeys.md';
const B = '.mirai/context/business.md';
// Both files on the integration branch, journeys.md changed and signed with this initiative's epic, and
// business.md with its proposal; the documents not signed yet.
function withContext() {
  const p = project('github');
  mkdirSync(join(p.root, '.mirai/context'), { recursive: true });
  const put = (rel, text) => writeFileSync(join(p.root, rel), text);
  put(J, 'journeys v1\n');
  put(B, 'business v1\n');
  p.git('add', '.mirai/context');
  p.git('commit', '-qm', 'the context files');
  p.git('push', '-q', p.bare, 'main');
  const sign = (path, text, proposal = `${D}/${path === J ? 'epic-due-dates' : 'business-change'}.md`) => appendEvent(p.store, { type: 'approval', by: 'human', item: 'x', kind: 'context', file_type: path === J ? 'journeys' : 'business', path, content_hash: contentHash(Buffer.from(text)), ...(proposal ? { proposal } : {}), decision: 'accepted', answered_after_s: 1 }, { signer: loadSigner(p.env, p.store) });
  const onHost = (rel, ref = 'refs/heads/docs/due-dates') => p.bareGit('show', `${ref}:${rel}`);
  return { ...p, put, sign, onHost };
}
// The docs branch and MIRAI's own record moved to a commit that holds `path` as `text` (or as a link),
// as if a publish without its check had made it: the merge's check has to stand alone.
function forced(p, path, text, mode = '100644') {
  const index = join(tempDir('index'), 'index');
  const g = (args, input) => execFileSync('/usr/bin/git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], { cwd: p.root, env: { PATH: '/usr/bin:/bin', HOME: p.home, GIT_INDEX_FILE: index, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }, input }).toString().trim();
  const last = readJournal(p.store).events.filter((e) => e.type === 'docs_published').at(-1);
  g(['read-tree', last.head]);
  g(['update-index', '--add', '--cacheinfo', `${mode},${g(['hash-object', '-w', '--stdin'], text)},${path}`]);
  const head = g(['commit-tree', g(['write-tree']), '-p', last.head, '-m', 'x']);
  g(['push', '-q', '--force', p.bare, `${head}:refs/heads/docs/due-dates`]);
  appendEvent(p.store, { type: 'docs_published', by: 'script', item: 'due-dates', branch: last.branch, head, number: last.number, files: last.files });
}

test('58j: journeys.md and business.md, signed with this initiative and unchanged, are published and merged with its documents', async () => {
  const p = withContext();
  p.put(J, 'journeys v2\n');
  p.put(B, 'business v2\n');
  p.sign(J, 'journeys v2\n');
  p.sign(B, 'business v2\n');
  await p.approvePrd();
  assert.equal(p.onHost(J), 'journeys v2');
  assert.match(p.host.read().prs[0].body, /\| `\.mirai\/context\/journeys\.md` \| context \| — \| approved \|/);
  const ok = await p.approveEpic();
  assert.match(ok.out, /^merged: https:/m, `${ok.out}\n${ok.err}`);
  assert.deepEqual([p.onHost(J, 'main'), p.onHost(B, 'main')], ['journeys v2', 'business v2']);
  assert.ok(p.bareGit('diff', '--name-only', 'main^1', 'main').split('\n').every((n) => n.startsWith(`${D}/`) || [J, B].includes(n)));
});

test('58j: at publish: not signed, signed for another initiative, changed since, another spelling, a link, and a file the integration branch changed: none leaves', async () => {
  const p = withContext();
  const none = async () => assert.throws(() => p.bareGit('rev-parse', '--verify', '-q', 'refs/heads/docs/due-dates'));
  p.put(J, 'journeys v2\n');
  // Not signed, or signed by itself or for another initiative: it stays here, and the documents go without it.
  p.sign(J, 'journeys v2\n', null);
  p.sign(J, 'journeys v2\n', 'docs/mirai/other/epic-other.md');
  await p.publish();
  assert.equal(p.onHost(J), 'journeys v1');
  p.git('update-ref', '-d', 'refs/heads/docs/due-dates');
  p.bareGit('update-ref', '-d', 'refs/heads/docs/due-dates');
  p.sign(J, 'journeys v2\n');
  const stops = async (why) => {
    const err = await refused(() => p.publish(), 'context-not-approved');
    assert.match(err.message, why);
    await none();
  };
  p.put(J, 'journeys v3\n');
  await stops(/journeys\.md can't go with these documents: it isn't the regular file you signed: it changed since; nothing was pushed/);
  const at = join(p.root, J);
  execFileSync('/bin/rm', [at]);
  p.put('elsewhere.md', 'journeys v2\n');
  symlinkSync(join(p.root, 'elsewhere.md'), at);
  await stops(/it isn't the regular file you signed; nothing/);
  execFileSync('/bin/rm', [at]);
  p.put('.mirai/context/JOURNEYS.md', 'journeys v2\n');
  await stops(/it isn't the regular file you signed; nothing/);
  execFileSync('/bin/rm', [join(p.root, '.mirai/context/JOURNEYS.md')]);
  p.put(J, 'journeys v2\n');
  // Someone changed it on the integration branch since this checkout started.
  p.git('push', '-q', p.bare, `${commitOnBranch(p, 'main', J, 'journeys by a teammate\n')}:refs/heads/main`);
  p.git('update-ref', 'refs/heads/main', p.git('rev-parse', 'main^'));
  await stops(/the integration branch changed it since your checkout started; nothing was pushed/);
  assert.equal(p.onHost(J, 'main'), 'journeys by a teammate');
});

test('58j: at the merge, on the commit that gets merged: the same limits stand alone; a neighbour is refused, also beside a signed file', async () => {
  const p = withContext();
  await p.approvePrd();
  p.host.write((s) => { s.ci = [{ name: 'docs-ci', status: 'in_progress', conclusion: null }]; });
  await p.approveEpic();
  p.host.write((s) => { s.ci = []; });
  const main0 = p.bareGit('rev-parse', 'main');
  const reset = readJournal(p.store).events.filter((e) => e.type === 'docs_published').at(-1);
  const stops = async (code, why) => {
    assert.match((await refused(() => p.merge(), code)).message, why);
    assert.equal(p.bareGit('rev-parse', 'main'), main0, 'nothing was merged');
    appendEvent(p.store, { type: 'docs_published', by: 'script', item: 'due-dates', branch: reset.branch, head: reset.head, number: reset.number, files: reset.files });
  };
  const unsigned = /no approval you signed names a document of this initiative as its source/;
  forced(p, J, 'journeys v2\n');
  await stops('context-not-approved', unsigned);
  p.sign(J, 'journeys v2\n', 'docs/mirai/other/epic-other.md');
  forced(p, J, 'journeys v2\n');
  await stops('context-not-approved', unsigned);
  p.sign(J, 'journeys v2\n');
  forced(p, J, 'journeys v3\n');
  await stops('context-not-approved', /the request doesn't hold the regular file you signed/);
  // A link whose text has the signed hash is still a link.
  forced(p, J, 'journeys v2\n', '120000');
  await stops('context-not-approved', /the request doesn't hold the regular file you signed/);
  for (const near of ['.mirai/context/JOURNEYS.md', '.mirai/context/feature-map.md', '.mirai/context/journeys.md.bak', '.mirai/config.toml']) {
    forced(p, J, 'journeys v2\n');
    forced(p, near, 'journeys v2\n');
    await stops('not-docs-only', new RegExp(`outside docs/mirai/due-dates/: ${near.replaceAll('.', '\\.')}; nothing was merged`));
  }
  // The integration branch changed it after the publish: never written over.
  forced(p, J, 'journeys v2\n');
  const theirs = commitOnBranch(p, 'main', J, 'journeys by a teammate\n');
  p.git('push', '-q', p.bare, `${theirs}:refs/heads/main`);
  const err = await refused(() => p.merge(), 'context-not-approved');
  assert.match(err.message, /the integration branch changed it meanwhile; nothing was overwritten/);
  assert.equal(p.onHost(J, 'main'), 'journeys by a teammate');
});

test('58j: after the merge: your checkout is clean and pulls; a file you touched meanwhile stays; one the host combined with another change stops the next start', async () => {
  const text = (top, end) => `${top}\n${'a line\n'.repeat(12)}${end}\n`;
  const make = async ({ fresh = false } = {}) => {
    const p = withContext();
    if (fresh) p.git('rm', '-q', J);
    else p.put(J, text('top', 'end'));
    p.git('add', '-A', '.mirai', 'docs');
    p.git('commit', '-qm', 'journeys, and the documents as the writers commit them');
    p.git('push', '-q', p.bare, 'main~0:refs/heads/main');
    p.git('update-ref', 'refs/remotes/origin/main', 'main');
    await p.approvePrd();
    p.put(J, text('top', 'end, and J-3'));
    p.sign(J, text('top', 'end, and J-3'));
    return p;
  };
  const pull = (p) => p.git('pull', '-q', '--ff-only', p.bare, 'main');
  for (const fresh of [false, true]) {
    // On a branch of your own: the change goes back, and the next pull brings it.
    const p = await make({ fresh });
    p.git('switch', '-q', '-c', 'due-dates');
    const ok = await p.approveEpic();
    assert.match(ok.out, /^merged: https:/m, ok.out);
    assert.match(ok.out, /^note: \.mirai\/context\/journeys\.md is on main as you signed it; your checkout has it with your next pull$/m);
    assert.equal(p.git('status', '--porcelain'), '');
    pull(p);
    assert.equal(readFileSync(join(p.root, J), 'utf8'), text('top', 'end, and J-3'));
  }
  // On the integration branch: it goes forward by itself.
  const m = await make();
  await m.approveEpic();
  assert.equal(m.git('status', '--porcelain'), '');
  assert.equal(m.git('rev-parse', 'HEAD'), m.bareGit('rev-parse', 'main'));
  // Touched between the approval and the merge: not MIRAI's to put back.
  const t = await make();
  t.git('switch', '-q', '-c', 'due-dates');
  t.host.write((s) => { s.ci = [{ name: 'docs-ci', status: 'in_progress', conclusion: null }]; });
  await t.approveEpic();
  t.host.write((s) => { s.ci = []; });
  t.put(J, 'mine\n');
  const r = await t.run(['docs', 'merge', 'due-dates']);
  assert.match(r.out, /note: \.mirai\/context\/journeys\.md in your checkout isn't as MIRAI wrote it any more, so it's left as it is/, r.err);
  assert.equal(readFileSync(join(t.root, J), 'utf8'), 'mine\n');
  // A change to another part of the file in the seconds between MIRAI's check and the host's merge.
  const c = await make();
  c.git('switch', '-q', '-c', 'due-dates');
  const racing = (a) => {
    const h = c.hostOf(a);
    return Object.defineProperties({ ...h, mergeMr: (...x) => {
      c.git('push', '-q', c.bare, `${commitOnBranch(c, 'main', J, text('top, by a teammate', 'end'))}:refs/heads/main`);
      return h.mergeMr(...x);
    } }, { ca: { get: () => h.ca } });
  };
  const raced = await c.approveEpic(racing);
  assert.equal(c.onHost(J, 'main'), text('top, by a teammate', 'end, and J-3').trim(), 'the host combined them');
  assert.match(raced.out, /^note: \.mirai\/context\/journeys\.md on the integration branch isn't the text you signed: it went in as [0-9a-f]{12}, and the merge [0-9a-f]{12} combined it with another change\. No run starts until that's settled/m);
  c.git('fetch', '-q', c.bare, '+main:refs/heads/main');
  const land = () => landLoneTicket({ cwd: c.root, env: c.env, ticket: 'SAMPLE-51' });
  const err = await refused(land, 'context-not-approved');
  assert.match(err.message, /; nothing was started$/);
  assert.match(err.hint, /mirai approve --file \.mirai\/context\/journeys\.md/);
  // Read and approved as it is: the runs go on.
  c.sign(J, text('top, by a teammate', 'end, and J-3'), null);
  assert.deepEqual(await land(), []);
});
