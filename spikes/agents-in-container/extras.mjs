// Does Claude Code's own Bash sandbox (bubblewrap, which needs a user namespace) start inside this
// container? No launch, no token.
import { spawnSync } from 'node:child_process';
import { containerClaude, dockerFor } from '../../src/launch/container.js';
import { fixture, IMAGE } from './lib.mjs';

// A throwaway HOME: the launcher's Docker setup writes into MIRAI's home, never your own from here.
const f = fixture({ compose: false });
const env = { ...f.env, MIRAI_SPIKE_CONTAINER: IMAGE };
const image = containerClaude(env);
const d = dockerFor(env);
const run = (...extra) => spawnSync(d.client, ['run', '--rm', '--name', 'mirai-spike-x', '--label', 'mirai.spike=extra', '--network', 'none', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', ...extra, '--entrypoint', 'unshare', image.real, '--user', '--map-root-user', '--mount', 'true'], { env: d.env, encoding: 'utf8', timeout: 60_000 });
const r = run();
console.log('a user namespace under Docker\'s default seccomp profile:', r.status === 0 ? 'allowed' : `refused (${r.stderr.trim()})`);
console.log('with seccomp off:', run('--security-opt', 'seccomp=unconfined').status === 0 ? 'allowed' : 'refused');
f.remove();
