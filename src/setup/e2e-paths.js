import { parseToml } from '../config/toml.js';
import { e2eLevelOf, e2ePathsFromLevel } from '../config/e2e.js';

// Setup's `[testing] e2e_paths` (unit 51, Decision 2; Jet's Q-2 "A"): the Playwright level's test
// folder (its `report_root`) and everything in it, "<report_root>/**", so the protected rule `e2e`
// covers the E2E tests and only QA writes them. A project with no Playwright level gets no key and no
// E2E step. `mirai setup verify-app --e2e-paths` writes it into .mirai/config.toml (for you to commit);
// `mirai detect`'s draft proposes it; `mirai doctor` names a Playwright level without it as a gap.

export const E2E_PATHS_COMMAND = 'mirai setup verify-app --e2e-paths';

// What setup would write for this config: { level, paths } or null (no Playwright level, or one
// with no report_root to read the folder from).
export function proposedE2ePaths(config) {
  const level = e2eLevelOf(config);
  const paths = e2ePathsFromLevel(level);
  return level && paths.length ? { level: level.name, paths } : null;
}

const tomlList = (list) => `[${list.map((p) => JSON.stringify(p)).join(', ')}]`;

// The config's text with `e2e_paths` under [testing]: { text, paths, level } or { already } (the key
// is there) or { none } (nothing to propose). Every other line is kept as it is; the result parses.
export function e2ePathsText(configText, config) {
  if (config?.testing?.e2e_paths?.length) return { already: [...config.testing.e2e_paths] };
  const p = proposedE2ePaths(config);
  if (!p) return { none: true };
  const text = String(configText).replace(/\n*$/, '\n');
  const lines = text.split('\n');
  const line = `e2e_paths = ${tomlList(p.paths)}`;
  const comment = `# Unit 51: the E2E tests (the ${p.level} level's report folder) are QA's: only the QA agent writes them.`;
  const table = lines.findIndex((l) => /^\s*\[testing\]\s*(#.*)?$/.test(l));
  let next;
  if (table >= 0) next = [...lines.slice(0, table + 1), comment, line, ...lines.slice(table + 1)].join('\n');
  else {
    const levels = lines.findIndex((l) => /^\s*\[\[testing\.levels\]\]/.test(l));
    const block = ['[testing]', comment, line, ''];
    next = levels >= 0 ? [...lines.slice(0, levels), ...block, ...lines.slice(levels)].join('\n') : `${text}\n${block.join('\n')}`;
  }
  parseToml(Buffer.from(next), { source: '.mirai/config.toml' });
  return { text: next, paths: p.paths, level: p.level };
}
