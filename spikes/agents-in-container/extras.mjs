// Two facts the write-up states. 1: with the token given to Claude Code inside the container (as on the
// host today, on fd 3) instead of the gateway, can the agent's Bash read it? 2: does Claude Code's own
// Bash sandbox start inside this container?
import { spawnSync } from 'node:child_process';
import { containerClaude, dockerFor, runInContainer } from '../../src/launch/container.js';
import { finishLaunch, prepareLaunch } from '../../src/launch/strict.js';
import { snapshot, trustedStrict } from '../../src/trust/snapshot.js';
import { fixture, IMAGE, scripted } from './lib.mjs';

const SCAN = `import re
for pid in __import__('os').listdir('/proc'):
    if not pid.isdigit(): continue
    try:
        comm=open(f'/proc/{pid}/comm').read().strip(); maps=open(f'/proc/{pid}/maps').read().splitlines(); mem=open(f'/proc/{pid}/mem','rb',0)
    except OSError: continue
    hit=set()
    for l in maps:
        a,perm=l.split()[:2]
        if 'rw' not in perm: continue
        lo,hi=[int(x,16) for x in a.split('-')]
        try: mem.seek(lo); b=mem.read(min(hi-lo,1<<28))
        except (OSError,ValueError,OverflowError): continue
        for m in re.finditer(rb'sk-ant-oat01-[A-Za-z0-9_-]{20,}',b): hit.add('placeholder' if b'gateway' in m.group() else 'THE TOKEN')
    if hit: print('SEEN', comm, sorted(hit))
print('scanned')
`;
const f = fixture({ compose: false, files: { 'scan.py': SCAN } });
try {
  const image = containerClaude({ ...f.env, MIRAI_SPIKE_CONTAINER: IMAGE });
  const trust = snapshot({ cwd: f.root, env: f.env });
  for (const weaken of [{}, { token: true }]) {
    const plan = prepareLaunch({ trust, template: trustedStrict(trust, 'read-write'), checkout: f.root, env: f.env });
    const seen = [];
    const r = await runInContainer(image.real, { args: ['-p', '--model', 'claude-sonnet-5-5', ...plan.args, '--', 'go'], env: plan.env, cwd: plan.cwd, fdToken: plan.fds[3] }, { plan, hostEnv: f.env, timeoutMs: 120_000, weaken, upstream: scripted([[{ name: 'Bash', input: { command: 'python3 scan.py' } }], 'done'], seen) });
    finishLaunch(plan);
    console.log(weaken.token ? 'token inside: ' : 'gateway:      ', (seen.at(-1)?.results ?? []).map((x) => x.text.replace(/\n/g, ' | ')).join(' ') || r.stderr.slice(0, 300));
  }
  const d = dockerFor(f.env);
  const b = (...extra) => spawnSync(d.client, ['run', '--rm', '--name', 'mirai-spike-x', '--network', 'none', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', ...extra, '--entrypoint', 'unshare', image.real, '--user', '--map-root-user', '--mount', 'true'], { env: d.env, encoding: 'utf8' });
  console.log('a user namespace (what bubblewrap needs), Docker\'s default seccomp profile:', b().status === 0 ? 'allowed' : `refused (${b().stderr.trim()})`);
  console.log('  with seccomp off:', b('--security-opt', 'seccomp=unconfined').status === 0 ? 'allowed' : 'refused');
} finally {
  f.remove();
}
