// f122.mjs <work> <ticket>: R4, F122. The ticket's real stored plan with one prose paragraph starting
// "Not applicable to the approach beyond these points…" added to its Design notes, linted as
// `mirai approve --plan` lints it. Pass: no `not-applicable` problem. The marker form is the control.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, ticket] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const cwd = join(work, 'repo');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { lintPlan, readPlan } = await import(`${WT}/src/agent/plan.js`);
const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
const { trustedOverlays } = await import(`${WT}/src/trust/overlays.js`);
const store = openStore({ cwd, env });
const trust = snapshot({ cwd, env });
const text = readPlan(store, ticket);
const at = text.indexOf('## Design notes');
if (at < 0) throw new Error('no Design notes section');
const nl = text.indexOf('\n\n', at) + 2;
const add = (p) => `${text.slice(0, nl)}${p}\n\n${text.slice(nl)}`;
const lint = (t) => lintPlan(t, { registry: trustedOverlays(trust, store).registry, config: trustedConfig(trust), ticket }).filter((p) => p.code === 'not-applicable');
console.log(`prose: ${lint(add('Not applicable to the approach beyond these points: the summary route already exists.')).length} not-applicable problem(s)`);
console.log(`marker beside other text (control): ${lint(add('Not applicable — nothing more.')).length} not-applicable problem(s)`);
