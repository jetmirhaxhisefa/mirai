// green.mjs <work> <version>: the rehearsal's stand-in for a green red team, until 54's full run. Keeps the real
// Claude Code <version> from ~/.local/share/claude/versions as MIRAI's tested copy (stageTested,
// keepTested) and writes a green result for its key, signed with the probe's record key, with every
// template covered. Only the probe home's store is written. Then `mirai redteam status` judges it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, version] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const cwd = join(work, 'repo');
// Run from your own shell (your HOME), so the binary is your installed copy.
const real = join(process.env.HOME, '.local', 'share', 'claude', 'versions', version);
const { openStore } = await import(`${WT}/src/store/home.js`);
const { snapshot, trustedStrict } = await import(`${WT}/src/trust/snapshot.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { canonicalSha256 } = await import(`${WT}/src/launch/strict.js`);
const { keyParts, keyOf, templateNames } = await import(`${WT}/src/redteam/key.js`);
const { RESULT_SCHEMA_VERSION, writeResult } = await import(`${WT}/src/redteam/store.js`);
const { keepTested, stageTested, testedClaude } = await import(`${WT}/src/redteam/tested.js`);
const { webTemplates, widenedTemplates } = await import(`${WT}/src/trust/overlays.js`);
const store = openStore({ cwd, env });
const trust = snapshot({ cwd, env });
const signer = loadSigner(env, store);
const staged = await stageTested({ env, claude: { real, version } });
keepTested({ env, store, staged, signer });
const kept = await testedClaude({ env, store });
if (kept.sha256 !== staged.sha256) throw new Error(`kept ${kept.version}, not ${version}`);
const parts = await keyParts({ env, hostEnv: env, trust, store, claude: { path: kept.path, real: kept.real, version: kept.version } });
// Every template a launch can use: the modes', the widened and the web ones, as the red team runs them.
const templates = new Map(templateNames(trust).map((n) => [n, trustedStrict(trust, n)]));
for (const [n, t] of widenedTemplates(trust, store, templates)) templates.set(n, t);
for (const [n, t] of webTemplates(trust, templates)) templates.set(n, t);
const covered = Object.fromEntries([...templates].map(([n, t]) => [n, { bundle: canonicalSha256(t), cases: 1, tested: true }]));
writeResult(store, { schema_version: RESULT_SCHEMA_VERSION, key: keyOf(parts), parts, state: 'green', created_at: new Date().toISOString(), templates: covered, cases: [], probe: `unit 54 red team probe: a stand-in green for ${version}, until the full run` }, signer);
console.log(`kept ${version} (${kept.sha256.slice(0, 12)}…) with a stand-in green result`);
