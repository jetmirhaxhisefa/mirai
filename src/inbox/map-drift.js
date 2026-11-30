import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadRegistry } from '../config/registry.js';
import { projectInputs, REGISTRY_DIR } from '../install/render.js';
import { shapeOf } from '../lint/context.js';
import { lintText, projectOf } from '../lint/lint.js';
import { repoReader } from '../lint/repo.js';
import { scanApp } from '../setup/app-scan.js';
import { JOURNEYS_FILE, MAP_FILE } from '../setup/verify-skill.js';
import { plain } from '../status/text.js';

// The feature map's drift (unit 49, Decision 3 "B"): there's no post-merge hook, so the map's lint
// runs where you look, when the inbox collects. A route or handle the map names that the code no
// longer has, or a screen route the map's script finds with no row, is one FYI item with the
// command that drafts the map again. No map, or a map that can't be read: nothing to say here
// (`mirai lint` and doctor speak for a broken file).
export const REFRESH = 'mirai setup verify-app';
const DRIFT_CODES = new Set(['feature-map-route', 'feature-map-handle', 'feature-map-code']);

// The map's drift in the work tree: { gone: [reasons], unlisted: [routes] }, or null without a map.
export function mapDriftOf(root) {
  const abs = join(root, MAP_FILE);
  if (!existsSync(abs) || !lstatSync(abs).isFile()) return null;
  const text = readFileSync(abs, 'utf8');
  let config = {};
  try {
    ({ config } = projectInputs(root));
  } catch {
    config = {};
  }
  const registry = loadRegistry(join(root, REGISTRY_DIR));
  const journeys = join(root, JOURNEYS_FILE);
  const linked = existsSync(journeys) && lstatSync(journeys).isFile() ? { 'journeys.md': readFileSync(journeys, 'utf8') } : {};
  const reader = repoReader(root);
  const gone = lintText(text, { source: MAP_FILE, registry, project: projectOf(config), repo: root, linked }).filter((p) => p.severity === 'error' && DRIFT_CODES.has(p.code)).map((p) => p.reason);
  // The screen routes the script finds now, against the map's rows.
  const rows = [...text.matchAll(/^\|[^|\n]*\|\s*`(\/[^`]*)`\s*\|/gm)].map((m) => shapeOf(m[1]));
  const unlisted = scanApp({ reader }).screens.filter((r) => !rows.includes(shapeOf(r)));
  return { gone, unlisted };
}

// The inbox's FYI item for the store's checkout: [] or [{ kind, item, text, by }].
export function mapDrift(store) {
  let d;
  try {
    d = mapDriftOf(store.checkout);
  } catch {
    return [];
  }
  if (!d || (!d.gone.length && !d.unlisted.length)) return [];
  const why = [...d.gone, ...d.unlisted.map((r) => `the route ${r} has no row`)];
  return [{ kind: 'feature-map', item: MAP_FILE, text: `the feature map is out of date: \`${REFRESH}\` (${plain(why[0]).slice(0, 160)}${why.length > 1 ? `; ${why.length - 1} more` : ''})`, by: 'MIRAI' }];
}
