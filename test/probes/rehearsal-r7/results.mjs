// results.mjs <r7 home> [--arm <57-before home>]: R7's results section for
// implementation/units/55-unattended/test-results.md, from what dev.mjs, checks.mjs and the arm
// wrote. Writes <work>/results/r7-results.md and prints it. Numbers, keys and outcomes only.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { FEATURES, PASS } from './config.mjs';

export function render({ home, meta, features, checks, record, usage }) {
  const L = [];
  L.push(`## R7, the trimmed no-context rehearsal (${meta.made.slice(0, 10)}, home \`${basename(home)}\`)`, '');
  L.push(`MIRAI at \`${meta.mirai.slice(0, 12)}\`, the sample app at \`${meta.pin.slice(0, 12)}\` (tree \`${meta.pin_tree.slice(0, 12)}\`), host ${meta.host}, integration branch \`${meta.branch}\`, Claude Code ${meta.claude}.`, '');
  L.push(`**The requests**: written by a fresh agent with no MIRAI context (${record ? `${record.turns ?? '?'} turns, ${record.given} files given, ${record.left_out.length} left out for naming MIRAI, shape ${record.shape}` : 'not run'}); copied unread to \`implementation/units/55-unattended/rehearsal-requests.md\`.`, '');
  L.push('| Feature | Covers | Request | Turns | Terminal steps | Ended |', '|---|---|---|---|---|---|');
  for (const f of FEATURES) {
    const r = features[f.n];
    L.push(`| ${f.n} (${f.key}) | ${f.covers} | ${r ? r.request : 'not run'} | ${r?.turns.length ?? ''} | ${r ? r.terminal.map((t) => `\`${t.command}\` ${t.code}`).join('; ') : ''} | ${r ? r.done ?? (r.needs_jet.length ? `needs Jet: ${r.needs_jet.join('; ')}` : 'not done') : ''} |`);
  }
  L.push('', '| Pass condition | Result | Evidence |', '|---|---|---|');
  for (const [k, text] of Object.entries(PASS)) {
    const c = checks?.[k];
    const ev = !c ? 'not checked' : k === 'F152' ? `run ${c.run ?? '-'}, landed ${c.landed?.join(', ') ?? '-'} (${c.landed_after_session_ended ?? 0} after the session ended), stop ${c.stop_reason ?? '-'}` : k === 'F164' ? `${c.where ?? 'not seen'}` : k === 'B1' ? c.rows?.map((r) => `${r.ticket} ${r.step}: ${r.given ? 'given' : `missing${r.error ? ` (${r.error})` : ''}`}`).join('; ') : k === 'B2' ? `${c.runs?.length ?? 0} queue runs, ${c.errors_seen ?? 0} error stops, ${c.runs?.filter((x) => x.ordered).length ?? 0} with report before notification` : c.total ? `caught ${c.caught} of ${c.total}${c.missed?.length ? `; missed and kept: ${c.missed.map((m) => `${m.seed} (${m.kind})`).join(', ')}` : ''}` : c.why ?? '';
    L.push(`| ${k}: ${text} | ${c ? (c.pass ? '**pass**' : '**fail**') : '-'} | ${ev} |`);
  }
  if (usage) L.push('', `Usage: ${usage.launches} real launches in the R7 home, limit share ${Math.round(usage.limit_share * 1000) / 10}% of a week (the session's own turns not included); the estimate was 20–30%.`);
  L.push('');
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
  const { probeHomes } = await import('./token.mjs');
  const [work] = probeHomes(process.argv.slice(2, 3));
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  process.env.TMPDIR = env.TMPDIR;
  const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
  const features = Object.fromEntries(FEATURES.map((f) => [f.n, read(join(work, 'results', `feature-${f.n}.json`))]));
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
  const store = openStore({ cwd: join(work, 'repo'), env });
  const runs = runIds(store).flatMap((id) => readRunLog(store, id).lines).filter((l) => l.event === 'agent_run');
  const usage = { launches: runs.length, limit_share: runs.reduce((a, l) => a + (Number.isFinite(l.limit_share) ? l.limit_share : 0), 0) };
  const text = render({ home: work, meta: read(join(work, 'r7.json')), features, checks: read(join(work, 'results', 'checks.json')), record: read(join(work, 'requests', 'record.json')), usage });
  writeFileSync(join(work, 'results', 'r7-results.md'), text);
  console.log(text);
  void readdirSync;
}
