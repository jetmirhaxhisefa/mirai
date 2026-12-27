// machine.mjs: prints how busy this Mac is, and exits 1 when something else heavy runs.
// From Jet's last approval to the end of the proof nothing else heavy may run here: in the 58i rehearsal a
// ticket parked because one frontend test timed out while six other agents worked on this Mac. The
// harness checks it before that approval, before the start and before the suite, and writes the load
// down each minute (results/load.jsonl), so a slow-machine failure can be told from a real one.
// It only looks; it never stops anything.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';

export const BUSY = Object.freeze({ startLoad: 0.5, slowLoad: 1, cpu: 20, swapGb: 20 }); // load per core; one process's CPU in percent; memory put out to disk

// A headless Claude with no tools, or only the web's, builds and tests nothing here: it waits for the network.
const WEB_ONLY = /\s--tools[= ]((WebSearch|WebFetch)(,(WebSearch|WebFetch))*)?(\s|$)/;
// `ps` rows → the other Claude Code processes: headless ones, and any that is working right now.
export function otherClaude(ps, work) {
  return ps.split('\n').map((l) => /^\s*(\d+)\s+([\d.]+)\s+(.*)$/.exec(l)).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), cpu: Number(m[2]), args: m[3] }))
    .filter((p) => /(^|\/)claude(\s|$)|\/claude\/versions\//.test(p.args.split(' ').slice(0, 2).join(' ')) && !(work && p.args.includes(work)))
    .map((p) => ({ pid: p.pid, cpu: p.cpu, headless: /\s(-p|--print)(\s|$)/.test(p.args), web: WEB_ONLY.test(p.args) }))
    .filter((p) => p.cpu >= BUSY.cpu || (p.headless && !p.web))
    .map(({ web, ...p }) => p);
}
// `docker ps` rows (name, the compose folder) → the containers that aren't this home's. MIRAI's and
// test ones stop the start; an ordinary project's idle stack is only named (its load shows in the load).
export const otherContainers = (rows, work) => rows.split('\n').filter(Boolean).map((l) => l.split('\t')).filter(([, dir]) => !(work && dir?.includes(work))).map(([name]) => name);
export const TEST_CONTAINER = /mirai|test/i;

// `sysctl -n vm.swapusage` → the GB put out to disk, or null. (27 December 2026: two macOS services had grown
// to 57 GB after a month without a restart, 42 GB were on disk, and the load went from 11 to 60.)
export function swapOf(text) {
  const m = /used = ([\d.]+)([MG])/.exec(text ?? '');
  return m ? Math.round((m[2] === 'G' ? Number(m[1]) : Number(m[1]) / 1024) * 10) / 10 : null;
}

export function machine(work = null, { run = spawnSync, load = loadavg(), cores = cpus().length } = {}) {
  const ps = run('/bin/ps', ['-axo', 'pid=,pcpu=,args='], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const docker = run('docker', ['ps', '--format', '{{.Names}}\t{{.Label "com.docker.compose.project.working_dir"}}'], { encoding: 'utf8' });
  const swap = run('/usr/sbin/sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8' });
  return { ts: new Date().toISOString(), swap_gb: swap.status === 0 ? swapOf(swap.stdout) : null, cores, load1: Math.round(load[0] * 100) / 100, load5: Math.round(load[1] * 100) / 100, per_core: Math.round((load[0] / cores) * 100) / 100, containers: docker.status === 0 ? otherContainers(docker.stdout, work) : null, claude: ps.status === 0 ? otherClaude(ps.stdout, work) : null };
}
// Why the proof can't start on this machine now: [] when it can.
export function busy(m) {
  const out = [];
  if (m.load5 / m.cores > BUSY.startLoad) out.push(`the load is ${m.load5} on ${m.cores} cores (at most ${BUSY.startLoad * m.cores})`);
  if (m.swap_gb > BUSY.swapGb) out.push(`the memory is full: ${m.swap_gb} GB are on disk (at most ${BUSY.swapGb}); restart the Mac`);
  if (m.containers === null) out.push('Docker doesn\'t answer');
  else if (m.containers.some((c) => TEST_CONTAINER.test(c))) out.push(`other test containers run: ${m.containers.filter((c) => TEST_CONTAINER.test(c)).join(', ')}`);
  if (m.claude === null) out.push('the processes can\'t be listed');
  else if (m.claude.length) out.push(`other Claude Code processes work: ${m.claude.map((c) => `${c.pid}${c.headless ? ' (headless)' : ` (${c.cpu}% CPU)`}`).join(', ')}`);
  return out;
}

const file = (work) => join(work, 'results', 'load.jsonl');
export const record = (work, m) => appendFileSync(file(work), `${JSON.stringify(m)}\n`);
export const readLoad = (work) => (existsSync(file(work)) ? readFileSync(file(work), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
// How the machine was in the quarter of an hour before `ts`: null when nothing was written down.
export function loadBefore(samples, ts, minutes = 15) {
  const near = samples.filter((s) => Date.parse(s.ts) <= Date.parse(ts) && Date.parse(s.ts) > Date.parse(ts) - minutes * 60_000);
  if (!near.length) return null;
  const top = Math.max(...near.map((s) => s.per_core));
  const others = near.some((s) => s.containers?.some((c) => TEST_CONTAINER.test(c)) || s.claude?.length);
  return { per_core: top, others, slow: top > BUSY.slowLoad || others };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const m = machine(process.argv[2] ?? null);
  const why = busy(m);
  console.log(`load ${m.load1} / ${m.load5} on ${m.cores} cores; ${why.length ? `too busy: ${why.join('; ')}` : 'nothing else heavy runs'}`);
  if (m.containers?.length) console.log(`other containers, for you to judge: ${m.containers.join(', ')}`);
  process.exitCode = why.length ? 1 : 0;
}
