// business.mjs <work>: the sample's business.md, put right after Vera's check in the trial (2026-12-25), before
// anyone approves it. The file is registry/examples' own; her findings (two rounds) were
// correct against the code. The example itself is changed after the trial: a change in registry/ needs a new home.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { WT, openHome } from './config.mjs';

export const FIXES = [
  ['- A task needs a title of 1 to 120 characters (S-3).', '- A task needs a title of at most 120 characters; an empty title is refused (S-1, S-3).'],
  ['- Goal: 20 teams use the app every week by the end of March 2027 (S-2).', '- Goal: 20 teams use the app every week by the end of March 2027. A team counts in a week when at least one of its people adds or completes a task. The app doesn\'t know teams: each team lead tells the product owner who is in the team, and the product owner counts by hand (S-2).'],
  ['- Only the person who owns a task can see it or mark it done (S-1, S-5).', '- Only the person who owns a task can see it or mark it done (S-1, S-5). The API can also rename and delete a task, for its owner only; the web app offers neither yet (S-4, S-5, S-6).'],
  // Her second round, on lines the first had left alone.
  ['- A login allows at most 6 tries a minute (S-6).', '- The login allows at most 6 tries a minute from one network address, whichever account is tried (S-6).'],
  ['- Customers: the team leads, who set the app up for their team (S-2).', '- Customers: the team leads, who bring their team in. The product owner creates each person\'s account by hand, from the list the team lead sends (S-2).'],
];
export function fixBusiness(text) {
  let out = text;
  for (const [from, to] of FIXES) {
    if (out.includes(to)) continue;
    if (out.split(from).length !== 2) throw new Error(`business.md hasn't this line once: ${from}`);
    out = out.replace(from, () => to);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { work } = openHome(process.argv.slice(2));
  const p = join(work, 'repo', '.mirai', 'context', 'business.md');
  const before = readFileSync(p, 'utf8');
  const after = fixBusiness(before);
  if (after === before) { console.log('business.md is right already'); process.exit(0); }
  writeFileSync(p, after);
  const r = spawnSync(process.execPath, [join(WT, 'test/probes/rehearsal-r7/commitpush.mjs'), work, 'setup: business.md put right before its check'], { stdio: 'inherit' });
  process.exitCode = r.status ?? 1;
}
