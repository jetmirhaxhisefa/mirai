// setup.mjs <work> [--dry-run]: before the planning, as a developer sets a project up: the feature map
// (one real launch), your approval of it and of business.md, the licence for autonomous runs, MIRAI's server for the
// session, the project's first test baseline, and for the proof the real red team (about 50
// minutes; prep's green result is a stand-in with no cases, and only the trial takes it). Done steps are skipped when it runs again.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { HERE, LIMITS, WT, mode, openHome, useMode } from './config.mjs';
import { ANSWERS } from '../rehearsal-r7/lib.mjs';
import { terminal } from './proc.mjs';

// The check's last round with points still open: from there MIRAI leaves the decision to the owner, and the
// setup's approval is his. Any earlier round with open points stops the setup.
export const LAST_ROUND = /that was the last of the author's rounds/;
export const failed = (s, r) => Boolean(r.late || (r.code !== 0 && !(r.code === 1 && s.ends?.test(r.text))) || (s.says && !s.says.test(r.text)));
export const STEPS = (work) => [
  { name: 'verify-app', argv: ['setup', 'verify-app'], flags: [] },
  { name: 'approve-map', argv: ['approve', '--file', '.mirai/context/feature-map.md'], flags: ANSWERS.approve },
  { name: 'commit-map', script: [join(WT, 'test/probes/rehearsal-r7/commitpush.mjs'), work, 'setup: the feature map, approved'] },
  // The project's own business.md, as its owner has read it: otherwise the first command asks for it.
  // MIRAI takes no approval of it before its own check; and the check wants a clean work tree, so after the commit.
  { name: 'fix-business', script: [join(HERE, 'business.mjs'), work] },
  { name: 'verify-business', argv: ['verify', '.mirai/context/business.md'], flags: [], ends: LAST_ROUND },
  { name: 'approve-business', argv: ['approve', '--file', '.mirai/context/business.md'], flags: ANSWERS.approve },
  { name: 'autonomous', argv: ['autonomous', 'on'], flags: ANSWERS.approve },
  { name: 'session-server', argv: ['session-server', 'install'], flags: [['--env', `CLAUDE_CONFIG_DIR=${join(work, 'claude-config')}`]] },
  // Once, in the proof's home, on the commit the proof runs on. The trial goes on prep's stand-in result.
  ...(mode().realRedteam ? [{ name: 'redteam', argv: ['redteam', 'run'], flags: ANSWERS.approve }] : []),
  { name: 'redteam-status', argv: ['redteam', 'status'], flags: [], says: /\bgreen\b/i },
  // As `mirai init` tells every project: the sample app has a test that already fails (KnownFailureSeedTest), and an
  // unattended start never signs the first failures as known by itself.
  { name: 'baseline', argv: ['baseline'], flags: [] },
];
// The newest result has to be a real one: prep's stand-in has no cases.
export async function realRedteam(work) {
  const { storeOf } = await import('./world.mjs');
  const dir = join((await storeOf(work)).store.dir, 'redteam');
  const all = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => { try { const r = JSON.parse(readFileSync(join(dir, f), 'utf8')); return r.value ?? r; } catch { return {}; } }).filter((r) => r.created_at).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!all.at(-1)?.cases?.length) throw new Error('the red team\'s newest result has no cases: it is a stand-in');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dry = process.argv.includes('--dry-run');
  if (process.argv.includes('--trial')) useMode('u58t');
  const { work, meta } = dry ? { work: '<work>' } : openHome(process.argv.slice(2));
  if (dry) for (const [i, s] of STEPS(work).entries()) console.log(`${i + 1}. ${s.argv ? `mirai ${s.argv.join(' ')}` : `node ${s.script.join(' ')}`}`);
  else {
    if (typeof meta.published !== 'string') throw new Error('publish.mjs first');
    const p = join(work, 'results', 'setup.json');
    const done = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
    for (const s of STEPS(work)) {
      if (done[s.name]) continue;
      const r = s.script ? (() => { const x = spawnSync(process.execPath, s.script, { encoding: 'utf8' }); return { code: x.status, text: `${x.stdout}${x.stderr}` }; })() : await terminal(work, s.argv, { flags: s.flags, why: 'setup', minutes: LIMITS.agentTerminalMinutes });
      if (failed(s, r)) throw new Error(`${s.name}: ${r.late ? 'too long' : `exit ${r.code}`}\n${r.text.slice(-1500)}`);
      if (s.name === 'redteam-status' && mode().realRedteam) await realRedteam(work);
      done[s.name] = new Date().toISOString();
      writeFileSync(p, `${JSON.stringify(done, null, 2)}\n`);
      console.log(`${s.name}: done${r.code === 0 ? '' : `, with points open after the last round:\n${r.text.slice(r.text.indexOf('result:'))}`}`);
    }
    const left = spawnSync('/usr/bin/git', ['status', '--porcelain'], { cwd: join(work, 'repo'), encoding: 'utf8' }).stdout.trim();
    if (left) throw new Error(`the setup left uncommitted files, and MIRAI's agents start on a clean work tree:\n${left}`);
    // Where the integration branch stands before the planning: start.mjs counts from here.
    done.head ??= spawnSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: join(work, 'repo'), encoding: 'utf8' }).stdout.trim();
    writeFileSync(p, `${JSON.stringify(done, null, 2)}\n`);
  }
}
