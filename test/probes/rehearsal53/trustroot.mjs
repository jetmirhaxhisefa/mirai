// trustroot.mjs <work> [label]: what MIRAI trusts now (R8): the integration branch's commit, the
// trust manifest's hash, the protection rules, the gate packs and the committed key ids, as MIRAI
// reads them for the next ticket. Printed as one JSON line, also appended to log/trustroot.jsonl.
import { appendFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, label = ''] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const cwd = join(work, 'repo');
const { snapshot, trustedConfig, trustedRegistry } = await import(`${WT}/src/trust/snapshot.js`);
const { protectionRules } = await import(`${WT}/src/trust/protected.js`);
const { openStore } = await import(`${WT}/src/store/home.js`);
const { branchKeys } = await import(`${WT}/src/sign/keys.js`);
const store = openStore({ cwd, env });
const s = snapshot({ cwd, env });
const config = trustedConfig(s);
const rules = protectionRules(trustedRegistry(s), config);
const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
const ids = [...(keys instanceof Map ? keys.keys() : Object.keys(keys))].sort();
const h = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const out = { label, head: (await import(`${WT}/src/store/git.js`)).symbolicBranch(store.checkout, 'HEAD', store.gitEnv), base: s.baseSha.slice(0, 12), manifest: String(s.manifestSha256).slice(0, 16), packs: config.gate?.packs, rules: h(rules.rules), keys: ids };
console.log(JSON.stringify(out));
appendFileSync(join(work, 'log', 'trustroot.jsonl'), `${JSON.stringify(out)}\n`);
