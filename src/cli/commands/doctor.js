import { UsageError } from '../errors.js';
import { EXIT } from '../exit-codes.js';
import { endStopped, fixAll, stoppedLocks } from '../../doctor/fix.js';
import { createPrompter } from '../tty.js';
import { runChecks, summary } from '../../doctor/checks.js';
import { doctorNight } from '../../doctor/night.js';
import { runSmoke } from '../../doctor/smoke.js';
import { plain } from '../../status/text.js';

// mirai doctor [--fix] [--json] (unit 29c; design/03's mirai-doctor, row 29's minimal one): each
// item ok, yellow or red, with a fix hint for every yellow and red. `--fix` repairs only the safe
// kinds (a dead process's lock, the run state from its log, the branch registry from the signed
// records) and checks again; damaged history is never written. Also /mirai doctor [--fix].
// Unit 47: each item is marked "blocks a night" or a note. `--night` runs only the night checks,
// then one smoke launch, and answers go or no-go (exit 0, or 4 with the reasons and their fixes);
// unit 55's night runner calls it. It never starts a red-team run. `--smoke` runs the smoke launch
// alone. Also /mirai doctor --night and --smoke.
const MARK = { ok: 'ok    ', yellow: 'yellow', red: 'red   ' };
const smokeLine = (s) => (s.pass ? `smoke launch ${s.launchId ?? s.launch_id}: pass (the init check, one MCP call, one file read and its answer)` : `smoke launch${(s.launchId ?? s.launch_id) ? ` ${s.launchId ?? s.launch_id}` : ''}: fail: ${plain(s.why ?? s.outcome ?? 'unknown')}`);

export default {
  name: 'doctor',
  summary: 'Check MIRAI\'s setup here, with a fix for each problem (--fix repairs the safe ones)',
  usage: 'mirai doctor [--fix | --unattended | --smoke] [--json]',
  positionals: { min: 0, max: 0 },
  options: {
    fix: { type: 'boolean', description: 'repair what\'s safe: a dead process\'s locks, the run state, the branch registry' },
    // Unit 55 (55-43): an unattended run may start any time; --unattended is the name, --night stays.
    unattended: { type: 'boolean', description: 'may an unattended run start? the start\'s checks, then one smoke launch: go or no-go, with the reasons' },
    night: { type: 'boolean', description: 'the same as --unattended (its first name)' },
    smoke: { type: 'boolean', description: 'one tiny real launch (Haiku, about 30 s): the init check, one MCP call, one file read' },
    json: { type: 'boolean', description: 'the items as JSON, for scripts' },
  },
  async run(args, io) {
    if (args.values.unattended) args.values.night = true;
    const modes = ['fix', 'night', 'smoke'].filter((m) => args.values[m]);
    if (modes.length > 1) throw new UsageError(`--${modes.join(' and --')} don't go together`, 'run them one at a time');
    if (args.values.night) return await night(args, io);
    if (args.values.smoke) return await smoke(args, io);
    let items = await runChecks({ cwd: io.cwd, env: io.env, ...(io.doctor ?? {}) });
    let fixed = [];
    if (args.values.fix) {
      // One item can hide the next (the Store item shows its first problem), so it checks again
      // after each round and repairs what's newly red, each kind of repair at most once.
      const tried = new Set(['stopped']);
      // Unit 52 (52-38, F89): a stopped process's lock: ended only after you type its pid.
      if (items.some((i) => i.state === 'red' && i.fix === 'stopped')) {
        const locks = stoppedLocks({ cwd: io.cwd, env: io.env });
        if (locks.length) {
          const prompter = createPrompter(io);
          try {
            // One question per process, however many locks it holds (found in R7: a baseline holds two).
            const byPid = new Map();
            for (const l of locks) byPid.set(l.holder.pid, [...(byPid.get(l.holder.pid) ?? []), l]);
            for (const [pid, held] of byPid) {
              const typed = await prompter.ask(`pid ${pid} is stopped and holds ${held.map((l) => l.path).join(', ')}. Type its pid to end it (SIGTERM), or Enter to leave it: `);
              fixed.push(typed ? await endStopped(held[0], typed, { ...(io.endStopped ?? {}), also: held.slice(1) }) : { fix: 'stopped', done: false, detail: `left pid ${pid} as it is` });
            }
          } finally {
            prompter.close();
          }
          items = await runChecks({ cwd: io.cwd, env: io.env, ...(io.doctor ?? {}) });
        }
      }
      for (;;) {
        const wanted = new Set(items.filter((i) => i.state === 'red' && i.fix && !tried.has(i.fix)).map((i) => i.fix));
        if (!wanted.size) break;
        for (const w of wanted) tried.add(w);
        fixed.push(...fixAll({ cwd: io.cwd, env: io.env, wanted }));
        items = await runChecks({ cwd: io.cwd, env: io.env, ...(io.doctor ?? {}) });
      }
    }
    const red = items.some((i) => i.state === 'red');
    if (args.values.json) {
      io.stdout.write(`${JSON.stringify({ items, ...(args.values.fix ? { fixed } : {}) }, null, 2)}\n`);
      return red ? EXIT.NEEDS_HUMAN : EXIT.OK;
    }
    const lines = [];
    for (const f of fixed) lines.push(`${f.done ? 'fixed' : 'not fixed'} ${f.fix}: ${plain(f.detail)}`);
    if (fixed.length) lines.push('');
    for (const i of items) lines.push(`${MARK[i.state]}  ${i.title.padEnd(16)} ${plain(i.detail)}`);
    const todo = items.filter((i) => i.state !== 'ok');
    if (todo.length) {
      lines.push('', 'to do:');
      // Unit 47: which of them would stop a night (mirai doctor --night).
      for (const i of todo) lines.push(`  ${i.title}${i.night && i.state === 'red' ? ' (blocks a night)' : ''}: ${plain(i.hint ?? '')}`);
    }
    if (args.values.fix && !fixed.length && items.some((i) => i.state === 'red')) lines.push('', 'nothing --fix can repair here: the red items above need the step named');
    lines.push('', summary(items));
    io.stdout.write(`${lines.join('\n')}\n`);
    return red ? EXIT.NEEDS_HUMAN : EXIT.OK;
  },
};

// --night (unit 47, Scope 2): go or no-go, each reason with its fix.
async function night(args, io) {
  const r = await doctorNight({ cwd: io.cwd, env: io.env, checks: io.doctor ?? {}, ...(io.smoke ? { smoke: io.smoke } : {}), ...(io.smokeOptions ? { smokeOptions: io.smokeOptions } : {}) });
  const code = r.outcome === 'go' ? EXIT.OK : EXIT.BLOCKED;
  if (args.values.json) {
    io.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
    return code;
  }
  const lines = [];
  for (const i of r.items) lines.push(`${MARK[i.state]}  ${i.title.padEnd(16)} ${plain(i.detail)}`);
  if (r.smoke) lines.push('', smokeLine(r.smoke));
  else lines.push('', 'smoke launch: not run (a night check is already red)');
  if (r.note) lines.push(`note: ${plain(r.note)}`);
  lines.push('', r.outcome === 'go' ? 'go: an unattended run may start' : `no-go: ${r.blocking.length} reason${r.blocking.length === 1 ? '' : 's'}`);
  for (const b of r.blocking) lines.push(`  ${b.title}: ${plain(b.detail)}`, `    fix: ${plain(b.hint ?? 'see mirai doctor')}`);
  io.stdout.write(`${lines.join('\n')}\n`);
  return code;
}

// --smoke (unit 47, Scope 3): the smoke launch alone.
async function smoke(args, io) {
  const s = await (io.smoke ?? runSmoke)({ cwd: io.cwd, env: io.env, ...(io.smokeOptions ?? {}) });
  if (args.values.json) io.stdout.write(`${JSON.stringify(s, null, 2)}\n`);
  else io.stdout.write(`${smokeLine(s)}${!s.pass && s.hint ? `\n  fix: ${plain(s.hint)}` : ''}\n`);
  return s.pass ? EXIT.OK : EXIT.BLOCKED;
}
