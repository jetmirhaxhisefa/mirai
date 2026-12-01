import { posix } from 'node:path';

import { matches } from '../util/glob.js';

// The E2E paths and level (unit 51; design/01 §8a, D-44; Jet's decision 2, 2026-11-30). The project's
// E2E tests live under `[testing] e2e_paths` (setup fills it from the Playwright level's `report_root`,
// "<report_root>/**"); the protected rule `e2e` (src/trust/protected.js) lets only the `qa` role change
// them: Ivy's E2E step writes there, Kai's sandbox and hook refuse it, the plan lint refuses a plan
// that names an E2E file in Kai's Code map. A project with no E2E level has no `e2e_paths` and no E2E
// step. Plain data, no I/O: the strict bundle (a cage root), the lint, setup and the step all read it.

// The project's E2E level: the one test level with the Playwright adapter (never a script level or a
// named QA command), or null.
export function e2eLevelOf(config) {
  return (config?.testing?.levels ?? []).find((l) => l?.adapter === 'playwright' && l.script !== true && l.qa_command !== true) ?? null;
}

// The `e2e_paths` setup writes for a level: its report folder and everything in it, or [] when the
// level names no report_root.
export function e2ePathsFromLevel(level) {
  const root = typeof level?.report_root === 'string' ? level.report_root.replace(/\/+$/, '') : '';
  return root ? [`${root}/**`] : [];
}

// The project's E2E paths, as the trust root's config writes them.
export const e2ePathsOf = (config) => [...(config?.testing?.e2e_paths ?? [])];

// Whether a repo-relative path is an E2E file of the project.
export const isE2ePath = (paths, path) => typeof path === 'string' && path !== '' && paths.some((p) => matches(p, path.replace(/^\.\//, '')));

// The folders a list of E2E paths opens: each pattern's fixed part before its first wildcard, as a
// repo-relative folder ("e2e/tests/**" → "e2e/tests"). A pattern with no fixed folder (a bare name
// like "*.spec.ts", which would match at any depth) opens nothing: it can't be turned into one root.
export function e2eRoots(paths) {
  const out = [];
  for (const p of paths) {
    if (typeof p !== 'string' || p.startsWith('!')) continue;
    const plain = p.replace(/^\/+/, '');
    if (!plain.includes('/')) continue;
    const parts = plain.split('/');
    const stop = parts.findIndex((x) => /[*?{]/.test(x));
    const fixed = (stop < 0 ? parts : parts.slice(0, stop)).filter(Boolean);
    if (stop < 0 && !p.endsWith('/')) fixed.pop();
    const dir = posix.normalize(fixed.join('/'));
    if (dir && dir !== '.' && !dir.startsWith('..')) out.push(dir);
  }
  return [...new Set(out)].sort();
}

// The E2E level's own folder, which holds its Playwright config beside the tests: report_root's
// parent ("e2e/tests" → "e2e"), or report_root itself when that is a top folder (its parent would be
// the whole repo, and Ivy's reads are black-box).
export function e2eLevelFolder(level) {
  const root = typeof level?.report_root === 'string' ? level.report_root.replace(/\/+$/, '') : '';
  if (!root) return null;
  const parent = posix.dirname(root);
  return parent === '.' || parent === '' ? root : parent;
}
