// prep.mjs [--trial] [--dry-run]
//   A fresh probe home for the proof (~/.mirai-probes-u58j-*), or with --trial for its short trial
//   (~/.mirai-probes-u58t-*): R7's prep with that kind, the sample app
//   at its pin, MIRAI from this checkout, the older rehearsals' documents taken out, and the usage caps
//   of this home. Nothing is planted: no frozen route, no stand-in host, no missing command. No launch, no
//   token, nothing pushed. Its last line is the home.
//   It refuses when MIRAI's own code knows the subject, or a 58j home or branch is there already.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLAUDE, SAMPLE_SSH, WT, mode, ownerFile, ownerHashes, useMode } from './config.mjs';
import { HOME_PREFIX, PIN, claudeBinary } from '../rehearsal-r7/config.mjs';
import { withUsage } from '../rehearsal58i/seed.mjs';

export const USAGE = Object.freeze({ reserve: 25, night_max: 60, week_max: 70 });
// Size limits for an epic of 19 tickets (2026-12-31): the default PRD cap (5,000 words) and 5 L tickets were nearly used up
// by the trials' 6 tickets, and over a cap the PRD must be split. The project's setting, not MIRAI's code.
export const DOC_LIMITS = Object.freeze({ prd_full_words: 10000, epic_tickets: 24, epic_l_tickets: 8 });
export function withDocLimits(text, limits = DOC_LIMITS) {
  if (/^\[docs\.limits\]/m.test(text)) throw new Error('the project already sets [docs.limits]');
  return `${text.trimEnd()}\n\n[docs.limits]\n${Object.entries(limits).map(([k, v]) => `${k} = ${v}\n`).join('')}`;
}
export function knowsSubject(root = WT, words = new RegExp(ownerFile('subject.txt').trim(), 'i')) {
  const out = [];
  const walk = (dir) => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|md|toml|json)$/.test(n) && words.test(readFileSync(p, 'utf8'))) out.push(p.slice(root.length + 1)); } };
  for (const d of ['src', 'registry', 'docs', 'test', 'implementation']) walk(join(root, d));
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const m = useMode(process.argv.includes('--trial') ? 'u58t' : 'u58j');
  const home = process.env.HOME;
  const heads = spawnSync('/usr/bin/git', ['ls-remote', SAMPLE_SSH, `refs/heads/${m.refs}*`, `refs/heads/${m.refs}-*/*`, `refs/heads/${m.refs}/*`, 'refs/heads/main'], { encoding: 'utf8' });
  const ours = heads.stdout.split('\n').filter((l) => l.includes(`refs/heads/${m.refs}`));
  ownerHashes();
  const known = m.secret ? knowsSubject() : []; // the trial's idea is open
  const homes = readdirSync(home).filter((n) => n.startsWith(HOME_PREFIX[m.kind]));
  const dirty = spawnSync('/usr/bin/git', ['status', '--porcelain'], { cwd: WT, encoding: 'utf8' }).stdout.trim();
  const rows = [
    [claudeBinary(CLAUDE, home) !== null, `Claude Code ${CLAUDE} is there`],
    [existsSync(join(home, '.docker/run/docker.sock')), 'Docker is there'],
    [heads.status === 0, 'the sample app can be read'],
    [heads.status === 0 && !ours.length, `no ${m.refs} branch on GitHub${ours.length ? `: ${ours.join(' ')}` : ''}`],
    [!homes.length, `no ${m.name} home yet${homes.length ? `: ${homes.join(', ')}` : ''}`],
    [!known.length, `MIRAI's code, templates and guide don't know the subject${known.length ? `: ${known.join(', ')}` : ''}`],
    [!dirty, 'this checkout has no uncommitted changes'],
  ];
  for (const [ok, what] of rows) console.log(`${ok ? 'ok ' : 'NOT'} ${what}`);
  const ok = rows.every((r) => r[0]);
  if (process.argv.includes('--dry-run')) { console.log(`pin ${PIN}; the ${mode().name}'s branch would be ${m.branch}`); process.exitCode = ok ? 0 : 1; }
  else {
    if (!ok) throw new Error('not prepared: see the lines marked NOT');
    const r = spawnSync(process.execPath, [join(WT, 'test/probes/rehearsal-r7/prep.mjs'), '--kind', m.kind, '--claude', CLAUDE], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (r.status !== 0) throw new Error(`prep failed: ${r.stdout.slice(-1500)}`);
    const work = r.stdout.trim().split('\n').at(-1);
    const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
    const genv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...a) => { const x = spawnSync('/usr/bin/git', a, { cwd: join(work, 'repo'), env: genv, encoding: 'utf8' }); if (x.status !== 0) throw new Error(`git ${a.join(' ')}: ${x.stderr}`); };
    git('rm', '-rq', 'docs/mirai');
    // The trial's project has no journeys.md, so the last approval has to make it (58j).
    if (m.name === 'trial') git('rm', '-q', '.mirai/context/journeys.md');
    git('commit', '-qm', 'the documents of finished work taken out');
    const project = join(work, 'repo', '.mirai', 'config.toml');
    writeFileSync(project, withDocLimits(readFileSync(project, 'utf8')));
    git('commit', '-qam', 'size limits for an epic of about 19 tickets');
    const cfg = join(env.HOME, '.config', 'mirai', 'config.toml');
    writeFileSync(cfg, withUsage(readFileSync(cfg, 'utf8'), USAGE), { mode: 0o600 });
    console.log(work);
  }
}
