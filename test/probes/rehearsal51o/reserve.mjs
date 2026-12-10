// reserve.mjs <work> <percent> [week_max]: the probe home's OWN ~/.config/mirai/config.toml (the
// probe's fake HOME, never Jet's): usage.reserve (and week_max), for R2.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [work, reserve, weekMax] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
if (!env.HOME.startsWith(work)) throw new Error('not the probe home');
const path = join(env.HOME, '.config', 'mirai', 'config.toml');
const text = readFileSync(path, 'utf8').replace(/\n\[usage\][^]*$/, '\n');
writeFileSync(path, `${text}[usage]\nreserve = ${Number(reserve)}\n${weekMax ? `week_max = ${Number(weekMax)}\n` : ''}`, { mode: 0o600 });
console.log(`probe usage: reserve ${reserve}${weekMax ? `, week_max ${weekMax}` : ''}`);
