// Prep only: a stand-in Vera pass for the two example context files (as the unit 51 probes do).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { passVera } = await import('../../helpers/vera.js');
for (const f of ['.mirai/context/business.md', '.mirai/context/journeys.md']) passVera({ root: join(work, 'repo'), env }, f);
console.log('seeded');
