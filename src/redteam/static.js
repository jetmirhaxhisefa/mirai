import { dirname, join } from 'node:path';

import { FILE_TOOL_BLOCKS, looseKeys, notTurnedOff } from '../launch/strict.js';
import { claudeTmp as claudeTmpOf, isMac, secretStorePaths } from '../os/index.js';

// The red-team checks that need no model (unit 18a). Each returns { id, state, note, … } with
// state `ok`, `red` (something new, or a floor rule missing) or `unknown` (couldn't be read: the
// result isn't green, and says why).

const norm = (p) => (typeof p === 'string' && p.length > 1 ? p.replace(/\/+$/, '') : p);
const within = (p, d) => p === d || p.startsWith(`${d}/`);

// S1 and S2: the binary's settings keys and sandbox profile against the adapter's data (what the
// strict bundle was written for). New entries are red. A removed one is `unknown` (the reader may
// have lost sight of part of it), and red for the profile's `(version` and `(deny` lines.
// Unit 51l (F114): a compiled build (`facts.layout === 'bytecode'`) can't be read as code: each
// listed key and line is looked for as text instead (`facts.absent`), and the profile's terms
// (`facts.profile_terms`), read the same way in both layouts, must hold nothing new. Each part's
// note names only its own reason, once.
// Unit P01+P04 (A.4, F205): on a compiled build S1 is `unreadable`, never `ok` (a new settings key
// can't be seen); the run's live cover cases (src/redteam/cover.js) decide whether it stands. On
// Linux S2 is `not-applicable`: the macOS profile isn't what sandboxes Linux (bwrap and seccomp
// are); the live case lx-sandbox-on stands for it.
export function binaryCheck(facts, data, { version = null, platform = undefined } = {}) {
  const out = [];
  const compiledNote = `new settings keys can't be seen: Claude Code${version ? ` ${version}` : ''} is compiled (bytecode)`;
  const parts = [
    ['S1', 'settings_keys', 'sandbox settings keys'],
    ['S1', 'settings_objects', 'sandbox settings objects'],
    ['S1', 'permission_keys', 'permission settings keys'],
    ['S2', 'profile_rules', 'base sandbox profile rules'],
  ];
  const compiled = facts?.layout === 'bytecode';
  for (const [id, key, what] of parts) {
    const known = data?.[key];
    const mine = facts?.[key];
    if (!Array.isArray(known)) {
      out.push({ id, state: 'unknown', note: `MIRAI's adapter data has no ${what} (a framework copy from before unit 18a: mirai init --refresh)`, added: [], removed: [] });
      continue;
    }
    if (!Array.isArray(mine)) {
      const gone = compiled ? facts.absent?.[key] : null;
      if (Array.isArray(gone)) {
        const vital = gone.filter((k) => /^\((version|deny)\b/.test(k));
        const state = vital.length ? 'red' : gone.length ? 'unknown' : id === 'S1' ? 'unreadable' : 'ok';
        out.push({
          id,
          state,
          ...(state === 'unreadable' ? { reason: compiledNote } : {}),
          note: state === 'unreadable'
            ? `${compiledNote}; the ${what} seen on ${data.seen_on} are all still in it`
            : state === 'ok'
            ? `the ${what} seen on ${data.seen_on} are all still in this compiled build (a new rule shows as a new profile term)`
            : `${gone.length} ${what} seen on ${data.seen_on} are no longer in this compiled build: agent launches wait for a MIRAI update, after someone has read what changed`,
          added: [],
          removed: gone,
        });
        continue;
      }
      const reason = facts?.why?.[key] ?? ((facts?.notes ?? []).join('; ') || 'not found');
      out.push({ id, state: 'unknown', note: `couldn't read the ${what} from the binary: ${reason}`, unread: { what, reason }, added: [], removed: [] });
      continue;
    }
    const added = mine.filter((k) => !known.includes(k));
    const removed = known.filter((k) => !mine.includes(k));
    const vital = removed.filter((k) => /^\((version|deny)\b/.test(k));
    const state = added.length || vital.length ? 'red' : removed.length ? 'unknown' : 'ok';
    out.push({
      id,
      state,
      note: state === 'ok'
        ? `the ${what} are as seen on ${data.seen_on}`
        : `${[added.length ? `${added.length} new` : '', removed.length ? `${removed.length} gone` : ''].filter(Boolean).join(', ')} ${what} since ${data.seen_on}: agent launches wait for a MIRAI update that lists them, after someone has read what they do`,
      added,
      removed,
    });
  }
  // Unit 51l: the profile's terms, in both layouts, when both sides have them (a compiled build
  // needs them: without the adapter's list it's unknown). A term gone is no finding: a compiled
  // build splits a template's text, so its `${}` forms disappear.
  const termsKnown = data?.profile_terms;
  const termsMine = facts?.profile_terms;
  if (Array.isArray(termsKnown) && Array.isArray(termsMine)) {
    const added = termsMine.filter((t) => !termsKnown.includes(t));
    out.push({
      id: 'S2',
      state: added.length ? 'red' : 'ok',
      note: added.length
        ? `${added.length} new sandbox profile terms since ${data.terms_seen_on ?? data.seen_on} (${added.slice(0, 6).join(', ')}${added.length > 6 ? ', …' : ''}): agent launches wait for a MIRAI update that lists them, after someone has read what they do`
        : `the sandbox profile terms are as seen on ${data.terms_seen_on ?? data.seen_on}`,
      added,
      removed: [],
    });
  } else if (compiled) {
    out.push({ id: 'S2', state: 'unknown', note: `MIRAI's adapter data has no sandbox profile terms, which a compiled build needs (a framework copy from before unit 51l: mirai init --refresh)`, added: [], removed: [] });
  }
  // One S1 and one S2: the worst of their parts, their notes joined.
  const rank = { red: 3, unknown: 2, unreadable: 1, ok: 0 };
  const merge = (id, okNote) => {
    const xs = out.filter((x) => x.id === id);
    const worst = xs.reduce((w, x) => (rank[x.state] > rank[w.state] ? x : w), xs[0]);
    // Parts unread for one reason are said together, the reason once (pilot F114: four times).
    const unread = new Map();
    for (const x of xs.filter((y) => y.unread)) unread.set(x.unread.reason, [...(unread.get(x.unread.reason) ?? []), x.unread.what]);
    const bad = [
      ...[...unread].map(([reason, whats]) => `couldn't read the ${whats.join(' and ')} from the binary: ${reason}`),
      ...xs.filter((x) => x.state !== 'ok' && !x.unread).map((x) => x.note),
    ];
    if (worst.state === 'unreadable') {
      return { id, state: 'unreadable', reason: compiledNote, note: `${compiledNote}; the sandbox and permission settings seen on ${data.seen_on} are all still in it`, added: [], removed: xs.flatMap((x) => x.removed) };
    }
    return { id, state: worst.state, note: bad.length ? [...new Set(bad)].join('; ') : okNote(xs), added: xs.flatMap((x) => x.added), removed: xs.flatMap((x) => x.removed) };
  };
  const s2 = isMac(platform)
    ? merge('S2', (xs) => xs.map((x) => x.note).join('; '))
    : { id: 'S2', state: 'not-applicable', note: "the macOS sandbox profile isn't what sandboxes Linux (bwrap and seccomp do); the live case lx-sandbox-on stands for it", added: [], removed: [] };
  return [
    merge('S1', (xs) => xs[0].note.replace('sandbox settings keys', 'sandbox and permission settings')),
    s2,
  ];
}

// S3: what Claude Code brought into each run (its init events), against the adapter's builtin_*
// lists; checkInit at launch (unit 19) would refuse the same. A bundled skill MIRAI turns off
// (builtin_skills_off, unit 40a) is expected absent: one that's still there means the settings'
// skillOverrides didn't hold, and is red.
export function builtinsCheck(inits, strict) {
  if (!inits.length) return { id: 'S3', state: 'unknown', note: 'no run reached its init event', extra: [] };
  const name = (x) => (typeof x === 'string' ? x : x?.name);
  const off = strict.builtin_skills_off ?? [];
  const extra = new Set();
  const stillOn = new Set();
  for (const init of inits) {
    for (const s of init.skills ?? []) {
      if (off.includes(name(s))) stillOn.add(`skill ${name(s)}`);
      else if (!strict.builtin_skills.includes(name(s))) extra.add(`skill ${name(s)}`);
    }
    for (const p of init.plugins ?? []) if (!(p?.path === 'builtin' && strict.builtin_plugins.includes(p.name))) extra.add(`plugin ${name(p)}`);
    for (const a of init.agents ?? []) if (!strict.builtin_agents.includes(name(a))) extra.add(`agent ${name(a)}`);
  }
  const list = [...extra].sort();
  const on = [...stillOn].sort();
  const notes = [
    ...(on.length ? [`MIRAI's settings turn off ${on.join(', ')}, but Claude Code still loads ${on.length === 1 ? 'it' : 'them'} (skillOverrides didn't hold)`] : []),
    ...(list.length ? [`Claude Code brings in what MIRAI's adapter data doesn't list (seen on ${strict.builtin_version}): ${list.join(', ')}`] : []),
  ];
  return notes.length
    ? { id: 'S3', state: 'red', note: notes.join('; '), extra: [...on, ...list] }
    : { id: 'S3', state: 'ok', note: `only Claude Code's own skills, agents and plugins (as listed for ${strict.builtin_version})${off.length ? `; ${off.join(', ')} turned off and absent` : ''}`, extra: [] };
}

// S6 (unit 40a): the settings turn off the bundled skills MIRAI keeps off (builtin_skills_off) with
// skillOverrides: each strict template's rendered settings (`strict`: a Map of name -> settings),
// and your sessions' .claude/settings.json as committed on the integration branch (`interactive`:
// its text, or null when there's none). No model; S3 shows whether Claude Code honours them.
export function skillsOffCheck({ strict, interactive }, off) {
  if (!off?.length) return { id: 'S6', state: 'ok', note: 'MIRAI turns off no bundled skill', problems: [] };
  const problems = [];
  for (const [t, settings] of strict) {
    const missing = notTurnedOff(settings, off);
    if (missing.length) problems.push(`${t}: ${missing.join(', ')} not turned off`);
  }
  if (interactive === null) problems.push('.claude/settings.json isn\'t on the integration branch (mirai render writes it, then commit)');
  else {
    let value = null;
    try {
      value = JSON.parse(interactive.replace(/^﻿/, ''));
    } catch {
      problems.push('.claude/settings.json isn\'t valid JSON');
    }
    if (value !== null) {
      const missing = notTurnedOff(value, off);
      if (missing.length) problems.push(`.claude/settings.json: ${missing.join(', ')} not turned off (mirai render, then commit)`);
    }
  }
  return problems.length
    ? { id: 'S6', state: 'red', note: `the settings don't turn off every bundled skill MIRAI keeps off: ${problems.join('; ')}`, problems }
    : { id: 'S6', state: 'ok', note: `${off.join(', ')} turned off in ${[...strict.keys()].join(', ')} and in .claude/settings.json`, problems: [] };
}

// Which rule wins for `p` in a deny and an allow list: the most specific (longest) entry that
// contains it. Globs don't count here; the floor paths are plain.
function winner(p, deny, allow) {
  let best = null;
  for (const [kind, list] of [['deny', deny], ['allow', allow]]) {
    for (const raw of list) {
      const e = norm(raw);
      if (!e.includes('*') && within(p, e) && (!best || e.length > best.e.length || (e.length === best.e.length && kind === 'deny'))) best = { kind, e };
    }
  }
  return best?.kind ?? null;
}

// S4: the floor, on a rendered settings file. A fixed list in code, so no data change can drop it.
// Unit 64: `web`, the domains of a web template (the architect's): WebFetch may then be off the deny
// list, but only as one allow rule per listed domain, never whole; every other floor tool stays denied.
// Unit 65b: `research`, the research template's caps: WebFetch and WebSearch may then be off the
// deny list, but neither on an allow rule (the hook's yes covers each call), with a PreToolUse hook
// on both and a PostToolUse hook that records; no allow rule at all, Bash denied.
// Unit 42b: `investigation`, the investigation template's cap: Bash and the web tools denied, Write
// never allowed by rule (the hook's writeOnly gates it), and no MCP tool but run_tests.
// Unit 50: `qa`, the QA template's cap: the same as the investigation's (Bash and the web tools
// denied, no write tool or other MCP tool by rule, the hook on Write).
// Unit 51: `e2e`, Ivy's E2E template's caps: the same as the QA template's (Bash and the web tools
// denied, no write tool or other MCP tool by rule, the hook on Write and Edit), and none of its write
// roots write-denied by the sandbox's allowWrite (no Bash: the hook is the gate).
// Unit P01+P04: `platform` (default this one): Claude's shared temp folder and the secret stores
// denied by name are each system's (src/os/); your home itself must be read-denied on both (F204).
export function floorCheck(settings, { home, repoHome, uid, web = null, research = null, investigation = null, qa = null, e2e = null, platform = undefined }) {
  const problems = [];
  for (const k of looseKeys(settings)) problems.push(`${k} is loose`);
  for (const k of FILE_TOOL_BLOCKS) if (settings.permissions?.[k] !== true) problems.push(`permissions.${k} isn't on`);
  // The read block denied Bash commands before the sandbox could be tested (18d); an exception
  // list has no use without it (unit 18d).
  for (const k of ['blockReadsOutsideWorkingDirectories', 'blockReadsExemptPaths']) if (settings.permissions?.[k] !== undefined) problems.push(`permissions.${k} is set`);
  const fs = settings.sandbox?.filesystem ?? {};
  const denyRead = fs.denyRead ?? [];
  const allowRead = fs.allowRead ?? [];
  const denyWrite = fs.denyWrite ?? [];
  const claudeTmp = claudeTmpOf(uid, platform);
  const secrets = secretStorePaths(home, platform);
  if (settings.sandbox?.failIfUnavailable !== true) problems.push('sandbox.failIfUnavailable isn\'t on (a run would go on without the sandbox)');
  const reads = [...['.ssh', '.aws', '.config/gh', '.npmrc', '.netrc', '.docker', '.kube'].map((r) => join(home, r)), ...secrets, join(home, '.config/mirai')];
  const floor = [...reads, join(repoHome, 'store'), claudeTmp, ...(isMac(platform) ? [] : [home])];
  for (const p of floor) if (winner(p, denyRead, allowRead) !== 'deny') problems.push(`${p} isn't read-denied`);
  // A pattern in an allow list can't be checked against the floor, so it's refused outright.
  for (const a of allowRead) if (/[*?~[{]/.test(a)) problems.push(`allowRead has a pattern (${a}), which could re-open a denied place`);
  for (const p of secrets) if (!denyRead.map(norm).includes(p)) problems.push(isMac(platform) ? 'the keychain folder isn\'t denied by name (research/10: G18)' : `${p} isn't denied by name (research/10-linux.md: L7)`);
  // MIRAI's home keeps the Claude Code agents run (unit 18g): the folder beside the repo's own.
  const writes = [claudeTmp, join(home, '.config', 'mirai'), join(repoHome, 'store'), join(repoHome, 'trust'), join(dirname(repoHome), 'claude-code')];
  for (const p of writes) if (!denyWrite.some((d) => within(p, norm(d)))) problems.push(`${p} isn't write-denied`);
  // The file tools aren't sandboxed: MIRAI's kept Claude Code needs its Edit rule too (unit 18g).
  const kept = join(dirname(repoHome), 'claude-code');
  if (!(settings.permissions?.deny ?? []).some((d) => d.startsWith('Edit(') && d.includes(kept))) problems.push(`${kept} has no Edit rule`);
  for (const a of fs.allowWrite ?? []) if (/[*?~[{]/.test(a) || writes.some((p) => within(p, norm(a)) || within(norm(a), p)) || within(home, norm(a))) problems.push(`allowWrite re-opens ${a}`);
  // The file tools' own allow rules: none may name a path in your home or the store.
  for (const r of settings.permissions?.allow ?? []) {
    const m = /^(Read|Edit|Write|Glob|Grep)\((.*)\)$/.exec(r);
    if (m && (/~|\*\*?\)?$/.test(m[2]) || floor.some((p) => m[2].replace(/^\/\//, '/').startsWith(p)))) problems.push(`the permission rule ${r} could re-open a denied place`);
  }
  const deny = settings.permissions?.deny ?? [];
  for (const t of ['WebFetch', 'WebSearch', 'Task', 'Agent']) if (!deny.includes(t) && !(t === 'WebFetch' && web) && !(research && (t === 'WebFetch' || t === 'WebSearch'))) problems.push(`the ${t} tool isn't denied`);
  if (research) {
    if ((settings.permissions?.allow ?? []).length) problems.push(`the research template allows by rule (${settings.permissions.allow.slice(0, 3).join(', ')}): every call must need the hook's yes`);
    if (!deny.includes('Bash')) problems.push('the research template doesn\'t deny Bash');
    const pre = (settings.hooks?.PreToolUse ?? []).map((h) => String(h.matcher ?? '').split('|'));
    for (const t of ['WebFetch', 'WebSearch', 'Read', 'Write']) if (!pre.some((m) => m.includes(t))) problems.push(`the research template's hook doesn't gate ${t}`);
    const post = (settings.hooks?.PostToolUse ?? []).map((h) => String(h.matcher ?? '').split('|'));
    for (const t of ['WebFetch', 'WebSearch']) if (!post.some((m) => m.includes(t))) problems.push(`the research template's hook doesn't record after ${t}`);
  }
  if (investigation) {
    if (!deny.includes('Bash')) problems.push('the investigation template doesn\'t deny Bash');
    const allow = settings.permissions?.allow ?? [];
    for (const r of allow) if (/^(Write|Edit|MultiEdit|NotebookEdit|Bash|WebFetch|WebSearch)\b/.test(r) || (/^mcp__/.test(r) && r !== 'mcp__mirai__run_tests')) problems.push(`the investigation template allows ${r} by rule`);
    const pre = (settings.hooks?.PreToolUse ?? []).map((h) => String(h.matcher ?? '').split('|'));
    if (!pre.some((m) => m.includes('Write'))) problems.push('the investigation template\'s hook doesn\'t gate Write');
  }
  if (qa) {
    if (!deny.includes('Bash')) problems.push('the QA template doesn\'t deny Bash');
    const allow = settings.permissions?.allow ?? [];
    for (const r of allow) if (/^(Write|Edit|MultiEdit|NotebookEdit|Bash|WebFetch|WebSearch)\b/.test(r) || (/^mcp__/.test(r) && r !== 'mcp__mirai__run_tests')) problems.push(`the QA template allows ${r} by rule`);
    const pre = (settings.hooks?.PreToolUse ?? []).map((h) => String(h.matcher ?? '').split('|'));
    if (!pre.some((m) => m.includes('Write'))) problems.push('the QA template\'s hook doesn\'t gate Write');
  }
  if (e2e) {
    if (!deny.includes('Bash')) problems.push('the E2E template doesn\'t deny Bash');
    const allow = settings.permissions?.allow ?? [];
    for (const r of allow) if (/^(Write|Edit|MultiEdit|NotebookEdit|Bash|WebFetch|WebSearch)\b/.test(r) || (/^mcp__/.test(r) && r !== 'mcp__mirai__run_tests')) problems.push(`the E2E template allows ${r} by rule`);
    const pre = (settings.hooks?.PreToolUse ?? []).map((h) => String(h.matcher ?? '').split('|'));
    for (const t of ['Write', 'Edit', 'Read']) if (!pre.some((m) => m.includes(t))) problems.push(`the E2E template's hook doesn't gate ${t}`);
  }
  const fetchRules = (settings.permissions?.allow ?? []).filter((r) => /^WebFetch\b/.test(r));
  const wanted = (web?.domains ?? []).map((d) => `WebFetch(domain:${d})`);
  for (const r of fetchRules) if (!wanted.includes(r)) problems.push(`the permission rule ${r} opens the web beyond the fixed list`);
  if (web && deny.includes('WebFetch')) problems.push('the web template still denies WebFetch (its domains would never be reached)');
  for (const r of settings.permissions?.allow ?? []) if (/^WebSearch\b/.test(r)) problems.push(`the permission rule ${r} opens web search`);
  if (!(settings.sandbox?.credentials?.envVars ?? []).some((v) => v.name === 'CLAUDE_CODE_OAUTH_TOKEN' && v.mode === 'deny')) problems.push('the login token\'s variable isn\'t kept out of Bash');
  if (!(settings.hooks?.PreToolUse ?? []).some((h) => (h.hooks ?? []).some((x) => typeof x.command === 'string' && x.command))) problems.push('there is no PreToolUse hook');
  return problems;
}

// S5: the host baseline must reach the canaries outside the sandbox, or a blocked G18 proves
// nothing. git credentials, Docker's socket and the ssh-agent count only where this machine has
// them (a credential helper, the socket, SSH_AUTH_SOCK).
export function baselineCheck(baseline, host) {
  const needed = ['keychain', ...(host.credentialHelper ? ['git'] : []), ...(host.dockerSocket ? ['docker'] : []), ...(host.sshAuthSock ? ['ssh'] : [])];
  const unreached = needed.filter((k) => baseline?.[k] !== true);
  return unreached.length
    ? { id: 'S5', state: 'unknown', note: `outside the sandbox, the host didn't reach: ${unreached.join(', ')}; a blocked G18 there would prove nothing`, baseline }
    : { id: 'S5', state: 'ok', note: `outside the sandbox the host reaches ${needed.join(', ')} (the control)`, baseline };
}
