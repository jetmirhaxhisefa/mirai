// Unit 54's rehearsal, step 0: a probe home and the GitHub integration branch.
//   node test/probes/rehearsal54/prep.mjs [--repo jetmirhaxhisefa/mirai-sample-app] [--int mirai-probe/54-int]
// Makes ~/.mirai-probes-u54-<random>/ (home/, repo/, log/, env.json): the probe's HOME with its own
// keys (yours as "jet", the machine key) and MIRAI home; a clone of the sample app; the integration
// branch `mirai-probe/54-int` from main with this build's MIRAI (init --refresh), the probe's keys,
// `[git] integration_branch` set to it and the epic pattern `mirai-probe/54-epic-{epic}`, pushed.
// main is never changed here. Prints the probe home's path.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { WT, REAL } from './lib.mjs';
import { newProbeHome } from '../home.mjs';

const { values } = parseArgs({ options: { repo: { type: 'string' }, int: { type: 'string' }, host: { type: 'string' }, suffix: { type: 'string' } } });
const host = values.host ?? 'github';
const repo = values.repo ?? (host === 'gitlab' ? 'jettmir.h/mirai-sample-app' : 'jetmirhaxhisefa/mirai-sample-app');
const int = values.int ?? 'mirai-probe/54-int';
const work = realpathSync(newProbeHome(`u54${values.suffix ?? ''}`, { base: REAL, span: true }));
const home = join(work, 'home');
for (const d of [home, join(home, '.config', 'mirai'), join(work, 'log')]) mkdirSync(d, { recursive: true, mode: 0o700 });
writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe"\nauthor_email = "probe@example.invalid"\n', { mode: 0o600 });
const env = { PATH: `${process.execPath.replace(/\/node$/, '')}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'en_US.UTF-8' };
writeFileSync(join(work, 'env.json'), JSON.stringify(env, null, 2));
const url = host === 'gitlab' ? `https://gitlab.com/${repo}.git` : `git@github.com:${repo}.git`;
const root = join(work, 'repo');
const gitEnv = host === 'gitlab' ? { ...process.env, GLAB_CONFIG_DIR: join(REAL, '.config', 'glab-personal') } : process.env;
execFileSync('git', [...(host === 'gitlab' ? ['-c', 'credential.helper=', '-c', 'credential.https://gitlab.com.helper=!glab auth git-credential'] : []), 'clone', '-q', url, root], { env: gitEnv, stdio: 'inherit' });
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', env: gitEnv }).trim();
git('checkout', '-q', '-B', int, 'origin/main');
// The probe's integration branch in the config, then this build's MIRAI.
const cfgPath = join(root, '.mirai', 'config.toml');
let cfg = readFileSync(cfgPath, 'utf8');
cfg = cfg.replace(/integration_branch = "[^"]*"/, `integration_branch = "${int}"`);
if (!/epic_branch_pattern/.test(cfg)) cfg = cfg.replace(`integration_branch = "${int}"`, `integration_branch = "${int}"\nepic_branch_pattern = "mirai-probe/54-epic-{epic}"`);
if (!/^host\s*=/m.test(cfg)) cfg = cfg.replace(`integration_branch = "${int}"`, `integration_branch = "${int}"\nhost = "${host}"`);
writeFileSync(cfgPath, cfg);
const { init } = await import(`${WT}/src/install/init.js`);
const r = init({ cwd: root, env, refresh: true });
const { createKeyPair, createMachineKey, writePublicKeyFile } = await import(`${WT}/src/sign/keys.js`);
const key = createKeyPair(env, { label: 'jet' });
writePublicKeyFile(root, key.keyId, key.publicPem);
const machine = createMachineKey(env);
writePublicKeyFile(root, machine.keyId, machine.publicPem, { machine: true });
git('add', '-A');
git('-c', 'user.name=MIRAI Probe', '-c', 'user.email=probe@example.invalid', 'commit', '-qm', `unit 54 rehearsal: MIRAI ${r.version} on ${int}, the probe's keys`);
git(...(host === 'gitlab' ? ['-c', 'credential.helper=', '-c', 'credential.https://gitlab.com.helper=!glab auth git-credential'] : []), 'push', '-q', '-f', 'origin', `${int}:${int}`);
writeFileSync(join(work, 'probe.json'), JSON.stringify({ host, repo, int, human: key.keyId, machine: machine.keyId, version: r.version }, null, 2));
console.log(work);
