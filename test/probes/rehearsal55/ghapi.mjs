// ghapi.mjs <work> <api path> <json|-> : what the stand-in GitHub (the fake gh) answers for `gh api
// <path>`, e.g. repos/acme/app '{"allow_merge_commit":true}' (55-46's merge method); '-' removes it.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [work, path, value] = process.argv.slice(2);
const file = join(work, 'ghstate', 'state.json');
const s = JSON.parse(readFileSync(file, 'utf8'));
s.api ??= {};
if (value === '-') delete s.api[path];
else s.api[path] = JSON.parse(value);
writeFileSync(file, JSON.stringify(s));
console.log(`gh api ${path} → ${value}`);
