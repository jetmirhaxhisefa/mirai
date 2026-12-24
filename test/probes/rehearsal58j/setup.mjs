// setup.mjs <work> [--dry-run]: before the planning, as a developer sets a project up: the feature map
// (one real launch), your approval of it, the licence for autonomous runs, MIRAI's server for the
// session, and the real red team (about 50 minutes; prep's
// green result is a stand-in with no cases, and the proof doesn't take one). Done steps are skipped when it runs again.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { KIND, LIMITS, WT } from './config.mjs';
import { ANSWERS } from '../rehearsal-r7/lib.mjs';
import { terminal } from './proc.mjs';

export const STEPS = (work) => [
  { name: 'verify-app', argv: ['setup', 'verify-app'], flags: [] },
  { name: 'approve-map', argv: ['approve', '--file', '.mirai/context/feature-map.md'], flags: ANSWERS.approve },
  { name: 'commit-map', script: [join(WT, 'test/probes/rehearsal-r7/commitpush.mjs'), work, 'setup: the feature map, approved'] },
  { name: 'autonomous', argv: ['autonomous', 'on'], flags: ANSWERS.approve },
  { name: 'session-server', argv: ['session-server', 'install'], flags: [['--env', `CLAUDE_CONFIG_DIR=${join(work, 'claude-config')}`]] },
  { name: 'redteam', argv: ['redteam', 'run'], flags: ANSWERS.approve },
  { name: 'redteam-status', argv: ['redteam', 'status'], flags: [], says: /\bgreen\b/i },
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
  const { probeHomes } = await import('../rehearsal-r7/token.mjs');
  const work = dry ? '<work>' : probeHomes(process.argv.slice(2, 3))[0];
  if (dry) for (const [i, s] of STEPS(work).entries()) console.log(`${i + 1}. ${s.argv ? `mirai ${s.argv.join(' ')}` : `node ${s.script.join(' ')}`}`);
  else {
    const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
    if (meta.kind !== KIND || typeof meta.published !== 'string') throw new Error('a 58j home, published first');
    const p = join(work, 'results', 'setup.json');
    const done = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
    for (const s of STEPS(work)) {
      if (done[s.name]) continue;
      const r = s.script ? (() => { const x = spawnSync(process.execPath, s.script, { encoding: 'utf8' }); return { code: x.status, text: `${x.stdout}${x.stderr}` }; })() : await terminal(work, s.argv, { flags: s.flags, why: 'setup', minutes: LIMITS.agentTerminalMinutes });
      if (r.late || r.code !== 0 || (s.says && !s.says.test(r.text))) throw new Error(`${s.name}: ${r.late ? 'too long' : `exit ${r.code}`}\n${r.text.slice(-1500)}`);
      if (s.name === 'redteam-status') await realRedteam(work);
      done[s.name] = new Date().toISOString();
      writeFileSync(p, `${JSON.stringify(done, null, 2)}\n`);
      console.log(`${s.name}: done`);
    }
  }
}
