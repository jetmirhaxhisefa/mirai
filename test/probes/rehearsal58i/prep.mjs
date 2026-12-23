// prep.mjs [--dry-run] [--claude <version>]
//
// The 58i probe home: R7's prep with `--kind u58i` (~/.mirai-probes-u58i-XXXXXX; the pinned sample app,
// MIRAI from this checkout, the probe's developer and machine keys, prep's context and conventions,
// the integration branch r58i/integration with ticket branches r58i-feature/… and the epic branch
// r58i-epic/SAMPLE-E60, `mirai init --refresh` in a pty). No launch, no token, nothing pushed. Its
// last line is the home's path.
//
// --dry-run: checks what prep needs and prints the command, without making a home: the pinned
// Claude Code installed, Docker's socket, the sample app reachable read-only at the pin (GitHub over
// your SSH agent), no 58i branch on GitHub yet, and whether a 58i home exists already.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { SAMPLE_SSH, U58I_BRANCH, U58I_BRANCHES, WT } from './config.mjs';

const R7 = join(WT, 'test', 'probes', 'rehearsal-r7');

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const { CLAUDE_VERSION, HOME_PREFIX, PIN } = await import(join(R7, 'config.mjs'));
  const claude = args.includes('--claude') ? args[args.indexOf('--claude') + 1] : CLAUDE_VERSION;
  const cmd = [process.execPath, join(R7, 'prep.mjs'), '--kind', 'u58i', ...(args.includes('--claude') ? ['--claude', claude] : [])];
  if (args.includes('--dry-run')) {
    const home = process.env.HOME;
    const row = (ok, what) => console.log(`${ok ? 'ok  ' : 'NOT '} ${what}`);
    row(existsSync(join(home, '.local', 'share', 'claude', 'versions', claude)), `Claude Code ${claude} installed (${join(home, '.local', 'share', 'claude', 'versions', claude)})`);
    row(existsSync(join(home, '.docker', 'run', 'docker.sock')), 'Docker\'s socket (~/.docker/run/docker.sock)');
    const heads = spawnSync('/usr/bin/git', ['ls-remote', SAMPLE_SSH, 'refs/heads/main', `refs/heads/${U58I_BRANCH}`, 'refs/heads/r58i-*'], { encoding: 'utf8' });
    row(heads.status === 0, `the sample app reachable read-only (${SAMPLE_SSH})${heads.status === 0 ? '' : `: ${String(heads.stderr).trim().slice(0, 200)}`}`);
    const r58i = String(heads.stdout ?? '').split('\n').filter((l) => /refs\/heads\/r58i/.test(l));
    row(heads.status === 0 && r58i.length === 0, `no 58i branch on GitHub yet${r58i.length ? `: ${r58i.map((l) => l.split('\t')[1]).join(', ')} (publish refuses an existing ${U58I_BRANCH})` : ''}`);
    const homes = readdirSync(home).filter((n) => n.startsWith(HOME_PREFIX.u58i));
    row(homes.length === 0, `no 58i home yet${homes.length ? `: ${homes.join(', ')}` : ''}`);
    console.log(`pin ${PIN.slice(0, 12)}; branches: integration ${U58I_BRANCH}, ${Object.entries(U58I_BRANCHES).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    console.log(`would run: caffeinate -i ${cmd.map((a) => a.replace(process.execPath, 'node')).join(' ')}`);
  } else {
    const r = spawnSync('/usr/bin/caffeinate', ['-i', ...cmd], { stdio: 'inherit' });
    process.exitCode = r.status ?? 1;
  }
}
