import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';

import { checkoutFiles } from '../store/git.js';
import { matches } from '../util/glob.js';
import { ignoredState } from './scope.js';
import { isWriteStaging } from './staging.js';

// Unit P01+P04 (F252, Jet's "B" 2026-12-23): the launch-end sweep. Claude Code's Linux sandbox (bwrap)
// applies a write-deny glob such as `<checkout>/**/.envrc` only to paths that exist when a command
// starts, so `mkdir -p sub; echo x > sub/.envrc` writes the file. So after every agent launch, before
// MIRAI accepts its result, the checkout's files that run by themselves (the `auto-run` class of the
// protected-path rules: registry/protected-paths/*.toml, the same list the launch denies writes to)
// are compared with how they were right before the launch. One the launch made or changed fails it,
// named with its rule; nothing is removed. Both systems: on macOS the sandbox already blocks these
// writes, so the sweep is defence in depth there, at the cost of one git listing and a hash of the few
// files that match.
//
// The files looked at: git's tracked and new files (any depth) and the ignored ones (ignoredState's
// walk, which the launch takes anyway for its scope check), so a gitignored `.envrc` counts too.

// The auto-run rules' patterns: [{ rule, pattern }].
export const autoRunPatterns = (rules) => rules.filter((r) => r.class === 'auto-run').flatMap((r) => r.paths.map((pattern) => ({ rule: r.name, pattern })));

// The rules (by name) and patterns a path matches, or null.
function hitsOf(patterns, path) {
  const hit = patterns.filter((p) => matches(p.pattern, path));
  return hit.length ? { rules: [...new Set(hit.map((h) => h.rule))], patterns: [...new Set(hit.map((h) => h.pattern))] } : null;
}

// A file's fingerprint by content (a link by its target), or null when it isn't there.
function print(root, path) {
  let st;
  try {
    st = lstatSync(join(root, path));
  } catch {
    return null;
  }
  if (st.isSymbolicLink()) {
    try {
      return `link:${readlinkSync(join(root, path))}`;
    } catch {
      return `link:?:${st.ino}:${st.mtimeMs}`;
    }
  }
  if (st.isDirectory()) return null;
  if (!st.isFile()) return `other:${st.mode}:${st.ino}`;
  try {
    return `${st.mode}:${createHash('sha256').update(readFileSync(join(root, path))).digest('hex')}`;
  } catch {
    // A file that can't be read still has a state: a change to it still shows.
    return `unreadable:${st.mode}:${st.size}:${st.ino}:${st.mtimeMs}:${st.ctimeMs}`;
  }
}

// The checkout's auto-run files and their fingerprints: { files: { path: print }, over }. `ignored`:
// an ignoredState() already taken (the launch's own), else one is taken here.
export function autoRunState({ root, env, rules, ignored = null }) {
  const patterns = autoRunPatterns(rules);
  const files = Object.create(null);
  const seen = ignored ?? ignoredState(root, env);
  const listed = checkoutFiles(root, env);
  for (const path of new Set([...listed, ...Object.keys(seen.state).filter((p) => !seen.state[p].startsWith('unreadable:'))])) {
    if (!hitsOf(patterns, path) || isWriteStaging(root, path)) continue;
    const p = print(root, path);
    if (p !== null) files[path] = p;
  }
  return { files, over: Boolean(seen.over) };
}

// What the launch made or changed: [{ path, change: 'new' | 'changed', rules, patterns }], sorted.
// A file that was there unchanged, or that the launch removed, is no finding (removing runs nothing).
export function sweepAutoRun({ before, after, rules }) {
  const patterns = autoRunPatterns(rules);
  const found = [];
  for (const path of Object.keys(after.files).sort()) {
    const was = before.files[path];
    if (was === after.files[path]) continue;
    found.push({ path, change: was === undefined ? 'new' : 'changed', ...hitsOf(patterns, path) });
  }
  return found;
}

// The refusal: each file, whether it's new or changed, and the rule; what to do next.
export function sweepRefusal(found) {
  const shown = found.slice(0, 10).map((f) => `${f.path} (${f.change}; rule ${f.rules.join(', ')}: ${f.patterns.join(', ')})`);
  return `the launch left ${found.length} file(s) that run by themselves, which an agent may not write (the protected-path class auto-run): ${shown.join(', ')}${found.length > 10 ? ` and ${found.length - 10} more` : ''}. They were left as they are: read each one, then remove it or discard the ticket's work`;
}
