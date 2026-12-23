import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { alwaysWait, missingQaCommands } from '../agent/always-wait.js';
import { planApproval, planPath } from '../agent/plan.js';
import { openStore } from '../store/home.js';
import { evidenceCommands, evidenceRequired, missingEvidence } from '../tickets/evidence.js';
import { queueScope, readQueueWorld, resolveNames } from './queue-pick.js';

// Unit 58i (58i-16, Jet's A 2026-12-22, after BKT-61's QA park): before `mirai run <epic>` builds
// anything, every ticket not built yet is checked, without building: plan QA needs with no command,
// criteria with no evidence, plans that would wait (the always-wait list). One list, grouped by
// what you do. A ticket whose QA need is missing then waits `needs-setup` in the run (src/run/drive.js)
// instead of building and parking at QA. F270: a criterion's `Evidence: command <name>` line is a QA
// need too, so the list is whole before any plan exists. A QA command in an existing compose service needs no red
// team (the red-team key ignores a level's command: src/redteam/key.js).

const NOT_BUILT = ['draft', 'ready-for-dev', 'in-progress'];

export function epicPreflight({ cwd, env, names = [], all = false }) {
  const store = openStore({ cwd, env });
  const world = readQueueWorld({ store, cwd, env });
  const items = all ? null : resolveNames({ store, names, world });
  const scope = queueScope({ store, world, items });
  const qaCommands = (world.config?.testing?.levels ?? []).filter((l) => l.qa_command === true).map((l) => l.name);
  const out = { qaMissing: [], noEvidence: [], wouldWait: [], checked: 0 };
  for (const t of scope) {
    if (!NOT_BUILT.includes(t.state)) continue;
    if (t.state === 'in-progress' && t.step && t.step !== 'build') continue;
    out.checked += 1;
    const f = world.files.get(t.ticket);
    let text = null;
    for (const p of f?.path ? [join(store.checkout, f.path), join(store.checkout, 'docs', 'mirai', f.path)] : []) {
      if (text === null && existsSync(p)) text = readFileSync(p, 'utf8');
    }
    // Tickets on a template that asks for evidence (story@v4, bug@v3); older ones keep passing.
    if (text !== null && evidenceRequired(f?.value?.template)) {
      const missing = missingEvidence(text);
      if (missing.length) out.noEvidence.push({ ticket: t.ticket, acs: missing.map((m) => m.ac) });
    }
    // F270: a criterion whose evidence is a QA command that doesn't exist, before any plan does.
    const listed = new Set();
    const need = (m) => {
      if (listed.has(`${m.ac}\u0000${m.name}`)) return;
      listed.add(`${m.ac}\u0000${m.name}`);
      out.qaMissing.push({ ticket: t.ticket, ac: m.ac, name: m.name, needs: m.needs });
    };
    if (text !== null) for (const c of evidenceCommands(text)) if (!qaCommands.includes(c.name)) need({ ac: c.ac, name: c.name, needs: 'its evidence line' });
    let plan = null;
    try {
      plan = existsSync(planPath(store, t.ticket)) ? readFileSync(planPath(store, t.ticket), 'utf8') : null;
    } catch {
      plan = null;
    }
    if (plan === null) continue;
    for (const m of missingQaCommands(plan, qaCommands)) need(m);
    let approved = false;
    try {
      approved = planApproval(store, t.ticket, world.keys).ok;
    } catch {
      approved = false;
    }
    if (!approved) {
      const waits = alwaysWait(plan, { qaCommands });
      if (waits.length) out.wouldWait.push({ ticket: t.ticket, reasons: waits.map((w) => w.code) });
    }
  }
  return out;
}

const and = (list) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

// The list, grouped by what you do; '' when nothing needs you first.
export function epicPreflightText(p) {
  const lines = [];
  if (p.qaMissing.length) {
    const byName = new Map();
    for (const m of p.qaMissing) byName.set(m.name, [...new Set([...(byName.get(m.name) ?? []), m.ticket])]);
    const tickets = [...new Set(p.qaMissing.map((m) => m.ticket))];
    lines.push('add these QA commands (.mirai/config.toml, [[testing.levels]] with qa_command = true; in an existing compose service no red team is needed):');
    for (const [name, ts] of byName) lines.push(`  ${name} (${ts.join(', ')})`);
    lines.push(`  ${and(tickets)} ${tickets.length === 1 ? 'waits' : 'wait'} (needs-setup) until then; the others run`);
  }
  if (p.wouldWait.length) {
    lines.push('approve these plans (mirai inbox):');
    for (const w of p.wouldWait) lines.push(`  ${w.ticket}: ${w.reasons.join(', ')}`);
  }
  if (p.noEvidence.length) {
    lines.push('fix these criteria (an Evidence line each: screen, endpoint, test <name> or command <name>):');
    for (const e of p.noEvidence.slice(0, 20)) lines.push(`  ${e.ticket}: ${e.acs.join(', ')}`);
    if (p.noEvidence.length > 20) lines.push(`  and ${p.noEvidence.length - 20} more tickets`);
  }
  return lines.length ? `before the run (${p.checked} ticket${p.checked === 1 ? '' : 's'} not built yet, checked):\n${lines.join('\n')}\n` : '';
}
