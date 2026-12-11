// Prep only: a stand-in Vera pass for the rehearsal's ticket (the ticket is the owner's, as BKT-59's was).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const [work, file] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { passVera } = await import('../../helpers/vera.js');
passVera({ root: join(work, 'repo'), env }, file);
console.log('seeded');
