// One whole ticket with real agents, every launch in the container, in a probe home of its own.
//   node ticket.mjs prep            makes the home (the sample app, one approved ticket, a stand-in git
//                                   host on disk: nothing is pushed anywhere) and records the wall checks
//                                   for this image; prints the home's path. No token, no launch.
//   node ticket.mjs run <home>      the owner's step, in his own terminal: copies HIS login token into the
//                                   probe home (it is never printed), runs the ticket, deletes the copy
//                                   whatever happened, and says how it went.
//   node ticket.mjs dry <home>      the same with a made-up token: the API answers 401 at the first
//                                   launch, which shows everything up to the login works.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { clearToken, readToken, writeToken } from '../../src/sign/token.js';
import { FAKE_TOKEN, IMAGE } from './lib.mjs';

const TICKET = 'SAMPLE-181';
const HERE = new URL('.', import.meta.url).pathname;
const P = join(HERE, '..', '..', 'test', 'probes');
const node = (args, o = {}) => {
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'], ...o });
  process.stdout.write(r.stdout ?? '');
  if (r.status !== 0) throw new Error(`${args.slice(0, 2).join(' ')} failed (${r.status})`);
  return r.stdout;
};
const [what, arg] = process.argv.slice(2);

if (what === 'prep') {
  // A helper prints a test summary last, so the path is found by its shape. `prep <home>` goes on with one.
  const work = arg ?? /^\/.*\/\.mirai-probes-box-[A-Za-z0-9]{6}$/m.exec(node([join(P, 'rehearsal-r7', 'prep.mjs'), '--kind', 'box', '--claude', '2.1.353']))[0];
  const file = join(work, 'env.json');
  const env = { ...JSON.parse(readFileSync(file, 'utf8')), MIRAI_SPIKE_CONTAINER: IMAGE };
  writeFileSync(file, JSON.stringify(env));
  node([join(P, 'rehearsal56', 'seed.mjs'), work, 'box']);
  node([join(HERE, 'checks.mjs'), '--record', env.HOME]);
  console.log(work);
} else if (['run', 'dry'].includes(what) && arg) {
  const work = realpathSync(arg);
  if (!/\/\.mirai-probes-box-[A-Za-z0-9]{6}$/.test(work)) throw new Error(`${work} isn't this spike's probe home: nothing copied`);
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const token = what === 'dry' ? FAKE_TOKEN : readToken({ HOME: homedir() });
  if (!token) throw new Error('you have no MIRAI login token (mirai token set)');
  // Ctrl-C or a closed window ends the run, not this script: the copy below is always deleted.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => {});
  writeToken(env, token);
  // run.py takes the environment from env.json. R56_DRY: the harness's own switch for a made-up token.
  const envFile = join(work, 'env.json');
  const saved = readFileSync(envFile, 'utf8');
  if (what === 'dry') writeFileSync(envFile, JSON.stringify({ ...env, R56_DRY: '1' }));
  try {
    // --answer: the one confirmation `mirai run` may ask in a terminal.
    spawnSync('python3', [join(P, 'rehearsal56', 'run.py'), work, `${what}-${TICKET}`, '--answer', 'type (?:\\S+) to confirm: ?$=>yes', '--', 'run', TICKET], { stdio: 'inherit', env: { ...process.env, TAILN: '60' } });
  } finally {
    writeFileSync(envFile, saved);
    clearToken(env);
    console.log(`the token's copy is ${existsSync(join(env.HOME, '.config', 'mirai', 'claude-token')) ? 'STILL THERE: delete it' : 'deleted'}`);
  }
  // Each launch: its step, outcome, version, minutes; from MIRAI's own run log.
  const mirai = join(env.HOME, 'Library', 'Application Support', 'mirai');
  for (const repo of readdirSync(mirai).filter((n) => existsSync(join(mirai, n, 'store', 'runs')))) {
    for (const f of readdirSync(join(mirai, repo, 'store', 'runs')).filter((n) => n.endsWith('.jsonl')).sort()) {
      for (const l of readFileSync(join(mirai, repo, 'store', 'runs', f), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)).filter((x) => x.event === 'agent_run')) console.log(`${l.step ?? l.role}: ${l.outcome}, Claude Code ${l.claude_code}, ${l.minutes} min, ${l.turns} turns, image ${String(l.claude_sha256).slice(0, 12)}`);
    }
  }
  console.log(`everything is in ${work}/log and that home's store`);
} else {
  console.error('usage: node ticket.mjs prep | run <home> | dry <home>');
  process.exitCode = 64;
}
