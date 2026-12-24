// prep.mjs [--dry-run]
//   A fresh probe home for the proof (~/.mirai-probes-u58j-*): R7's prep with kind u58j, the sample app
//   at its pin, MIRAI from this checkout, the older rehearsals' documents taken out, and the usage caps
//   of this home. Nothing is planted: no frozen route, no stand-in host, no missing command. No launch, no
//   token, nothing pushed. Its last line is the home.
//   It refuses when MIRAI's own code knows the subject, or a 58j home or branch is there already.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLAUDE, KIND, SAMPLE_SSH, U58J_BRANCH, WT, ownerFile, ownerHashes } from './config.mjs';
import { HOME_PREFIX, PIN } from '../rehearsal-r7/config.mjs';
import { withUsage } from '../rehearsal58i/seed.mjs';

export const USAGE = Object.freeze({ reserve: 25, night_max: 60, week_max: 70 });
export function knowsSubject(root = WT, words = new RegExp(ownerFile('subject.txt').trim(), 'i')) {
  const out = [];
  const walk = (dir) => { for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|md|toml|json)$/.test(n) && words.test(readFileSync(p, 'utf8'))) out.push(p.slice(root.length + 1)); } };
  for (const d of ['src', 'registry', 'docs', 'test', 'implementation']) walk(join(root, d));
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const home = process.env.HOME;
  const heads = spawnSync('/usr/bin/git', ['ls-remote', SAMPLE_SSH, 'refs/heads/r58j*', 'refs/heads/r58j-*/*', 'refs/heads/r58j/*', 'refs/heads/main'], { encoding: 'utf8' });
  const ours = heads.stdout.split('\n').filter((l) => /refs\/heads\/r58j/.test(l));
  ownerHashes();
  const known = knowsSubject();
  const homes = readdirSync(home).filter((n) => n.startsWith(HOME_PREFIX[KIND]));
  const dirty = spawnSync('/usr/bin/git', ['status', '--porcelain'], { cwd: WT, encoding: 'utf8' }).stdout.trim();
  const rows = [
    [existsSync(join(home, '.local/share/claude/versions', CLAUDE)), `Claude Code ${CLAUDE} is installed`],
    [existsSync(join(home, '.docker/run/docker.sock')), 'Docker is there'],
    [heads.status === 0, 'the sample app can be read'],
    [heads.status === 0 && !ours.length, `no r58j branch on GitHub${ours.length ? `: ${ours.join(' ')}` : ''}`],
    [!homes.length, `no 58j home yet${homes.length ? `: ${homes.join(', ')}` : ''}`],
    [!known.length, `MIRAI's code, templates and guide don't know the subject${known.length ? `: ${known.join(', ')}` : ''}`],
    [!dirty, 'this checkout has no uncommitted changes'],
  ];
  for (const [ok, what] of rows) console.log(`${ok ? 'ok ' : 'NOT'} ${what}`);
  const ok = rows.every((r) => r[0]);
  if (process.argv.includes('--dry-run')) { console.log(`pin ${PIN}; the branch would be ${U58J_BRANCH}`); process.exitCode = ok ? 0 : 1; }
  else {
    if (!ok) throw new Error('not prepared: see the lines marked NOT');
    const r = spawnSync(process.execPath, [join(WT, 'test/probes/rehearsal-r7/prep.mjs'), '--kind', KIND, '--claude', CLAUDE], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (r.status !== 0) throw new Error(`prep failed: ${r.stdout.slice(-1500)}`);
    const work = r.stdout.trim().split('\n').at(-1);
    const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
    const genv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
    const git = (...a) => { const x = spawnSync('/usr/bin/git', a, { cwd: join(work, 'repo'), env: genv, encoding: 'utf8' }); if (x.status !== 0) throw new Error(`git ${a.join(' ')}: ${x.stderr}`); };
    git('rm', '-rq', 'docs/mirai');
    git('commit', '-qm', 'the documents of finished work taken out');
    const cfg = join(env.HOME, '.config', 'mirai', 'config.toml');
    writeFileSync(cfg, withUsage(readFileSync(cfg, 'utf8'), USAGE), { mode: 0o600 });
    console.log(work);
  }
}
