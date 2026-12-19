// j1.mjs <work> A|B|C [--max-turns N] [--wait-hours H] [--continue "<message>"]: one of J1's judged
// tickets (spec A.11), end to end, after prep (`rehearsal-r7/prep.mjs --kind u56d`), publish, Jet's
// gh login and Jet's token copy.
//
// A developer session in the probe repo (R7's session.mjs; its own session per ticket) is told only
// config.mjs BRIEF and the ticket's line: A gets a no-context brief (the quick start and docs/ only),
// B and C an author's. It talks to MIRAI through /mirai. The loop plays you in the terminal (term.py
// with config.mjs answersFor): every command the session names ("TERMINAL: mirai …", or MIRAI's
// run_in_your_terminal) that is on config.mjs ALLOWED runs in the pty; anything else stops the loop
// for Jet. Besides, as you:
//   - the ticket is judged (`mirai judge <KEY>`, `--docs` for A) as soon as its key exists, before
//     anything can launch its plan;
//   - A: each read of MIRAI outside docs/ is logged as `mirai judge --note <KEY> "<what>"`;
//   - B: at review-mr you mark the findings and leave it (l); then you merge B's PR on GitHub; its
//     minutes come at the next terminal command;
//   - C: before review-mr's merge you make one hand edit on its PR branch on GitHub (config.mjs
//     HAND_EDIT); the merge then asks your edit's reason.
// Writes <work>/results/j1-<slot>.json; logs in <work>/log.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOWED, BRIEF, HAND_EDIT, TICKETS, WT, answersFor } from './config.mjs';
import { probeHomes } from '../rehearsal-r7/token.mjs';
import { readEnv, runningRequests, terminalSteps } from '../rehearsal-r7/lib.mjs';
import { listedSteps, waitRequests } from '../rehearsal-r7/dev.mjs';

const REPO = 'jetmirhaxhisefa/mirai-sample-app';
export const doneLine = (reply) => (/^\s*R56D-DONE:\s*(.+)$/m.exec(String(reply)) ?? [])[1]?.trim() ?? null;

// "mirai approve SAMPLE-1 --plan   (in a terminal …)" → { argv } or { refused }.
export function terminalStep(text) {
  let cmd = String(text ?? '').split(/\s{3,}\(/)[0].trim().replace(/^CLAUDE_CONFIG_DIR=\S+\s+/, '');
  if (!cmd.startsWith('mirai ')) return { refused: `not a mirai command: ${cmd.slice(0, 120)}` };
  const rest = cmd.slice(6).trim();
  if (/[<>|;&$`'"\\]/.test(rest)) return { refused: `needs Jet (a placeholder or shell syntax): ${cmd.slice(0, 160)}` };
  if (!ALLOWED.some((re) => re.test(rest))) return { refused: `needs Jet (not on 56d's allowed list): ${cmd.slice(0, 160)}` };
  return { argv: rest.split(/\s+/) };
}

// The paths of MIRAI the session read outside docs/ (A's interventions): Read, Glob and Grep inputs,
// and Bash lines, that name the MIRAI checkout but not its docs folder.
export function looksOutside(events, wt = WT) {
  const out = [];
  for (const e of events) {
    if (e?.type !== 'assistant') continue;
    for (const c of e.message?.content ?? []) {
      if (c?.type !== 'tool_use') continue;
      const text = JSON.stringify(c.input ?? {});
      for (const m of text.matchAll(new RegExp(`${wt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(/[^"\\s]*)?`, 'g'))) {
        const rel = m[1] ?? '/';
        if (!/^\/docs(\/|$)/.test(rel) && !out.includes(`${c.name} ${rel}`)) out.push(`${c.name} ${rel}`);
      }
    }
  }
  return out;
}

// The /mirai commands the session ran (mcp mirai_command inputs): for the golden-path list.
export function sessionCommands(events) {
  const out = [];
  for (const e of events) {
    if (e?.type !== 'assistant') continue;
    for (const c of e.message?.content ?? []) if (c?.type === 'tool_use' && /mirai_command$/.test(c.name ?? '')) out.push(String(c.input?.command ?? '?'));
  }
  return out;
}

function term(work, label, argv, flags) {
  const r = spawnSync('python3', [join(WT, 'test', 'probes', 'rehearsal-r7', 'term.py'), work, label, ...flags.flat(), '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '60' }, maxBuffer: 64 * 1024 * 1024 });
  const m = /\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(String(r.stdout ?? ''));
  const full = existsSync(join(work, 'log', `${label}.txt`)) ? readFileSync(join(work, 'log', `${label}.txt`), 'utf8') : String(r.stdout ?? '');
  return { code: m ? Number(m[1]) : -1, text: full };
}

// gh as the probe's developer (its own gh login, ghlogin.mjs).
function gh(env, args) {
  const r = spawnSync('/opt/homebrew/bin/gh', args, { env: { PATH: '/usr/bin:/bin:/opt/homebrew/bin', HOME: env.HOME, GH_CONFIG_DIR: join(env.HOME, '.config', 'gh') }, encoding: 'utf8' });
  return { code: r.status, out: String(r.stdout ?? ''), err: String(r.stderr ?? '') };
}
const openPr = (env, key) => {
  const r = gh(env, ['pr', 'list', '--repo', REPO, '--state', 'open', '--limit', '50', '--json', 'number,headRefName,url']);
  return r.code === 0 ? (JSON.parse(r.out).find((p) => p.headRefName.startsWith(`r56d-feature/${key}-`)) ?? null) : null;
};

// B: you merge its PR on GitHub (a merge commit, else a squash: whichever the repo allows).
// A ticket the session wrote by hand isn't in the store until it is approved (F190), so a key
// named by `--file docs/mirai/tickets/<KEY>.md` is this slot's when that file was written after
// the slot started and the key wasn't there before nor another slot's.
export function writtenKey(repo, argv, since, taken) {
  const f = argv[argv.indexOf('--file') + 1];
  const m = argv.includes('--file') && /^docs\/mirai\/tickets\/(SAMPLE-\d+)\.md$/.exec(f ?? '');
  if (!m || taken.has(m[1]) || !existsSync(join(repo, f))) return null;
  return statSync(join(repo, f)).mtimeMs >= since ? m[1] : null;
}

export function hostMerge(env, key) {
  const pr = openPr(env, key);
  if (!pr) return { ok: false, why: `no open PR for ${key}` };
  for (const how of ['--merge', '--squash']) {
    const r = gh(env, ['pr', 'merge', String(pr.number), '--repo', REPO, how]);
    if (r.code === 0) return { ok: true, pr: pr.url, how };
  }
  return { ok: false, why: `gh pr merge ${pr.number} failed` };
}

// C: one hand edit on its PR branch on GitHub, as the owner would make in the web editor: a comment
// line at the end of the first frontend source file the PR changed.
export function handEdit(env, key) {
  const pr = openPr(env, key);
  if (!pr) return { ok: false, why: `no open PR for ${key}` };
  const files = gh(env, ['pr', 'view', String(pr.number), '--repo', REPO, '--json', 'files']);
  const path = files.code === 0 ? JSON.parse(files.out).files.map((f) => f.path).find((p) => /^frontend\/src\/.*\.(tsx|ts|jsx|js)$/.test(p) && !/\.test\./.test(p)) : null;
  if (!path) return { ok: false, why: 'the PR changed no frontend source file' };
  const cur = gh(env, ['api', `repos/${REPO}/contents/${path}?ref=${encodeURIComponent(pr.headRefName)}`]);
  if (cur.code !== 0) return { ok: false, why: `read ${path}: ${cur.err.slice(0, 200)}` };
  const { sha, content } = JSON.parse(cur.out);
  const text = `${Buffer.from(content, 'base64').toString('utf8').replace(/\n*$/, '\n')}${HAND_EDIT.comment}\n`;
  const put = gh(env, ['api', '-X', 'PUT', `repos/${REPO}/contents/${path}`, '-f', `message=${key}: ${HAND_EDIT.line}`, '-f', `content=${Buffer.from(text).toString('base64')}`, '-f', `sha=${sha}`, '-f', `branch=${pr.headRefName}`]);
  return put.code === 0 ? { ok: true, pr: pr.url, path } : { ok: false, why: `edit ${path}: ${put.err.slice(0, 200)}` };
}

const keysIn = (events) => [...new Set(events.flatMap((e) => [e.ticket, e.item]).filter((k) => /^SAMPLE-\d+$/.test(String(k ?? ''))))];

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const [work] = probeHomes(args.slice(0, 1));
  const ticket = TICKETS.find((t) => t.slot === args[1]);
  if (!ticket) throw new Error('usage: j1.mjs <work> A|B|C [--max-turns N] [--wait-hours H] [--continue "<message>"]');
  const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const env = readEnv(work);
  process.env.TMPDIR = env.TMPDIR;
  const { tokenPath } = await import(`${WT}/src/sign/token.js`);
  if (!existsSync(tokenPath(env))) throw new Error(`no token copy in ${work}: Jet runs token.mjs first`);
  if (!existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'))) throw new Error(`gh isn't logged in for ${work}: Jet runs ghlogin.mjs first`);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const { sessionTurn } = await import('../rehearsal-r7/session.mjs');
  const store = () => openStore({ cwd: join(work, 'repo'), env });
  const events = () => readJournal(store()).events;
  mkdirSync(join(work, 'results'), { recursive: true });
  const resPath = join(work, 'results', `j1-${ticket.slot}.json`);
  const idFile = `session-j1-${ticket.slot}`;
  const cont = opt('--continue', null);
  if (cont === null && existsSync(join(work, idFile))) throw new Error(`${idFile} exists: ${ticket.slot} has a session (--continue "<message>")`);
  // Keys that belong to the other slots (their results) or were there before this ticket's start.
  const others = new Set(readdirSync(join(work, 'results')).filter((f) => /^j1-[ABC]\.json$/.test(f) && f !== `j1-${ticket.slot}.json`).map((f) => JSON.parse(readFileSync(join(work, 'results', f), 'utf8')).key).filter(Boolean));
  const res = cont !== null ? JSON.parse(readFileSync(resPath, 'utf8')) : { slot: ticket.slot, mode: ticket.mode, line: ticket.line, key: null, before: keysIn(events()), turns: [], terminal: [], session_commands: [], looks: [], notes: [], marked: null, host_merge: null, hand_edit: null, needs_jet: [], waited: [], done: null };
  const save = () => writeFileSync(resPath, `${JSON.stringify(res, null, 2)}\n`);
  const minutes = () => (res.key ? { [res.key]: ticket.minutes } : {});
  // Your minutes for the other slots' host-merged tickets can be asked at any command (B's, here).
  const allMinutes = () => {
    const m = { ...minutes() };
    for (const f of readdirSync(join(work, 'results')).filter((x) => /^j1-[ABC]\.json$/.test(x))) {
      const r = JSON.parse(readFileSync(join(work, 'results', f), 'utf8'));
      const t = TICKETS.find((x) => x.slot === r.slot);
      if (r.key && t) m[r.key] = t.minutes;
    }
    return m;
  };
  // `session-server install` runs with the session's own config (CLAUDE_CONFIG_DIR), as R7's loop does.
  const pty = (label, argv, decide = 'm') => term(work, `j1${ticket.slot}-${String(res.terminal.length + 1).padStart(2, '0')}-${label}`, argv, [...(argv[0] === 'session-server' ? [['--env', `CLAUDE_CONFIG_DIR=${join(work, 'claude-config')}`]] : []), ...answersFor({ minutes: allMinutes(), decide })]);
  // A result from before started_at existed: the slot began at its first turn's start.
  res.started_at ??= res.turns[0] ? new Date(Date.parse(res.turns[0].ended_at) - (res.turns[0].seconds + 5) * 1000).toISOString() : new Date().toISOString();
  const judgeKey = (argv = []) => {
    if (res.marked?.code === 0) return;
    if (!res.key) {
      const written = writtenKey(join(work, 'repo'), argv, Date.parse(res.started_at), new Set([...res.before, ...others]));
      const fresh = [...keysIn(events()).filter((k) => !res.before.includes(k) && !others.has(k)), ...(written ? [written] : [])];
      if (!fresh.length) return;
      res.key = fresh[0];
    }
    // A hand-written ticket can't be judged until MIRAI knows it: try again at the next step.
    if (res.marked && !keysIn(events()).includes(res.key)) return;
    const out = pty('judge', ['judge', res.key, ...(ticket.mode === 'docs' ? ['--docs'] : [])]);
    res.marked = { code: out.code, at: new Date().toISOString(), tail: out.text.split('\n').filter(Boolean).slice(-3) };
    res.terminal.push({ command: `mirai judge ${res.key}${ticket.mode === 'docs' ? ' --docs' : ''}`, code: out.code, by: 'harness', at: res.marked.at });
  };
  let message = cont ?? BRIEF[ticket.who](ticket);
  const maxTurns = Number(opt('--max-turns', 40));
  const turn = (m) => sessionTurn(work, m, { idFile });
  for (let t = 0; t < maxTurns; t += 1) {
    const r = await turn(message);
    res.turns.push({ seconds: r.seconds, ended_at: r.endedAt, code: r.code });
    res.session_commands.push(...sessionCommands(r.events));
    judgeKey();
    const notes = [];
    if (ticket.who === 'nocontext') {
      for (const look of looksOutside(r.events)) {
        if (res.looks.includes(look)) continue;
        res.looks.push(look);
        if (res.key) {
          const n = pty('note', ['judge', '--note', res.key, '--', `read outside the docs: ${look}`.slice(0, 200)]);
          res.notes.push({ look, code: n.code });
        }
      }
    }
    const steps = [...terminalSteps(r.events), ...listedSteps(r.reply)].filter((s, i, a) => a.indexOf(s) === i);
    for (const s of steps) {
      const st = terminalStep(s);
      if (st.refused) {
        if (/placeholder/.test(st.refused)) notes.push(`Not run: "${s}" has a placeholder. Give the exact command as "TERMINAL: mirai …".`);
        else res.needs_jet.push(st.refused);
        continue;
      }
      judgeKey(st.argv);
      // A command about a ticket that isn't this one (nor another slot's) waits for Jet: the loop
      // never approves or runs a ticket J1 didn't make.
      const stranger = st.argv.find((a) => /^SAMPLE-\d+$/.test(a) && a !== res.key && !others.has(a));
      if (stranger) {
        res.needs_jet.push(`needs Jet (a ticket that isn't ${res.key ?? 'this slot\'s'}): mirai ${st.argv.join(' ')}`);
        continue;
      }
      let out;
      if (st.argv[0] === 'review-mr' && ticket.host) {
        // B: mark the findings, leave it; then merge on GitHub as you would.
        out = pty('review-mr-later', st.argv, 'l');
        res.host_merge = { ...hostMerge(env, res.key ?? st.argv[1]), at: new Date().toISOString() };
        notes.push(res.host_merge.ok ? `The owner merged ${res.key}'s PR on GitHub (${res.host_merge.pr}). Run any MIRAI command in the terminal next (for example TERMINAL: mirai inbox), then end with the R56D-DONE line.` : `The owner tried to merge ${res.key}'s PR on GitHub: ${res.host_merge.why}`);
      } else if (st.argv[0] === 'review-mr' && ticket.edit && !res.hand_edit) {
        res.hand_edit = { ...handEdit(env, res.key ?? st.argv[1]), at: new Date().toISOString() };
        out = pty('review-mr', st.argv);
      } else out = pty(st.argv[0], st.argv);
      res.terminal.push({ command: `mirai ${st.argv.join(' ')}`, code: out.code, at: new Date().toISOString() });
      notes.push(`Terminal: mirai ${st.argv.join(' ')}\n${out.text.split('\n').slice(-30).join('\n')}`);
    }
    const ids = runningRequests(r.events).filter((id) => !res.waited.some((w) => w.request === id));
    if (ids.length) {
      const storeDir = store().dir;
      const w = await waitRequests(storeDir, ids, { hours: Number(opt('--wait-hours', 6)) });
      for (const [id, v] of Object.entries(w)) {
        res.waited.push({ request: id, session_ended_at: r.endedAt, ...v });
        notes.push(`MIRAI's request ${id} has ended: ${v.state}${v.outcome ? `, ${v.outcome}` : ''}. Ask mirai_status for it, then go on.`);
      }
    }
    save();
    if (res.needs_jet.length) break;
    const done = doneLine(r.reply);
    if (done && !steps.length && !ids.length) {
      res.done = done;
      break;
    }
    message = notes.length ? notes.join('\n\n') : 'Go on with the next step. If MIRAI has nothing left for this ticket, end with the R56D-DONE line.';
  }
  save();
  console.log(`J1 ${ticket.slot} (${res.key ?? 'no key'}): ${res.done ?? (res.needs_jet.length ? `needs Jet: ${res.needs_jet.join('; ')}` : 'not done within the turns')}; ${res.turns.length} turns, ${res.terminal.length} terminal steps`);
}
