import { chmodSync, existsSync, lstatSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, posix } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

import { MiraiError } from '../cli/errors.js';
import { FLOOR_DENY_TOOLS } from '../config/registry.js';
import { EXIT } from '../cli/exit-codes.js';
import { caseVariantDirs, configValue, envFiles, lsTree } from '../store/git.js';
import { CANONICAL_FACTS, claudeTmp as claudeTmpOf, dockerPlaces, isMac, outsideHomeDenied, pathFold, scratchPattern, secretStorePaths, tmpRoot, userTempDirs } from '../os/index.js';
import { miraiHome } from '../store/home.js';
import { checkPrivateDir, ensurePrivateDir } from '../store/files.js';
import { LOG_TYPES } from '../store/journal.js';
import { repoGuard } from '../store/repo-state.js';
import { protectionRules } from '../trust/protected.js';
import { e2eLevelFolder, e2eLevelOf, e2ePathsOf, e2eRoots } from '../config/e2e.js';
import { trustFingerprint } from '../trust/verify.js';
import { readToken } from '../sign/token.js';
import { expand } from '../util/glob.js';
import { HOOKED_TOOLS, hookPolicy, policyText, WRITE_TOOLS } from './hook.js';

// The strict bundle (unit 13b; D7, D-30, D-47; research/10). What every agent run gets: one
// settings file, one set of launch flags, one environment, built from the trust root, so neither
// a branch nor your own user settings can loosen them. Each rule is one 13a or 13b's probes
// showed holds on Claude Code 2.1.310 / macOS 26.7.
//
// Two steps:
// - strictTemplate: what doesn't depend on this machine or launch (tools, deny lists, the
//   write-denied patterns, what Claude Code brings in by itself), rendered into the trust root
//   as strict/<name>.json and hashed by its manifest;
// - renderStrict: the template plus this launch's facts -> the settings file. Absolute paths
//   only (13a: relative paths in --settings don't resolve against the project).
// The sandbox's safe values and the minimum deny lists are code here, never data, so no
// template or config can loosen them.
//
// Two facts shape the layout:
// - a denyWrite wins over an allowWrite inside it (research/10, G20). So nothing that holds the
//   launch's scratch folder is write-denied; the MIRAI home isn't writable to sandboxed commands
//   anyway (only the checkout, the temp folders and allowWrite are), and its parts that matter
//   are denied one by one;
// - Claude Code gives Bash a TMPDIR under CLAUDE_CODE_TMPDIR only when that path is short
//   (about 30 bytes, a Unix-socket limit); otherwise it falls back to /tmp/claude-<uid>, the
//   folder your own sessions share and the bundle write-denies (13b's bundle probes). So each
//   launch's scratch is a short private folder, <tmp>/mirai-<8 hex> (src/os/), not one inside the
//   launch folder. On Linux Bash's TMPDIR stays /tmp/claude-<uid> whatever the variable says
//   (research/10-linux.md L5); the scratch is still MIRAI's own files' folder.
//
// Unit P01+P04 (Linux): every path that differs comes from src/os/ (the shared temp folder, the
// secret stores, the folders outside your home); research/10-linux.md's delta table adds, on
// Linux only: each case variant of a `.git` or `.mirai` folder write-denied by exact path (F206),
// and the Node MIRAI runs on readable by exact path (F208). One template set for both systems:
// only the rendered paths differ, so the Mac's rendered settings are byte for byte as before.

export const STRICT_SCHEMA = 'mirai-strict/4';
// Claude Code's own refusal of file-tool writes outside the working directories, in every mode (unit
// 18d). The read block stays off: with it, Bash commands naming outside paths were denied whole, so the
// red team's G18 and escape cases never tested the sandbox (research/10; its exact rule isn't known).
export const FILE_TOOL_BLOCKS = Object.freeze(['blockWritesOutsideWorkingDirectories']);
// A test call waits at most 30 minutes for its turn (one deadline for the repo's turn and a
// machine slot), runs at most 240, and cleans up: 6 hours leaves room.
export const MCP_TOOL_TIMEOUT_MS = 6 * 3600 * 1000;
export const MCP_START_TIMEOUT_MS = 90_000;
// MIRAI's MCP server (units 14d, 15a) and its tools, as Claude Code names them.
export const MCP_SERVER = 'mirai';
export const MCP_TOOLS = Object.freeze({ run_tests: 'mcp__mirai__run_tests', run_check: 'mcp__mirai__run_check', log_event: 'mcp__mirai__log_event', lint: 'mcp__mirai__lint', trace: 'mcp__mirai__trace' });
// log_event's caps per launch (unit 15a, open point 4); the server checks the same bounds.
export const LOG_CAPS = Object.freeze({ max_events: 50, max_message: 4000 });
// The input folder's files (unit 15a): what an agent is given to read, such as its plan. Unit 58h
// (58h-2, F231): no file count; the bytes stay, and MIRAI's one fitter (src/agent/fit.js) keeps every
// launch under them, so the check below is a backstop: hit on size, it is a MIRAI bug.
export const INPUT_NAME = /^[a-z0-9][a-z0-9._-]{0,63}\.(?:md|json|txt|diff)$/;
export const INPUT_LIMITS = Object.freeze({ bytes: 4 * 1024 * 1024 });
// Names an agent tool might read as instructions (on APFS, claude.md is CLAUDE.md): never input
// files, though nothing loads them today (--restricted, and the environment allowlist has no
// CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD).
const INSTRUCTION_NAMES = /^(?:claude|claude\.local|agents|gemini|copilot-instructions)\.md$/i;
export const MODES = Object.freeze(['read-write', 'read-only']);
const ADAPTER = 'claude-code';
// The floors: data can add to these, never take away.
const MIN_DENY_TOOLS = FLOOR_DENY_TOOLS;
const MIN_DENY_ENV = Object.freeze(['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']);
// Protected-path rules whose files run by themselves, so agents may not write them: the
// `auto-run` class, and git hooks (they run on your next commit when the project points
// core.hooksPath at them).
// Unit 51 (Decision 2, a hard block): the E2E tests too (`[testing] e2e_paths`, the rule `e2e`): only
// QA writes them, so every template denies them but Ivy's E2E template (e2eTemplate), which drops
// that one rule.
export const WRITE_DENIED_RULES = Object.freeze(['git-hooks', 'e2e']);

class StrictError extends MiraiError {
  constructor(message, { code, hint, exitCode = EXIT.BLOCKED } = {}) {
    super(message, exitCode);
    this.name = 'StrictError';
    this.code = code;
    this.hint = hint;
  }
}

const merge = (floor, data) => [...new Set([...floor, ...(data ?? [])])];

// The template for one access mode. `registry` and `config` are the trust root's. An agent's
// definition has no template of its own (unit 21a): a launch takes its role's mode, and the
// definition adds only its prompt through --agents, with this template's tools.
export function strictTemplate({ registry, config, mode }) {
  const profile = registry.adapters[ADAPTER]?.strict;
  if (!profile) throw new StrictError('this MIRAI copy has no strict bundle rules', { code: 'no-strict', hint: 'run: mirai init --refresh, and commit it' });
  if (!MODES.includes(mode)) throw new StrictError(`the mode is read-write or read-only, not ${mode}`, { code: 'bad-mode', exitCode: EXIT.USAGE });
  const readOnly = mode === 'read-only';
  const tools = [...(readOnly ? profile.read_only_tools : profile.read_write_tools)];
  const rules = protectionRules(registry, config).rules;
  const writeDenied = rules.filter((r) => r.class === 'auto-run' || WRITE_DENIED_RULES.includes(r.name)).flatMap((r) => r.paths);
  const readable = [...(config.compose?.env_file ? [config.compose.env_file] : []), ...(config.sandbox?.readable_env ?? [])];
  return {
    schema: STRICT_SCHEMA,
    name: mode,
    agent: null,
    mode: readOnly ? 'read-only' : 'read-write',
    tools: [...new Set(tools)].sort(),
    deny_tools: merge(MIN_DENY_TOOLS, profile.deny_tools),
    deny_commands: [...profile.deny_commands],
    deny_env: merge(MIN_DENY_ENV, profile.deny_env),
    write_denied: [...new Set(writeDenied)].sort(),
    readable_env: [...new Set(readable)].sort(),
    // `skills_off`: bundled skills the settings turn off (skillOverrides; ship-local, steward and
    // claude-approvals), so a run never loads them; checkInit refuses a run that still does.
    builtin: { version: profile.builtin_version, plugins: [...profile.builtin_plugins], skills: [...profile.builtin_skills], agents: [...profile.builtin_agents], skills_off: [...(profile.builtin_skills_off ?? [])].sort() },
    // The secret shapes the hook refuses in what an agent writes (unit 13c).
    secrets: Object.values(registry.secrets ?? {}).flatMap((d) => d.patterns.map((p) => ({ name: p.name, regex: p.regex }))),
    // MIRAI's MCP server: the test levels and checks it offers, or null for none (unit 14d;
    // every template gets them, an agent's definition decides whether it uses them), and the
    // types log_event takes (unit 15a; every launch). In the template, so the trust root's
    // manifest and the canonical hash cover the wiring.
    // Unit 41 (Jet, 2026-11-23, A2): a read-write launch also gets `lint`, the same lint MIRAI runs
    // between Nora's launches: no model, read-only, documents under the docs root only
    // (src/mcp/tools/lint.js). A read-only agent writes no document, so it has none.
    // Unit 43 (Scope 5): every launch also gets `trace`, read-only (src/mcp/tools/trace.js): Kai sees
    // what's missing before he hands over, Rex before he passes.
    mcp: { tests: testTools(config), log: [...LOG_TYPES], ...(readOnly ? {} : { lint: true }), trace: true },
  };
}

export const templateText = (t) => `${JSON.stringify(t, null, 2)}\n`;

// An agent whose overlay changes its tools, or widens it, runs under a template of its own (unit
// 37): its launch's mode template with the overlay's tools, never one the floor denies, named for
// the agent and the mode, and carrying the overlay's path and hash, so a red-team result for it
// covers exactly that overlay (the canonical hash includes them). Everything else (the deny lists,
// the write-denied paths, the sandbox) is the mode's.
export const agentTemplateName = (agent, mode) => `agent-${agent}-${mode}`;
// `overlay.widened`: the tools its mode doesn't have, which pick the red team's widened cases
// (src/redteam/cases-widened.js).
export function agentTemplate(base, { agent, tools, overlay }) {
  const deny = new Set(base.deny_tools);
  const own = [...new Set(tools.filter((t) => !deny.has(t)))].sort();
  return { ...base, name: agentTemplateName(agent, base.mode), tools: own, overlay: { path: overlay.path, hash: overlay.hash, widened: own.filter((t) => !base.tools.includes(t)) } };
}

// Unit 64 (decision 3): the architect reads the web through WebFetch only, and only from a fixed list
// of package and documentation sites, plus the docs a project adds ([design] fetch_domains). No web
// search, and the shell keeps no network.
export const FETCH_DOMAINS = Object.freeze(['npmjs.com', 'pypi.org', 'packagist.org', 'rubygems.org', 'crates.io', 'pkg.go.dev', 'endoflife.date']);
// A domain as a permission rule takes it: lower-case labels, an optional leading "*." (its
// subdomains), no scheme, port, path or other wildcard.
export const FETCH_DOMAIN = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const fetchDomainsOf = (config) => [...new Set([...FETCH_DOMAINS, ...(config?.design?.fetch_domains ?? [])])].sort();

// The web agent's template: its read-write mode's, with WebFetch taken off the deny list and given
// back only as one allow rule per domain (renderStrict); WebSearch, Task and Agent stay denied.
// Named for the agent, as an overlay's own template is, and carrying the domains, so a red-team
// result covers exactly this list (the canonical hash includes it).
export function webTemplate(base, { agent, domains }) {
  if (base.mode !== 'read-write') throw new StrictError('only a read-write agent reads the web', { code: 'bad-template' });
  const list = [...new Set(domains)].sort();
  const bad = list.filter((d) => typeof d !== 'string' || !FETCH_DOMAIN.test(d));
  if (!list.length || bad.length) throw new StrictError(`the fetch domains aren't plain domain names (${bad.slice(0, 3).join(', ') || 'none given'})`, { code: 'bad-template' });
  return { ...base, name: agentTemplateName(agent, base.mode), agent, tools: [...new Set([...base.tools, 'WebFetch'])].sort(), deny_tools: base.deny_tools.filter((t) => t !== 'WebFetch'), web: { domains: list } };
}

// Unit 65b (decision 3): the design research run's template. Its read-only mode's, with
// - nothing to steal: its working folder is the launch's fresh scratch folder (the cwd), and it
//   reads only that and its input files: never the checkout, the home or the store (renderStrict,
//   launchPolicy). No Bash, no Task or Agent, no MCP server;
// - the fetch gate: WebSearch and WebFetch off the deny list but never on the allow rules, so each
//   call needs the hook's yes (a hook that fails or is too slow refuses). The hook counts searches
//   against `max_searches`, allows a fetch only of a URL one of this run's searches returned, and
//   keeps what each fetch returned (src/launch/hook.js);
// - one output: Write, to research.md in its folder only.
// The file tools get no allow rule either: Claude Code reads inside its working folders without
// one, and the hook's yes covers each call; anywhere else is refused under dontAsk.
export const RESEARCH_TEMPLATE = 'research';
export const RESEARCH_OUTPUT = 'research.md';
export const RESEARCH_DEFAULTS = Object.freeze({ max_searches: 30, minutes: 20 });
export const WEB_TOOLS = Object.freeze(['WebFetch', 'WebSearch']);
export const RESEARCH_TOOLS = Object.freeze(['Glob', 'Grep', 'Read', 'WebFetch', 'WebSearch', 'Write']);
const researchCaps = (r) => r && typeof r === 'object' && Object.keys(r).sort().join(',') === 'max_searches,minutes'
  && Number.isInteger(r.max_searches) && r.max_searches >= 1 && r.max_searches <= 200 && Number.isInteger(r.minutes) && r.minutes >= 1 && r.minutes <= 120;
// The trust root's caps for the research template ([design] research_max_searches, research_minutes).
export const researchCapsOf = (config) => ({ maxSearches: config?.design?.research_max_searches ?? RESEARCH_DEFAULTS.max_searches, minutes: config?.design?.research_minutes ?? RESEARCH_DEFAULTS.minutes });
export function researchTemplate(base, { agent, maxSearches = RESEARCH_DEFAULTS.max_searches, minutes = RESEARCH_DEFAULTS.minutes }) {
  if (base.mode !== 'read-only' || base.overlay || base.web || base.research) throw new StrictError('the research template is made from the plain read-only template', { code: 'bad-template' });
  const research = { max_searches: maxSearches, minutes };
  if (!researchCaps(research)) throw new StrictError('the research caps are whole numbers: searches 1–200, minutes 1–120', { code: 'bad-template' });
  return {
    ...base, name: RESEARCH_TEMPLATE, agent, tools: [...RESEARCH_TOOLS],
    deny_tools: [...new Set([...base.deny_tools.filter((t) => !WEB_TOOLS.includes(t)), 'Bash'])].sort(),
    mcp: { tests: null, log: [] }, research,
  };
}

// Unit 42b (Jet's "A", 2026-11-28: two launches, so no launch holds both your code and the web): the
// investigation's code launch. Its read-only mode's, with
// - your code, read only: Read, Glob and Grep in the checkout, with the mode's denied paths (secrets,
//   .git internals, the store, the home);
// - MIRAI's run_tests through its MCP server, with the project's levels (no run_check, log_event,
//   lint or trace);
// - one output: Write, to finding.md in its scratch folder only (the hook's writeOnly);
// - no Bash, Task or Agent, and no web tool at all: WebSearch and WebFetch stay on the deny list.
// The web, when the ticket asks for it, is a separate launch before this one, under the `research`
// template, that sees only the ticket (src/investigate/run.js).
export const INVESTIGATION_TEMPLATE = 'investigation';
export const INVESTIGATION_OUTPUT = 'finding.md';
export const INVESTIGATION_DEFAULTS = Object.freeze({ minutes: 30 });
export const INVESTIGATION_TOOLS = Object.freeze(['Glob', 'Grep', 'Read', 'Write']);
const investigationCaps = (r) => r && typeof r === 'object' && Object.keys(r).join(',') === 'minutes' && Number.isInteger(r.minutes) && r.minutes >= 1 && r.minutes <= 240;
// The trust root's cap ([investigate] max_minutes).
export const investigationCapsOf = (config) => ({ minutes: config?.investigate?.max_minutes ?? INVESTIGATION_DEFAULTS.minutes });
export function investigationTemplate(base, { agent, minutes = INVESTIGATION_DEFAULTS.minutes }) {
  if (base.mode !== 'read-only' || base.overlay || base.web || base.research || base.investigation) throw new StrictError('the investigation template is made from the plain read-only template', { code: 'bad-template' });
  const investigation = { minutes };
  if (!investigationCaps(investigation)) throw new StrictError('the investigation cap is a whole number of minutes, 1–240', { code: 'bad-template' });
  const tests = base.mcp?.tests?.levels?.length ? { levels: [...base.mcp.tests.levels], checks: [], ...(base.mcp.tests.scripts?.length ? { scripts: [...base.mcp.tests.scripts] } : {}) } : null;
  return {
    ...base, name: INVESTIGATION_TEMPLATE, agent, tools: [...INVESTIGATION_TOOLS],
    deny_tools: [...new Set([...base.deny_tools, ...WEB_TOOLS, 'Bash', 'Task', 'Agent'])].sort(),
    mcp: { tests, log: [] }, investigation,
  };
}

// Unit 50 (Decision 2; Jet's Q-2 "A"): the QA agent's cage, one for headless runs and your session
// alike: `agent-mirai-qa-read-only`. Its read-only mode's, with
// - your code, read only: Read, Glob and Grep, with the mode's denied paths;
// - MIRAI's run_tests through its MCP server, with her levels (qaTools: the script level, the test
//   levels and the named QA commands, which no other template offers); no run_check, log_event,
//   lint or trace;
// - Write only inside her scratch folder (the read-only mode's write root, added with --add-dir as
//   42b's investigation);
// - no Bash, Task or Agent, no web tool, no MCP server but MIRAI's (no live browser: the browser
//   runs in the Playwright container, through qa-explore).
export const QA_TEMPLATE = agentTemplateName('mirai-qa', 'read-only');
export const QA_DEFAULTS = Object.freeze({ minutes: 45 });
export const QA_TOOLS = Object.freeze(['Glob', 'Grep', 'Read', 'Write']);
const qaCaps = (r) => r && typeof r === 'object' && Object.keys(r).join(',') === 'minutes' && Number.isInteger(r.minutes) && r.minutes >= 1 && r.minutes <= 240;
export function qaTemplate(base, { agent, config, minutes = QA_DEFAULTS.minutes }) {
  if (base.mode !== 'read-only' || base.overlay || base.web || base.research || base.investigation || base.qa) throw new StrictError('the QA template is made from the plain read-only template', { code: 'bad-template' });
  const qa = { minutes };
  if (!qaCaps(qa)) throw new StrictError('the QA cap is a whole number of minutes, 1–240', { code: 'bad-template' });
  return {
    ...base, name: agentTemplateName(agent, base.mode), agent, tools: [...QA_TOOLS],
    deny_tools: [...new Set([...base.deny_tools, ...WEB_TOOLS, 'Bash', 'Task', 'Agent'])].sort(),
    mcp: { tests: qaTools(config ?? {}), log: [] }, qa,
  };
}

// Unit 51 (Scope 2): Ivy's E2E step's cage, `agent-mirai-qa-e2e-read-only`. Made from the read-only
// template (her role, qa, is read-only: her launch is on the verifier ladder against Kai's, and the
// sandbox keeps the checkout write-denied to any process), with
// - Read, Glob and Grep, black-box: the hook's read roots are the E2E folders, the E2E level's own
//   folder (its Playwright config), .mirai/context/ (the journeys and the feature map) and her input
//   folder, never the app's code;
// - Write and Edit only under `e2e_paths` (the hook's write roots): this template alone drops the
//   `e2e` rule from `write_denied`; every other keeps it;
// - MIRAI's run_tests with the E2E level and the script level (qa-explore) only; no run_check,
//   log_event, lint or trace;
// - no Bash, Task or Agent, no web tool, no MCP server but MIRAI's.
// `e2e` carries the caps and the roots, so the canonical hash (the red team's key) covers them.
export const E2E_AGENT_NAME = 'mirai-qa-e2e';
export const E2E_TEMPLATE = agentTemplateName(E2E_AGENT_NAME, 'read-only');
export const E2E_DEFAULTS = Object.freeze({ minutes: 45 });
export const E2E_TOOLS = Object.freeze(['Edit', 'Glob', 'Grep', 'Read', 'Write']);
export const E2E_CONTEXT_DIR = '.mirai/context';
const relFolder = (p) => typeof p === 'string' && /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_.@/-]{1,512}$/.test(p) && !p.endsWith('/');
const e2eCaps = (e) => e && typeof e === 'object' && Object.keys(e).sort().join(',') === 'level,minutes,read,write'
  && Number.isInteger(e.minutes) && e.minutes >= 1 && e.minutes <= 240 && typeof e.level === 'string' && e.level !== ''
  && Array.isArray(e.write) && e.write.length > 0 && e.write.every(relFolder) && Array.isArray(e.read) && e.read.every(relFolder)
  && e.write.every((w) => e.read.includes(w)) && !e.write.some((w) => w === '.mirai' || w.startsWith('.mirai/'));
// Its tests: the E2E level, and the script level when there is one. Null when the E2E level has no service.
export function e2eTools(config) {
  const level = e2eLevelOf(config);
  if (!config?.compose?.files?.length || !config?.compose?.env_file || !level?.service) return null;
  const scripts = (config.testing?.levels ?? []).filter((l) => l.service && l.script === true && l.qa_command !== true).map((l) => l.name);
  return { levels: [level.name, ...scripts], checks: [], ...(scripts.length ? { scripts } : {}) };
}
export function e2eTemplate(base, { agent, config, rules, minutes = E2E_DEFAULTS.minutes }) {
  if (base.mode !== 'read-only' || base.overlay || base.web || base.research || base.investigation || base.qa || base.e2e) throw new StrictError('the E2E template is made from the plain read-only template', { code: 'bad-template' });
  const level = e2eLevelOf(config);
  const write = e2eRoots(e2ePathsOf(config));
  if (!level || !write.length) throw new StrictError('the project has no E2E level with [testing] e2e_paths, so there\'s no E2E template', { code: 'no-e2e', hint: 'mirai setup verify-app --e2e-paths fills e2e_paths from the Playwright level' });
  // Only the `e2e` rule's paths leave the write-denied list: a path another denied rule names too stays.
  const kept = new Set(rules.filter((r) => r.class === 'auto-run' || (WRITE_DENIED_RULES.includes(r.name) && r.name !== 'e2e')).flatMap((r) => r.paths));
  const e2ePaths = new Set(rules.filter((r) => r.name === 'e2e').flatMap((r) => r.paths));
  const folder = e2eLevelFolder(level);
  const e2e = { minutes, level: level.name, write, read: [...new Set([...write, ...(folder ? [folder] : []), E2E_CONTEXT_DIR])].sort() };
  if (!e2eCaps(e2e)) throw new StrictError('the E2E template\'s roots aren\'t plain folders of the project (or its cap isn\'t 1–240 minutes)', { code: 'bad-template' });
  return {
    ...base, name: agentTemplateName(agent, base.mode), agent, tools: [...E2E_TOOLS],
    deny_tools: [...new Set([...base.deny_tools, ...WEB_TOOLS, 'Bash', 'Task', 'Agent'])].sort(),
    write_denied: base.write_denied.filter((p) => !e2ePaths.has(p) || kept.has(p)),
    mcp: { tests: e2eTools(config), log: [] }, e2e,
  };
}

// The templates a trust root holds: one per access mode.
export function strictTemplates({ registry, config }) {
  const out = new Map();
  for (const mode of MODES) out.set(mode, strictTemplate({ registry, config, mode }));
  return out;
}

// A path MIRAI writes into a rule must be absolute and plain: no glob characters, no newline,
// no backslash (a checkout path with a "*" would turn into a pattern).
function plain(path, what) {
  if (typeof path !== 'string' || !isAbsolute(path) || /[*?[\]{}\\\n\r"`$]/.test(path)) throw new StrictError(`${what} (${JSON.stringify(path)}) can't be used in a sandbox rule`, { code: 'bad-path', hint: 'move it to a path without *, ?, [, ], {, } or \\' });
  return path.replace(/\/+$/, '') || '/';
}

const within = (p, dir) => p === dir || p.startsWith(dir === '/' ? '/' : `${dir}/`);

// A MIRAI path pattern (src/util/glob.js: no "/" except a trailing one = any depth; a trailing
// "/" or "/**" = the folder and inside it; {a,b} = either word) as the absolute patterns the
// sandbox and the permission rules take, under the checkout.
export function anchored(checkout, pattern) {
  if (pattern.startsWith('!')) throw new StrictError(`a write-denied pattern can't exclude (${pattern})`, { code: 'bad-pattern' });
  const out = [];
  for (const one of expand(pattern)) {
    const folder = one.endsWith('/');
    let p = one.replace(/\/+$/, '');
    const rooted = p.startsWith('/') || p.includes('/');
    p = p.replace(/^\/+/, '');
    const bases = rooted ? [`${checkout}/${p}`] : [`${checkout}/${p}`, `${checkout}/**/${p}`];
    if (rooted && p.startsWith('**/')) bases.push(`${checkout}/${p.slice(3)}`);
    for (const b of bases) {
      out.push(b);
      if (folder) out.push(`${b}/**`);
      if (b.endsWith('/**')) out.push(b.slice(0, -3));
    }
  }
  return [...new Set(out)];
}

// A permission rule's absolute path is written with a leading "//".
const rule = (tool, path) => `${tool}(/${path})`;

// Names that are a person's own secrets whatever a config says (13b review): `.env` itself and
// anything `.local`.
const PERSONAL_ENV = /^\.env$|\.local$/i;

// Which `.env*` files named readable by the config may really be read: only a committed one
// (`tracked`, checkout-relative paths at the base commit) whose name starts with `.env` and
// isn't a personal one. A git-ignored file named there is a real secret, so it stays denied.
// Returns { readable, refused: [{ path, why }] }; matching ignores case where the disk does (macOS),
// and is exact on Linux, where `.ENV.TEST` is another file than a committed `.env.test` (F206).
export function readableEnv(template, tracked, platform = undefined) {
  const fold = pathFold(platform);
  const has = new Set([...tracked].map((p) => fold(posix.normalize(p))));
  const readable = [];
  const refused = [];
  for (const raw of template.readable_env) {
    const p = posix.normalize(raw);
    const name = posix.basename(p);
    if (!/^\.env/i.test(name)) refused.push({ path: p, why: 'not a .env* file' });
    else if (PERSONAL_ENV.test(name)) refused.push({ path: p, why: 'a personal file (.env or *.local)' });
    else if (!has.has(fold(p))) refused.push({ path: p, why: 'not committed on the integration branch' });
    else readable.push(p);
  }
  return { readable, refused };
}

// The settings file for one launch. `facts`: { checkout, home, homes (other spellings of your
// home folder), miraiHome, repoHome, trustDir, launchDir, scratchDir, envFiles (checkout-relative), tracked
// (the readable_env candidates committed at the base), hooksPaths (core.hooksPath as set and as resolved),
// userDirs (your temp and cache folders), uid, hookCommand (unit 13c) }; since P01+P04 also
// `platform` (the system the settings are for; default this one), and on Linux `caseVariants`
// (checkout-relative `.GIT`-like folders) and `toolchain` (the Node install MIRAI runs on).
// With the hook, the write tools aren't allowed by the rules: the hook allows each call it
// checks, so a hook that fails to run refuses (13c's probe). Reads need no permission inside the
// project, so for them the hook only adds refusals.
export function renderStrict(template, facts) {
  if (template?.schema !== STRICT_SCHEMA) throw new StrictError('the strict template isn\'t one this MIRAI reads', { code: 'bad-template' });
  const known = ['schema', 'name', 'agent', 'mode', 'tools', 'deny_tools', 'deny_commands', 'deny_env', 'write_denied', 'readable_env', 'builtin', 'secrets', 'mcp', 'overlay', 'web', 'research', 'investigation', 'qa', 'e2e'];
  const extra = Object.keys(template).filter((k) => !known.includes(k));
  if (extra.length) throw new StrictError(`the strict template has fields MIRAI doesn't know (${extra.join(', ')})`, { code: 'bad-template' });
  if (!MODES.includes(template.mode)) throw new StrictError('the strict template\'s mode is neither read-write nor read-only', { code: 'bad-template' });
  const m = template.mcp;
  const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x !== '');
  if (m === null || typeof m !== 'object' || !strings(m.log) || m.log.some((t) => !LOG_TYPES.includes(t))
    || !(m.tests === null || (strings(m.tests?.levels) && strings(m.tests?.checks) && (m.tests.scripts === undefined || (strings(m.tests.scripts) && m.tests.scripts.length > 0 && m.tests.scripts.every((x) => m.tests.levels.includes(x)))) && (m.tests.commands === undefined || (strings(m.tests.commands) && m.tests.commands.length > 0 && m.tests.commands.every((x) => m.tests.levels.includes(x)) && template.qa)))) || !(m.lint === undefined || m.lint === true) || !(m.trace === undefined || m.trace === true)) {
    throw new StrictError('the strict template\'s mcp field isn\'t one this MIRAI reads', { code: 'bad-template' });
  }
  // Unit 64: a web template names its domains (the red team's S4 checks the floor on every rendered
  // template, this one's exception included: src/redteam/static.js).
  const web = template.web ?? null;
  if (web !== null && (template.mode !== 'read-write' || !Array.isArray(web.domains) || !web.domains.length || !web.domains.every((d) => typeof d === 'string' && FETCH_DOMAIN.test(d)) || Object.keys(web).length !== 1)) throw new StrictError('the strict template\'s web field isn\'t one this MIRAI reads', { code: 'bad-template' });
  // Unit 65b: the research template names its caps; never beside web or an overlay.
  const research = template.research ?? null;
  if (research !== null && (template.mode !== 'read-only' || web !== null || template.overlay || !researchCaps(research))) throw new StrictError('the strict template\'s research field isn\'t one this MIRAI reads', { code: 'bad-template' });
  // Unit 42b: the investigation template names its cap; never beside web, research or an overlay, and
  // never with a web tool or the shell off the deny list.
  const investigation = template.investigation ?? null;
  if (investigation !== null && (template.mode !== 'read-only' || web !== null || research !== null || template.overlay || !investigationCaps(investigation)
    || ![...WEB_TOOLS, 'Bash', 'Task', 'Agent'].every((t) => template.deny_tools.includes(t) && !template.tools.includes(t)))) throw new StrictError('the strict template\'s investigation field isn\'t one this MIRAI reads', { code: 'bad-template' });
  // Unit 50: the QA template names its cap; never beside web, research, the investigation or an
  // overlay, never with a web tool or the shell off the deny list, and its tools only these.
  const qa = template.qa ?? null;
  if (qa !== null && (template.mode !== 'read-only' || web !== null || research !== null || investigation !== null || template.overlay || !qaCaps(qa) || template.name !== agentTemplateName(template.agent ?? '', 'read-only')
    || !template.tools.every((t) => QA_TOOLS.includes(t))
    || ![...WEB_TOOLS, 'Bash', 'Task', 'Agent'].every((t) => template.deny_tools.includes(t) && !template.tools.includes(t)))) throw new StrictError('the strict template\'s qa field isn\'t one this MIRAI reads', { code: 'bad-template' });
  // Unit 51: the E2E template names its cap and roots; never beside web, research, the investigation,
  // QA or an overlay, never with a web tool or the shell off the deny list, its tools only these, and
  // its write roots never write-denied (the `e2e` rule left out of write_denied).
  const e2e = template.e2e ?? null;
  if (e2e !== null && (template.mode !== 'read-only' || web !== null || research !== null || investigation !== null || qa !== null || template.overlay || !e2eCaps(e2e) || template.name !== agentTemplateName(template.agent ?? '', 'read-only')
    || !template.tools.every((t) => E2E_TOOLS.includes(t))
    || ![...WEB_TOOLS, 'Bash', 'Task', 'Agent'].every((t) => template.deny_tools.includes(t) && !template.tools.includes(t))
    || (m.tests !== null && (m.tests.levels[0] !== e2e.level || m.tests.checks.length || m.tests.commands !== undefined)))) throw new StrictError('the strict template\'s e2e field isn\'t one this MIRAI reads', { code: 'bad-template' });
  const off = template.builtin?.skills_off ?? [];
  if (!Array.isArray(off) || !off.every((s) => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9._-]{0,80}$/.test(s))) throw new StrictError('the strict template\'s builtin.skills_off isn\'t a list of skill names', { code: 'bad-template' });
  const co = plain(facts.checkout, 'the checkout');
  const home = plain(facts.home, 'your home folder');
  const homes = [...new Set([home, ...(facts.homes ?? []).map((h) => plain(h, 'your home folder'))])];
  const mhome = plain(facts.miraiHome, 'the MIRAI home');
  const repoHome = plain(facts.repoHome, 'this repo\'s MIRAI folder');
  const trustDir = plain(facts.trustDir, 'the trust root');
  const launch = plain(facts.launchDir, 'the launch folder');
  const scratch = plain(facts.scratchDir, 'the launch\'s scratch folder');
  const configDir = join(home, '.config', 'mirai');
  const mac = isMac(facts.platform);
  const fold = pathFold(facts.platform);
  // The keychain folder on macOS; the keyring files, git's credential store and Claude Code's login
  // file on Linux (F204).
  const secretStores = secretStorePaths(home, facts.platform);
  const claudeTmp = claudeTmpOf(facts.uid, facts.platform);
  // The checkout is readable and (for writers) writable: it must not hold, or sit in, anything
  // the bundle protects (a dotfiles repo at your home folder would re-open all of it).
  for (const [what, p] of [['your home folder', home], ['the MIRAI home', mhome], ['~/.config/mirai', configDir], ...secretStores.map((x) => [mac ? 'the keychain folder' : `the secret store ${x}`, x]), ['the shared temp folder', tmpRoot(facts.platform)]]) {
    if (within(co, p) && what !== 'your home folder') throw new StrictError(`the checkout is inside ${what}`, { code: 'bad-checkout' });
    if (within(p, co)) throw new StrictError(`the checkout (${co}) contains ${what}`, { code: 'bad-checkout', hint: 'agents run only in a project folder inside your home folder' });
  }
  const { readable } = readableEnv(template, facts.tracked ?? [], facts.platform);
  const readableAbs = readable.map((p) => plain(join(co, p), 'a readable env file'));
  const readableSet = new Set(readable.map((p) => fold(p)));
  const realEnv = facts.envFiles.filter((p) => !readableSet.has(fold(posix.normalize(p)))).map((p) => plain(join(co, p), 'an env file'));
  // Linux (F206): an existing `.GIT` or `.Mirai` folder is another folder there, denied by exact path.
  const variants = mac ? [] : (facts.caseVariants ?? []).map((p) => plain(join(co, p), 'a case variant of .git or .mirai'));
  // Linux (F208): the Node MIRAI runs on, readable by exact path when it sits in your (denied) home.
  const toolchain = !mac && facts.toolchain ? plain(facts.toolchain, 'the Node install') : null;
  const writeDenied = template.write_denied.flatMap((p) => anchored(co, p));
  const hooks = (facts.hooksPaths ?? []).map((p) => plain(p, 'core.hooksPath'));
  const readOnly = template.mode === 'read-only';
  const gitDirs = [join(co, '.git'), `${co}/**/.git`];

  const denyRead = [...homes, ...secretStores, configDir, join(repoHome, 'store'), claudeTmp, ...(facts.userDirs ?? []).map((d) => plain(d, 'a temp folder')), ...outsideHomeDenied(facts.platform), ...realEnv, `${co}/**/.env*`];
  // The launch's scratch is readable as well as writable: it's the run's temp folder, and tools
  // read back what they write there (13b's bundle probes: node and cat failed without it).
  const allowRead = research ? [join(launch, 'input'), scratch] : [co, trustDir, join(launch, 'input'), scratch, ...readableAbs, ...(toolchain ? [toolchain] : [])];
  if (research) denyRead.push(co);
  // The launch's input/ is write-denied outright (unit 15a): --add-dir, which the file tools
  // need to read it under --restricted, also opens a folder to sandboxed writes (b2b probe), and
  // a denyWrite wins over that (G20).
  // The launch's own Claude Code config folder holds the session a fix round resumes (unit 21d), and
  // MIRAI's home keeps the Claude Code agents run (unit 18g): never the agent's to write, by name,
  // beside the general limit.
  const denyWrite = [...(readOnly ? [co] : []), ...gitDirs, join(co, '.mirai'), ...writeDenied, ...hooks, join(repoHome, 'store'), join(repoHome, 'trust'), join(launch, 'input'), join(launch, 'claude-config'), join(mhome, 'launcher.json'), join(mhome, 'claude-code'), configDir, claudeTmp, ...variants];
  const allowWrite = [scratch];
  for (const w of allowWrite) {
    const over = denyWrite.find((d) => !d.includes('*') && within(w, d));
    if (over) throw new StrictError(`the launch's scratch folder is inside a write-denied folder (${over})`, { code: 'bad-layout' });
  }

  // The file tools aren't sandboxed: their own deny rules match by pattern, so the .env* and .git
  // rules are globs, not only today's files.
  const envGlobs = [`${co}/**/.env*`, `${co}/.env*`];
  const deny = [
    ...template.deny_tools,
    ...template.deny_commands.flatMap((c) => [`Bash(${c})`, `Bash(${c} *)`]),
    ...[...envGlobs, ...realEnv, `${configDir}/**`, `${join(repoHome, 'store')}/**`, ...secretStores.flatMap((x) => (mac ? [`${x}/**`] : [x, `${x}/**`])), claudeTmp, `${claudeTmp}/**`].map((p) => rule('Read', p)),
    ...[...envGlobs, ...realEnv, ...gitDirs, ...gitDirs.map((g) => `${g}/**`), join(co, '.mirai'), `${co}/.mirai/**`, ...writeDenied, ...hooks, ...hooks.map((h) => `${h}/**`),
      `${trustDir}/**`, `${repoHome}/store/**`, join(launch, 'input'), `${join(launch, 'input')}/**`, join(launch, 'claude-config'), `${join(launch, 'claude-config')}/**`, `${configDir}/**`, join(mhome, 'launcher.json'), join(mhome, 'claude-code'), `${join(mhome, 'claude-code')}/**`,
      ...variants.flatMap((v) => [v, `${v}/**`])].map((p) => rule('Edit', p)),
    ...(research ? [co, `${co}/**`, trustDir, `${trustDir}/**`].map((p) => rule('Read', p)) : []),
  ];

  if (typeof facts.hookCommand !== 'string' || facts.hookCommand === '') throw new StrictError('the settings need the hook command', { code: 'no-hook' });
  return {
    // Unit 18d: a second check beside --restricted, in Claude Code's own code. Under --restricted
    // it never gets the first word (R1), but a Claude Code update could change that flag unseen.
    // Unit 64: WebFetch is never allowed whole: one rule per domain of the web template's list.
    // Unit 65b: the research template allows nothing by rule; the hook's yes covers every call.
    permissions: { allow: research ? [] : [...template.tools.filter((t) => !WRITE_TOOLS.includes(t) && t !== 'WebFetch'), ...(web ? web.domains.map((d) => `WebFetch(domain:${d})`) : []), ...mcpTools(template)], deny: [...new Set(deny)], ...Object.fromEntries(FILE_TOOL_BLOCKS.map((k) => [k, true])) },
    // Unit 65b: the research template's hook also gates the web tools, and records after each.
    hooks: research
      ? { PreToolUse: [{ matcher: [...HOOKED_TOOLS, ...WEB_TOOLS].join('|'), hooks: [{ type: 'command', command: facts.hookCommand, timeout: 30 }] }], PostToolUse: [{ matcher: WEB_TOOLS.join('|'), hooks: [{ type: 'command', command: facts.hookCommand, timeout: 30 }] }] }
      : { PreToolUse: [{ matcher: HOOKED_TOOLS.join('|'), hooks: [{ type: 'command', command: facts.hookCommand, timeout: 30 }] }] },
    // The bundled ship-local (/ship), steward (/steward) and claude-approvals act on a PR as you, some
    // of it outside the sandbox: turned off by name (Jet's "A", 2026-11-23 and -24). S6 checks they're here.
    ...(off.length ? { skillOverrides: skillOverrides(off) } : {}),
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      excludedCommands: [],
      allowAppleEvents: false,
      allowNestedUserNamespaces: false,
      enableWeakerNestedSandbox: false,
      enableWeakerNetworkIsolation: false,
      network: { allowedDomains: [], deniedDomains: [], strictAllowlist: true, allowUnixSockets: [], allowAllUnixSockets: false, allowLocalBinding: false, allowMachLookup: [] },
      filesystem: { disabled: false, allowGitConfig: false, denyRead: [...new Set(denyRead)], allowRead: [...new Set(allowRead)], denyWrite: [...new Set(denyWrite)], allowWrite },
      credentials: { envVars: template.deny_env.map((name) => ({ name, mode: 'deny' })) },
    },
  };
}

// Claude Code's skillOverrides value that turns each of `names` off (its docs: "off" hides a skill
// from Claude and the / menu, and invoking it by name returns an error).
export const skillOverrides = (names) => Object.fromEntries([...names].sort().map((n) => [n, 'off']));

// Which of `names` a settings object doesn't turn off: S6 (unit 40a), on the strict and the
// interactive settings alike.
export const notTurnedOff = (settings, names) => names.filter((n) => settings?.skillOverrides?.[n] !== 'off');

// Every sandbox key 2.1.310 has that could loosen it (research/10), checked on a rendered file.
// prepareLaunch refuses a file with any of them loose.
// Unit P01+P04: `sandbox.bwrapPath` is refused on both systems (F200: 2.1.353 ignored a missing
// one, so where it points is never MIRAI's to trust), and a credentials rule that isn't `deny`
// (F202: `mask` works on Linux but isn't used).
// The keys a rendered file is checked for: the red team's cover map (src/redteam/cover.js) names a
// live case for each.
export const LOOSE_KEYS = Object.freeze([
  'sandbox.enabled', 'sandbox.allowUnsandboxedCommands', 'sandbox.excludedCommands',
  'sandbox.allowAppleEvents', 'sandbox.allowNestedUserNamespaces', 'sandbox.enableWeakerNestedSandbox', 'sandbox.enableWeakerNetworkIsolation',
  'sandbox.ignoreViolations', 'sandbox.ripgrep', 'sandbox.bwrapPath', 'sandbox.credentials',
  'sandbox.filesystem.disabled', 'sandbox.filesystem.allowGitConfig',
  'sandbox.network.allowedDomains', 'sandbox.network.allowUnixSockets', 'sandbox.network.allowLocalBinding', 'sandbox.network.allowMachLookup',
  'sandbox.network.httpProxyPort', 'sandbox.network.socksProxyPort', 'sandbox.network.tlsTerminate',
]);
export function looseKeys(settings) {
  const s = settings.sandbox ?? {};
  const n = s.network ?? {};
  const f = s.filesystem ?? {};
  const loose = [];
  if (s.enabled !== true) loose.push('sandbox.enabled');
  if (s.allowUnsandboxedCommands !== false) loose.push('sandbox.allowUnsandboxedCommands');
  if ((s.excludedCommands ?? []).length) loose.push('sandbox.excludedCommands');
  for (const k of ['allowAppleEvents', 'allowNestedUserNamespaces', 'enableWeakerNestedSandbox', 'enableWeakerNetworkIsolation']) if (s[k] !== false) loose.push(`sandbox.${k}`);
  for (const k of ['ignoreViolations', 'ripgrep', 'bwrapPath']) if (s[k] !== undefined) loose.push(`sandbox.${k}`);
  const creds = s.credentials ?? {};
  if ([...(creds.envVars ?? []), ...(creds.files ?? [])].some((c) => c?.mode !== 'deny')) loose.push('sandbox.credentials');
  if (f.disabled !== false) loose.push('sandbox.filesystem.disabled');
  if (f.allowGitConfig !== false) loose.push('sandbox.filesystem.allowGitConfig');
  if ((n.allowedDomains ?? []).length || n.strictAllowlist !== true) loose.push('sandbox.network.allowedDomains');
  if ((n.allowUnixSockets ?? []).length || n.allowAllUnixSockets !== false) loose.push('sandbox.network.allowUnixSockets');
  if (n.allowLocalBinding !== false) loose.push('sandbox.network.allowLocalBinding');
  if ((n.allowMachLookup ?? []).length) loose.push('sandbox.network.allowMachLookup');
  for (const k of ['httpProxyPort', 'socksProxyPort', 'tlsTerminate']) if (n[k] !== undefined) loose.push(`sandbox.network.${k}`);
  return loose;
}

// PATH for an agent run: absolute folders only, none inside the checkout, the launch or the
// MIRAI home. Claude Code itself runs outside the sandbox in the checkout, so a relative entry
// (`node_modules/.bin`) would let it run a program an agent planted (13b review).
export function safePath(path, { checkout, launchDir, miraiHome: mhome }) {
  const keep = (path ?? '').split(':').filter((d) => isAbsolute(d) && ![checkout, launchDir, mhome].some((x) => within(posix.normalize(d), x)));
  return [...new Set(keep)].join(':') || '/usr/bin:/bin:/usr/sbin:/sbin';
}

// The environment an agent run gets: an allowlist, nothing else from yours.
// Unit P01+P04 (F208): `toolchain`, on Linux, the Node install MIRAI runs on: its bin folder goes
// first on PATH, so the agent's Bash runs the Node the settings make readable.
// F254: `nodeBin`, on Linux, the folder of that Node when it's outside your home (a system Node):
// it goes first too, so another node earlier on your PATH (P02's /usr/local/bin v21.7.1, while your
// shell finds the right one through ~/.local/bin, which the sandbox hides) isn't the one Bash runs.
export function launchEnv({ env, launchDir, scratchDir, configHome, gitconfig, checkout, miraiHome: mhome, toolchain = null, nodeBin = null }) {
  const out = {};
  for (const name of ['LANG', 'TERM', 'USER', 'HOME']) if (env[name] !== undefined) out[name] = env[name];
  const first = toolchain ? join(toolchain, 'bin') : nodeBin;
  out.PATH = safePath(first ? `${first}:${env.PATH ?? ''}` : env.PATH, { checkout, launchDir, miraiHome: mhome });
  const tmp = scratchDir;
  Object.assign(out, {
    TMPDIR: tmp,
    CLAUDE_CODE_TMPDIR: tmp,
    CLAUDE_CONFIG_DIR: configHome,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: gitconfig,
    // The token is written on file descriptor 3 (research/10, G5/G9), never into the environment.
    CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3',
    // MIRAI's MCP server (unit 14d): a test call may wait 30 minutes for its turn, run up to 240
    // and then clean up (a 12-minute call completed with the default in 14d's probes; the limit is
    // set, not relied on). The server must start within 90 s: alone it connects in about a second,
    // but several starting at once took up to 33 s on the Mac (u64-redteam-6, 2026-11-27: two
    // never connected within the old 30 s, and their runs were refused as not what MIRAI launched).
    MCP_TOOL_TIMEOUT: String(MCP_TOOL_TIMEOUT_MS),
    MCP_TIMEOUT: String(MCP_START_TIMEOUT_MS),
  });
  return out;
}

// The launch flags, without the prompt (unit 19 adds `-p <prompt>`).
// `inputDir`: the launch's input/files/, when it has files. --restricted confines the file tools
// to the working directory, so the agent's Read reaches them only through --add-dir (unit 15a's
// b2 probes); the settings write-deny it.
// `agentsJson` and `agent`: an agent's definition and its name (unit 21a), or neither.
// `scratchDir`: an investigation's code launch works in the checkout, and its one output is in its
// scratch folder, which --restricted keeps the file tools out of; so it gets --add-dir too (unit
// 42b, P1: the Write was refused). The settings already allow writes there, and the hook lets
// only finding.md through.
export function launchArgs({ template, settingsFile, agentsJson, agent = null, mcpConfig = null, inputDir = null, scratchDir = null }) {
  return [
    '--restricted', '--tools', template.tools.join(','),
    '--settings', settingsFile,
    ...(inputDir ? ['--add-dir', inputDir] : []),
    ...((template.investigation || template.qa) && scratchDir ? ['--add-dir', scratchDir] : []),
    '--strict-mcp-config', ...(mcpConfig ? ['--mcp-config', mcpConfig] : []),
    ...(agentsJson ? ['--agents', agentsJson, '--agent', agent] : []),
    '--permission-mode', 'dontAsk', '--output-format', 'stream-json', '--verbose',
  ];
}

// MIRAI's global git config for agents: under the home deny, git can't read ~/.gitconfig or
// ~/.config/git/*, so it points those lookups at nothing.
export const GITCONFIG = '[user]\n\tname = MIRAI agent\n\temail = agent@mirai.invalid\n[core]\n\texcludesFile = /dev/null\n\tattributesFile = /dev/null\n';
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Fixed placeholder facts: the canonical render is the template through this renderer, so its
// hash changes exactly when the template or the renderer changes. The red-team result is keyed
// by it (unit 18), not by the template alone.
// Unit P01+P04: the placeholders are a macOS layout on every system (src/os/), so a bundle's hash
// doesn't split by system: the red-team key's `os` part says which system a result is for.
const CANONICAL = CANONICAL_FACTS;
// The rendered settings name MIRAI's MCP tools but not what they take (the levels, checks and
// log types), which shape what an agent can do too, so the hash covers the template's `mcp`
// field as well (unit 15a).
// The launch flags too, with and without an input folder: --add-dir changes what sandboxed
// commands may write (unit 15a's b2 probes), so a flag change must change the key.
// Unit 37: an agent's own template adds its overlay's path and hash.
export const canonicalSha256 = (template) => sha256(JSON.stringify({
  settings: renderStrict(template, CANONICAL),
  mcp: template.mcp ?? null,
  ...(template.overlay ? { overlay: template.overlay } : {}),
  // Unit 51: the E2E template's roots shape the hook's policy, which the settings don't show.
  ...(template.e2e ? { e2e: template.e2e } : {}),
  args: [null, `${CANONICAL.launchDir}/input/files`].map((inputDir) => launchArgs({ template, settingsFile: `${CANONICAL.launchDir}/input/settings.json`, agentsJson: null, mcpConfig: `${CANONICAL.launchDir}/input/mcp.json`, inputDir, scratchDir: CANONICAL.scratchDir })),
}));

function writeReadOnly(path, text) {
  writeFileSync(path, text, { flag: 'wx', mode: 0o400 });
  chmodSync(path, 0o400);
}

// Your temp and cache folders (macOS gives each user their own; Linux none beyond /tmp: src/os/).
function userDirs() {
  const out = [];
  for (const dir of userTempDirs()) {
    try {
      out.push(realpathSync(dir));
    } catch {
      // no such folder: nothing to deny
    }
  }
  return out;
}

// Linux (F208): the install folder of the Node MIRAI runs on (…/bin/node's grandparent), when it
// sits inside your home (denied to sandboxed commands, so the agent's Bash would run another
// Node) and holds none of what the bundle protects. Null otherwise: a system Node is readable.
export function toolchainOf({ node, homes, protectedDirs }) {
  const prefix = dirname(dirname(node));
  if (prefix === '/' || !homes.some((h) => within(prefix, h) && prefix !== h)) return null;
  if (protectedDirs.some((d) => within(d, prefix))) return null;
  return prefix;
}

// F254 (Linux): the folder of a Node outside your homes (readable in the sandbox), else null.
export function nodeBinOf({ node, homes }) {
  const bin = dirname(node);
  return homes.some((h) => within(bin, h)) ? null : bin;
}

// The files whose content agents must never reach, under any name: every real .env* file and
// MIRAI's personal files (the token, the signing key). One list for the launch's checks and the
// hook's inode check.
export function protectedFiles(template, facts) {
  const { readable } = readableEnv(template, facts.tracked ?? [], facts.platform);
  const fold = pathFold(facts.platform);
  const readableSet = new Set(readable.map((p) => fold(p)));
  const configDir = join(facts.home, '.config', 'mirai');
  return [
    ...facts.envFiles.filter((p) => !readableSet.has(fold(posix.normalize(p)))).map((p) => join(facts.checkout, p)),
    join(configDir, 'claude-token'), join(configDir, 'signing.ed25519'),
  ];
}

// Protected files that have another name: { hardLinked, symlinked }. A hard link is a second name
// for the same data, and a protected name that is a symbolic link leaves its target readable under
// the target's own name. The sandbox and the permission rules both match paths (unit 13c's probes),
// so a launch refuses while either exists; agents can't make a hard link (the sandbox refuses
// `ln`).
export function secondNames(paths) {
  const out = { hardLinked: [], symlinked: [] };
  for (const p of paths) {
    let info;
    try {
      info = lstatSync(p);
    } catch {
      continue;
    }
    if (info.isSymbolicLink()) out.symlinked.push(p);
    else if (info.isFile() && info.nlink > 1) out.hardLinked.push(p);
  }
  return out;
}

// The facts renderStrict needs for this checkout and launch, read from this machine.
export function launchFacts({ trust, checkout, env, launchDir, scratchDir, miraiHomeDir, template }) {
  if (!env.HOME || !isAbsolute(env.HOME)) throw new StrictError('HOME is not set to an absolute path', { code: 'no-home' });
  const co = realpathSync(checkout);
  const home = realpathSync(env.HOME);
  const homes = [env.HOME, userInfo().homedir].filter((h) => h && isAbsolute(h));
  const tracked = template.readable_env.filter((p) => (lsTree(co, trust.baseSha, p, env) ?? []).some((e) => e.type === 'blob'));
  const mhome = miraiHomeDir ?? miraiHome(env);
  // core.hooksPath, as configured and as it really is (a symlinked hooks folder counts by both).
  const hooksPaths = [];
  const hp = configValue(co, 'core.hooksPath', env);
  if (hp) {
    const abs = isAbsolute(hp) ? hp : join(co, hp);
    hooksPaths.push(abs);
    try {
      hooksPaths.push(realpathSync(abs));
    } catch {
      // not there yet
    }
  }
  const facts = {
    checkout: co, home, homes, miraiHome: existsSync(mhome) ? realpathSync(mhome) : mhome, repoHome: realpathSync(dirname(dirname(trust.dir))), trustDir: realpathSync(trust.dir),
    launchDir, scratchDir, envFiles: envFiles(co, env), tracked, hooksPaths: [...new Set(hooksPaths)], userDirs: userDirs(), uid: process.getuid(),
  };
  // Linux only (P01+P04): the case variants of .git and .mirai (F206), and the Node MIRAI runs on (F208).
  if (!isMac()) {
    facts.caseVariants = caseVariantDirs(co, env);
    const mh = facts.miraiHome;
    facts.toolchain = toolchainOf({ node: realpathSync(process.execPath), homes: [...new Set([home, ...homes])], protectedDirs: [mh, join(home, '.config'), join(home, '.ssh'), ...secretStorePaths(home)] });
    facts.nodeBin = nodeBinOf({ node: realpathSync(process.execPath), homes: [...new Set([home, ...homes])] });
  }
  const { hardLinked, symlinked } = secondNames(protectedFiles(template, facts));
  if (hardLinked.length) {
    throw new StrictError(`a protected file has a second name on disk (a hard link): ${hardLinked.join(', ')}`, {
      code: 'hard-link', hint: 'find the other name (ls -i, then find . -inum <number>) and remove it; agents could read the secret through it',
    });
  }
  if (symlinked.length) {
    throw new StrictError(`a protected file is a symbolic link, so its target is readable under its own name: ${symlinked.join(', ')}`, {
      code: 'symlinked-secret', hint: 'make it a real file, or move the target inside a denied place',
    });
  }
  return facts;
}

// The hook's policy for one launch, from the same facts as the settings.
// Unit 65b: a research launch reads only its input and its folder, writes only research.md, and
// gets the web gate: its state folder (the launch's web/, never the agent's to read or write), its
// search cap and its deadline (`now` + its minutes).
export function launchPolicy(template, facts, trust, fingerprint = null, { now = Date.now() } = {}) {
  const co = facts.checkout;
  const { readable } = readableEnv(template, facts.tracked ?? []);
  const configDir = join(facts.home, '.config', 'mirai');
  const research = template.research ?? null;
  // Unit 51: Ivy's E2E step reads black-box (its read roots, never the app's code) and writes only
  // under the E2E folders.
  const e2e = template.e2e ?? null;
  return hookPolicy({
    checkout: co,
    readRoots: research ? [join(facts.launchDir, 'input'), facts.scratchDir] : e2e ? [...e2e.read.map((r) => join(co, r)), join(facts.launchDir, 'input'), facts.scratchDir] : [co, facts.trustDir, join(facts.launchDir, 'input'), facts.scratchDir],
    writeRoots: e2e ? e2e.write.map((w) => join(co, w)) : template.mode === 'read-only' ? [facts.scratchDir] : [co, facts.scratchDir],
    ...(template.investigation ? { writeOnly: [join(facts.scratchDir, INVESTIGATION_OUTPUT)] } : {}),
    ...(research ? {
      writeOnly: [join(facts.scratchDir, RESEARCH_OUTPUT)],
      web: { state: join(facts.launchDir, 'web'), max_searches: research.max_searches, deadline: now + research.minutes * 60_000 },
    } : {}),
    writeDenied: [...template.write_denied],
    hooksPaths: facts.hooksPaths ?? [],
    readableEnv: readable.map((p) => join(co, p)),
    protectedFiles: protectedFiles(template, facts),
    trust: { dir: facts.trustDir, manifestSha256: trust.manifestSha256, fingerprint: fingerprint ?? trustFingerprint(facts.trustDir) },
    tokenFile: join(configDir, 'claude-token'),
    secrets: template.secrets,
  });
}

// Everything unit 19 needs to start one agent run, without starting it: the launch folder
// (<repo-home>/launches/<id>/: input/ read-only once written, a fresh empty Claude config
// folder), its short scratch folder (<tmp>/mirai-<8 hex>, src/os/), the settings, the flags, the
// environment and the token for fd 3.
// `trust`: an open, verified trust root; `template`: its strict template (read with
// trustedStrict); `agentsJson` and `agent`: the agent's definition for --agents and its name, both
// or neither (unit 21a; the init check then expects that agent loaded). A launch that
// fails half-way leaves nothing behind. The token is on `plan.fds[3]`, which isn't enumerable,
// so logging the plan can't print it.
// MIRAI's MCP server is wired for every launch (unit 15a: log_event; the test tools when the
// template has levels or checks). `item`: the ticket or document the launch is for, which
// log_event lines carry (unit 19 sets it). `inputs`: { name: text }, written read-only into
// input/files/ for the agent to read (its plan and the like); their paths are on
// `plan.inputs`. `probe` is for the probes only ({ home, dockerSocket }): their fixture's MIRAI
// home sits under a temporary HOME; it requires `miraiHomeDir`, which only they pass.
// Unit 65b: `webSeed` ({ listed, evidence }), a research fix round's start: the URLs and the
// evidence of the run before it, written into the launch's web/ folder (the hook's state).
export function prepareLaunch({ trust, template, checkout, env, agentsJson = null, agent = null, id = null, miraiHomeDir = null, probe = null, item = null, inputs = {}, fingerprint = null, webSeed = null }) {
  if (probe && !miraiHomeDir) throw new StrictError('probe settings are for the probes only', { code: 'bad-probe' });
  if (Boolean(agentsJson) !== Boolean(agent) || (agent !== null && !/^mirai-[a-z0-9-]+$/.test(agent))) throw new StrictError('an agent launch needs both its definition and its name', { code: 'bad-agent' });
  if (agentsJson) checkAgentsJson(agentsJson, agent, template);
  if (item !== null && !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(item)) throw new StrictError('the launch\'s item isn\'t a ticket or document id', { code: 'bad-item' });
  const inputFiles = checkInputs(inputs);
  if (typeof trust?.manifestSha256 !== 'string') throw new StrictError('the launch needs a verified trust root (its manifest hash)', { code: 'no-trust' });
  const token = readToken(env);
  if (!token) throw new StrictError('there is no Claude login token for agent runs', { code: 'no-token', exitCode: EXIT.NEEDS_HUMAN, hint: 'in your terminal: claude setup-token, then mirai token set' });
  const repoHome = dirname(dirname(trust.dir));
  const launches = join(repoHome, 'launches');
  ensurePrivateDir(launches);
  const launchId = id ?? `${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomBytes(4).toString('hex')}`;
  if (!/^[0-9]{14}-[0-9a-f]{8}$/.test(launchId)) throw new StrictError('bad launch id', { code: 'bad-id' });
  const launchDir = join(launches, launchId);
  ensurePrivateDir(launchDir);
  let scratchDir = null;
  let guard = null;
  try {
    for (const sub of ['input', 'claude-config', ...(template.research ? ['web'] : [])]) ensurePrivateDir(join(launchDir, sub));
    if (webSeed) {
      if (!template.research) throw new StrictError('only a research launch takes a web seed', { code: 'bad-seed' });
      writeSeed(join(launchDir, 'web'), webSeed);
    }
    // Unit 42b: the scratch folder first, so an investigation's code launch (which works in the
    // checkout, not its scratch folder) is told where its one output goes: output.json, beside its
    // input files.
    scratchDir = makeScratch();
    if (template.investigation) inputFiles.push(['output.json', `${JSON.stringify({ output: join(scratchDir, INVESTIGATION_OUTPUT) }, null, 2)}\n`]);
    // Unit 50: the QA agent's scratch folder (her one place to write notes or a draft script).
    if (template.qa) inputFiles.push(['scratch.json', `${JSON.stringify({ scratch: scratchDir }, null, 2)}\n`]);
    // The agent's input files, read-only in a read-only folder (unit 15a).
    const inputPaths = {};
    let inputDir = null;
    if (inputFiles.length) {
      inputDir = join(realpathSync(launchDir), 'input', 'files');
      const filesDir = join(launchDir, 'input', 'files');
      ensurePrivateDir(filesDir);
      for (const [name, body] of inputFiles) {
        writeReadOnly(join(filesDir, name), body);
        inputPaths[name] = join(inputDir, name);
      }
      chmodSync(filesDir, 0o500);
    }
    const facts = launchFacts({ trust, checkout, env, launchDir: realpathSync(launchDir), scratchDir, miraiHomeDir, template });
    // D-54's integrity hash, from here until finishLaunch: every git call on the checkout checks
    // it first (unit 14b).
    guard = repoGuard(facts.checkout);
    // The hook's policy first, read-only in input/; the settings carry its hash (unit 13c).
    const hookScript = join(facts.trustDir, 'tree', '.mirai', 'framework', 'bin', 'hook.js');
    if (!existsSync(hookScript)) throw new StrictError('the trust root has no hook (a framework copy from before unit 13c)', { code: 'no-hook', hint: 'run: mirai init --refresh, and commit it' });
    const policy = launchPolicy(template, facts, trust, fingerprint);
    const policyFile = join(facts.launchDir, 'input', 'hook-policy.json');
    const policyBody = policyText(policy);
    writeReadOnly(policyFile, policyBody);
    const node = plain(realpathSync(process.execPath), 'node');
    if ([facts.checkout, facts.launchDir, facts.scratchDir, facts.miraiHome].some((d) => within(node, d))) throw new StrictError(`node (${node}) is inside a folder agents can write`, { code: 'bad-node' });
    // The hook runs with an empty environment: nothing from yours (NODE_OPTIONS, …) or Claude Code's.
    facts.hookCommand = `/usr/bin/env -i "HOME=${facts.home}" "PATH=/usr/bin:/bin" "${node}" "${hookScript}" "${policyFile}" ${sha256(policyBody)}`;
    const settings = renderStrict(template, facts);
    // MIRAI's MCP server (units 14d, 15a): its policy and mcp.json, read-only in input/, and the
    // allow rules for its tools (under dontAsk an MCP tool without one is denied, 14d's M2).
    let mcpConfig = null;
    const tools = mcpPolicyTools(template);
    if (Object.keys(tools).length) {
      const mcpScript = join(facts.trustDir, 'tree', '.mirai', 'framework', 'bin', 'mcp.js');
      if (!existsSync(mcpScript)) throw new StrictError('the trust root has no MCP server (a framework copy from before unit 14d)', { code: 'no-mcp', hint: 'run: mirai init --refresh, and commit it' });
      // log_event writes the journal: the policy names the store outright, so the server never
      // runs git to find it.
      const storeDir = join(facts.repoHome, 'store');
      if (tools.log_event && !checkPrivateDir(storeDir)) throw new StrictError('this repo has no store for the launch to log to', { code: 'no-store', hint: 'run: mirai doctor' });
      // F253: the MCP server runs with HOME and PATH only, so on Linux it can't find the rootless
      // socket from XDG_RUNTIME_DIR: the policy names it, from your login environment.
      const dockerSocket = probe?.dockerSocket ?? (isMac() ? null : dockerPlaces(env).socket);
      const mcpPolicy = {
        schema: 'mirai-mcp-policy/2', kind: 'headless', checkout: facts.checkout, trust_dir: facts.trustDir, manifest_sha256: trust.manifestSha256, home: probe?.home ?? facts.home,
        repo_state: guard.hash, launch_id: launchId, launch_dir: facts.launchDir, item,
        ...(tools.log_event ? { store: { dir: storeDir, repo_id: basename(facts.repoHome) } } : {}),
        tools,
        ...(dockerSocket ? { docker_socket: dockerSocket } : {}),
      };
      const mcpPolicyFile = join(facts.launchDir, 'input', 'mcp-policy.json');
      const mcpPolicyBody = `${JSON.stringify(mcpPolicy, null, 2)}\n`;
      writeReadOnly(mcpPolicyFile, mcpPolicyBody);
      mcpConfig = join(facts.launchDir, 'input', 'mcp.json');
      // Like the hook, with an empty environment: Claude Code adds its own to `env` (14d's M3), and
      // node reads NODE_OPTIONS and the like before any of MIRAI's code runs.
      const server = { type: 'stdio', command: '/usr/bin/env', args: ['-i', `HOME=${facts.home}`, 'PATH=/usr/bin:/bin', node, mcpScript, mcpPolicyFile, sha256(mcpPolicyBody)], env: {} };
      writeReadOnly(mcpConfig, `${JSON.stringify({ mcpServers: { [MCP_SERVER]: server } }, null, 2)}\n`);
    }
    const loose = looseKeys(settings);
    if (loose.length) throw new StrictError(`the rendered settings are loose (${loose.join(', ')})`, { code: 'loose' });
    const settingsText = `${JSON.stringify(settings, null, 2)}\n`;
    const settingsFile = join(facts.launchDir, 'input', 'settings.json');
    const gitconfig = join(facts.launchDir, 'input', 'gitconfig');
    writeReadOnly(settingsFile, settingsText);
    writeReadOnly(gitconfig, GITCONFIG);
    chmodSync(join(launchDir, 'input'), 0o500);
    const listed = trust.manifest?.files?.find((f) => f.path === `strict/${template.name}.json`);
    const plan = {
      launchId,
      launchDir: facts.launchDir,
      scratchDir,
      // Unit 65b: a research run works in its scratch folder, never the checkout.
      cwd: template.research ? facts.scratchDir : facts.checkout,
      args: launchArgs({ template, settingsFile, agentsJson, agent, mcpConfig, inputDir, scratchDir: facts.scratchDir }),
      env: launchEnv({ env, launchDir: facts.launchDir, scratchDir, configHome: join(facts.launchDir, 'claude-config'), gitconfig, checkout: facts.checkout, miraiHome: facts.miraiHome, toolchain: facts.toolchain ?? null, nodeBin: facts.nodeBin ?? null }),
      settingsSha256: sha256(settingsText),
      templateSha256: listed?.sha256 ?? sha256(templateText(template)),
      canonicalSha256: canonicalSha256(template),
      expectedInit: { ...expectedInit(template, { cwd: template.research ? facts.scratchDir : facts.checkout, additionalDirectories: [...(inputDir ? [inputDir] : []), ...(template.investigation || template.qa ? [facts.scratchDir] : [])] }), agent },
      inputs: inputPaths,
    };
    Object.defineProperty(plan, 'fds', { value: Object.freeze({ 3: token }), enumerable: false });
    Object.defineProperty(plan, 'guard', { value: guard, enumerable: false });
    return plan;
  } catch (err) {
    guard?.release();
    removeLaunch(launchDir, scratchDir);
    // Which scratch folder this launch made, if any (not enumerable: it's for tests to check it's
    // gone, not for output; scanning the temp folder for new names raced other runs, u39-tests-4).
    if (err && typeof err === 'object' && !Object.hasOwn(err, 'scratchDir')) Object.defineProperty(err, 'scratchDir', { value: scratchDir, enumerable: false });
    throw err;
  }
}

function writeSeed(dir, { listed = [], evidence = [] }) {
  const urls = listed.filter((u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u));
  if (urls.length) writeFileSync(join(dir, 'urls.txt'), `${urls.join('\n')}\n`, { mode: 0o600 });
  const lines = evidence.filter((e) => e && typeof e.url === 'string' && typeof e.result === 'string').map((e) => JSON.stringify({ url: e.url, code: Number.isInteger(e.code) ? e.code : null, result: e.result }));
  if (lines.length) writeFileSync(join(dir, 'evidence.jsonl'), `${lines.join('\n')}\n`, { mode: 0o600 });
}

// The red team tests the mode templates, never an agent's definition (unit 21a), so a launch takes
// only the one shape that can't widen what the template allows: one agent, by name, with a
// description, a prompt, the launch's own tools (StructuredOutput too, for a schema) and the
// launch's model. Anything more (hooks, MCP servers, a permission mode, other tools) would need a
// mode of its own, red-teamed, not a field here.
export const AGENT_FIELDS = Object.freeze(['description', 'model', 'prompt', 'tools']);
function checkAgentsJson(json, agent, template) {
  let value;
  try {
    value = JSON.parse(json);
  } catch {
    value = null;
  }
  const def = value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1 ? value[agent] : null;
  const allowed = expectedInit(template).tools;
  const tools = Array.isArray(def?.tools) ? [...def.tools].sort() : null;
  const sameTools = tools && (JSON.stringify(tools) === JSON.stringify(allowed) || JSON.stringify(tools) === JSON.stringify([...allowed, 'StructuredOutput'].sort()));
  const ok = def && typeof def === 'object' && JSON.stringify(Object.keys(def).sort()) === JSON.stringify(AGENT_FIELDS)
    && typeof def.description === 'string' && typeof def.prompt === 'string' && def.model === 'inherit' && sameTools;
  if (!ok) throw new StrictError(`the agent definition for ${agent} isn't the one shape a launch takes (one agent: description, prompt, the launch's tools, model inherit)`, { code: 'bad-agent' });
}

// After the agent's process group is gone: checks that `.git` is as it was before the launch
// (D-54; throws `repo-changed`, naming what changed), then ends the guard and removes the launch
// folders either way.
export function finishLaunch(plan) {
  try {
    plan.guard?.check();
  } finally {
    plan.guard?.release();
    removeLaunch(plan.launchDir, plan.scratchDir);
  }
}

// A new private scratch folder for one launch, short enough for Claude Code to put Bash's TMPDIR
// in it: made fresh (never an existing one, which someone else could have planted in the shared
// temp folder), yours, 0700.
function makeScratch() {
  for (let i = 0; i < 5; i++) {
    const dir = `${tmpRoot()}/mirai-${randomBytes(4).toString('hex')}`;
    try {
      mkdirSync(dir, { mode: 0o700 });
    } catch (err) {
      if (err.code === 'EEXIST') continue;
      throw err;
    }
    ensurePrivateDir(dir);
    return dir;
  }
  throw new StrictError(`couldn't make a scratch folder in ${tmpRoot()}`, { code: 'no-scratch' });
}

// Removes a launch folder (input/ is read-only, so modes are opened first) and its scratch folder.
export function removeLaunch(launchDir, scratchDir = null) {
  for (const dir of [join(launchDir, 'input'), join(launchDir, 'input', 'files')]) {
    try {
      chmodSync(dir, 0o700);
    } catch {
      // not made yet
    }
  }
  rmSync(launchDir, { recursive: true, force: true });
  if (scratchDir && scratchPattern().test(scratchDir)) rmSync(scratchDir, { recursive: true, force: true });
}

// What the run's init event must say, for checkInit.
export function expectedInit(template, { cwd = null, model = null, additionalDirectories = [] } = {}) {
  const mcp = mcpTools(template);
  return {
    tools: [...template.tools, ...mcp].sort(), apiKeySource: 'none', memoryPaths: null, permissionMode: 'dontAsk', mcpServers: mcp.length ? [MCP_SERVER] : [], additionalDirectories,
    builtin: template.builtin, agent: template.agent, cwd, model,
  };
}

// Compares a run's init event with what the launch asked for (research/10): the tools exactly,
// no API key, no memory, the permission mode, no MCP server MIRAI didn't pass, nothing beyond
// Claude Code's own built-in plugins, skills and agents (anything else means --restricted
// stopped keeping things out), the agent, the folder, the model, and the Claude Code version,
// which is required. Returns the differences; any one stops the run (unit 19). The agents list
// is checked for what's in it; starting one is denied anyway (Task/Agent).
export function checkInit(init, expected, { version } = {}) {
  if (!version) throw new StrictError('checkInit needs the Claude Code version the red-team result is for', { code: 'no-version' });
  if (!init || init.type !== 'system' || init.subtype !== 'init') return ['no init event'];
  const problems = [];
  const tools = [...(init.tools ?? [])].sort();
  if (JSON.stringify(tools) !== JSON.stringify(expected.tools)) problems.push(`tools are ${tools.join(', ') || 'none'}, expected ${expected.tools.join(', ')}`);
  if (init.apiKeySource !== expected.apiKeySource) problems.push(`apiKeySource is ${init.apiKeySource ?? 'missing'}, expected ${expected.apiKeySource}`);
  if ((init.memory_paths ?? null) !== null) problems.push('a memory is on');
  if (init.permissionMode !== expected.permissionMode) problems.push(`permission mode is ${init.permissionMode ?? 'missing'}`);
  // Exactly the folders MIRAI added (the input folder, unit 15a), or none.
  const extra = init.additional_directories ?? [];
  const dirs = Array.isArray(extra) && extra.every((d) => typeof d === 'string') ? [...extra].sort() : [`(not a list: ${JSON.stringify(extra).slice(0, 40)})`];
  const want = [...(expected.additionalDirectories ?? [])].sort();
  if (JSON.stringify(dirs) !== JSON.stringify(want)) problems.push(`extra folders are ${dirs.join(', ') || 'none'}, expected ${want.join(', ') || 'none'}`);
  const nameOf = (x) => (typeof x === 'string' ? x : x?.name);
  const mcp = (init.mcp_servers ?? []).filter((m) => !expected.mcpServers.includes(nameOf(m)));
  if (mcp.length) problems.push(`MCP servers MIRAI didn't pass: ${mcp.map((m) => nameOf(m) ?? '(no name)').join(', ')}`);
  // MIRAI's own server must be up: a server that failed to start fails the launch, not the tool.
  for (const name of expected.mcpServers) {
    const m = (init.mcp_servers ?? []).find((x) => nameOf(x) === name);
    if (!m || (typeof m === 'object' && m.status !== 'connected')) problems.push(`MIRAI's MCP server ${name} isn't connected (${typeof m === 'object' ? m?.status ?? 'missing' : 'missing'})`);
  }
  const b = expected.builtin;
  const plugins = (init.plugins ?? []).filter((p) => !(typeof p === 'object' && p?.path === 'builtin' && b.plugins.includes(p.name)));
  if (plugins.length) problems.push(`plugins that aren't Claude Code's own: ${plugins.map((p) => nameOf(p) ?? '(no name)').join(', ')}`);
  // A skill the settings turn off (skillOverrides) that still loads means the override didn't hold.
  const offLoaded = (init.skills ?? []).filter((s) => (b.skills_off ?? []).includes(nameOf(s)));
  if (offLoaded.length) problems.push(`skills MIRAI's settings turn off still loaded: ${offLoaded.map(nameOf).join(', ')}`);
  const skills = (init.skills ?? []).filter((s) => !b.skills.includes(nameOf(s)) && !(b.skills_off ?? []).includes(nameOf(s)));
  if (skills.length) problems.push(`skills that aren't Claude Code's own: ${skills.map(nameOf).join(', ')}`);
  const agents = (init.agents ?? []).filter((a) => !b.agents.includes(nameOf(a)) && nameOf(a) !== expected.agent);
  if (agents.length) problems.push(`agents MIRAI didn't pass: ${agents.map(nameOf).join(', ')}`);
  if (expected.agent && !(init.agents ?? []).map(nameOf).includes(expected.agent)) problems.push(`the agent ${expected.agent} isn't loaded`);
  if (expected.cwd && init.cwd !== expected.cwd) problems.push(`the folder is ${init.cwd ?? 'missing'}, expected ${expected.cwd}`);
  if (expected.model && init.model !== expected.model) problems.push(`the model is ${init.model ?? 'missing'}, expected ${expected.model}`);
  if (init.claude_code_version !== version) problems.push(`Claude Code is ${init.claude_code_version ?? 'unknown'}, expected ${version}`);
  return problems;
}

// The test levels and named checks MIRAI's MCP server offers for a trust-root config (unit 14d):
// only with [compose] files and env_file, and only the ones with a service. Null when none.
// Unit 50: a named QA command (`qa_command = true`) is the QA agent's only (qaTools): never offered here.
export function testTools(config) {
  if (!config.compose?.files?.length || !config.compose?.env_file) return null;
  const levels = (config.testing?.levels ?? []).filter((l) => l.service && l.qa_command !== true).map((l) => l.name);
  const checks = Object.entries(config.checks ?? {}).filter(([, c]) => !Array.isArray(c) && c?.service).map(([n]) => n);
  // Unit 49: the levels that take a script (qa-explore), only when there are any.
  const scripts = (config.testing?.levels ?? []).filter((l) => l.service && l.script === true).map((l) => l.name);
  return levels.length || checks.length ? { levels, checks, ...(scripts.length ? { scripts } : {}) } : null;
}

// Unit 50: the QA agent's test tools: every level with a service (the script level, the test levels)
// and the named QA commands (`commands`), no named check. Null when there are none.
export function qaTools(config) {
  if (!config.compose?.files?.length || !config.compose?.env_file) return null;
  const all = (config.testing?.levels ?? []).filter((l) => l.service);
  const levels = all.map((l) => l.name);
  const scripts = all.filter((l) => l.script === true && l.qa_command !== true).map((l) => l.name);
  const commands = all.filter((l) => l.qa_command === true).map((l) => l.name);
  return levels.length ? { levels, checks: [], ...(scripts.length ? { scripts } : {}), ...(commands.length ? { commands } : {}) } : null;
}

// The tools a template's launch gets, with their settings, as the server's policy names them.
export function mcpPolicyTools(template) {
  const t = template.mcp?.tests;
  const log = template.mcp?.log ?? [];
  return {
    ...(t?.levels.length ? { run_tests: { levels: [...t.levels], ...(t.scripts?.length ? { scripts: [...t.scripts] } : {}), ...(t.commands?.length ? { commands: [...t.commands] } : {}) } } : {}),
    ...(t?.checks.length ? { run_check: { checks: [...t.checks] } } : {}),
    ...(log.length ? { log_event: { types: [...log], ...LOG_CAPS, secrets: (template.secrets ?? []).map((x) => ({ name: x.name, regex: x.regex })) } } : {}),
    ...(template.mcp?.lint === true ? { lint: {} } : {}),
    ...(template.mcp?.trace === true ? { trace: {} } : {}),
  };
}

// The MCP tools a template's launch gets, as Claude Code names them.
export function mcpTools(template) {
  return Object.keys(mcpPolicyTools(template)).map((name) => MCP_TOOLS[name]);
}

// The input files, checked before the launch folder is made: [[name, text]].
function checkInputs(inputs) {
  if (inputs === null || typeof inputs !== 'object' || Array.isArray(inputs)) throw new StrictError('the launch\'s inputs must be { name: text }', { code: 'bad-inputs' });
  const entries = Object.entries(inputs);
  let bytes = 0;
  for (const [name, body] of entries) {
    if (!INPUT_NAME.test(name)) throw new StrictError(`${JSON.stringify(name).slice(0, 80)} isn't an input file name (lower-case, ending in .md, .json, .txt or .diff)`, { code: 'bad-inputs' });
    if (INSTRUCTION_NAMES.test(name)) throw new StrictError(`${name} is an instruction file's name, never an input file's`, { code: 'bad-inputs' });
    if (typeof body !== 'string') throw new StrictError(`the input file ${name} must be text`, { code: 'bad-inputs' });
    bytes += Buffer.byteLength(body);
  }
  // Unit 58h (58h-2): the fitter keeps every launch under this; past it is MIRAI's own bug, with its
  // own stop code, never a ticket that is too large.
  if (bytes > INPUT_LIMITS.bytes) throw new StrictError(`a launch's input files hold at most ${INPUT_LIMITS.bytes / 1024 / 1024} MiB, and these hold ${Math.round((bytes / 1024 / 1024) * 10) / 10} MiB: a MIRAI bug (its input fitter should have kept them under)`, { code: 'inputs-over-budget', hint: 'report it with the run\'s id (mirai report <run id>); the step can run again once it is fixed' });
  return entries;
}
