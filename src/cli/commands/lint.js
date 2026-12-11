import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EXIT } from '../exit-codes.js';
import { MiraiError, UsageError } from '../errors.js';
import { escapeInvisible } from '../../status/text.js';
import { readConfigFile, checkConfig, PROJECT_CONFIG } from '../../config/load.js';
import { loadRegistry } from '../../config/registry.js';
import { projectOverlays } from '../../trust/overlays.js';
import { frameworkDefaults } from '../../config/defaults.js';
import { topLevel, lsFiles } from '../../store/git.js';
import { lintPaths, LintPathError, projectOf } from '../../lint/lint.js';
import { registeredEpics } from '../../epic/flow.js';
import { openStore } from '../../store/home.js';
import { docsStoreFor } from '../../store/connectors/index.js';

// mirai lint [<path>...] [--json] (unit 07b). Checks the shape of MIRAI documents and writes
// nothing. Exit 0 when clean (warnings allowed), 1 with problems, 2 on a usage error, 3 on a
// broken registry or config.

// MIRAI's own definitions, shipped with it. The command takes no flag or environment variable
// for another registry, so nothing can point a real run at a looser one; tests build the
// command with a fixture registry.
export const REGISTRY_DIR = fileURLToPath(new URL('../../../registry/', import.meta.url));

const clean = (text) => escapeInvisible(String(text)).replace(/[\u0000-\u001f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function createLintCommand({ registryDir = REGISTRY_DIR } = {}) {
  return {
    name: 'lint',
    summary: 'Check the shape of MIRAI documents (frontmatter, sections, IDs, links)',
    usage: 'mirai lint [<path>...] [--json]',
    positionals: { min: 0, max: 100_000 },
    options: {
      json: { type: 'boolean', description: 'print the result as JSON' },
    },
    run(args, io) {
      const top = gitTop(io);
      const root = top ?? io.cwd;
      if (!top && args.positionals.length === 0) {
        throw new UsageError('not inside a git repo, so name the files or folders to lint', 'for example: mirai lint docs/');
      }
      const { docsRoot, project } = projectSettings(root);
      // Unit 37: the project's overlays, approved as they are now, from the integration branch.
      const own = top ? projectOverlays({ cwd: io.cwd, env: io.env, registry: loadRegistry(registryDir), checkout: top }) : { registry: loadRegistry(registryDir), skipped: [], note: null };
      const { registry } = own;
      for (const line of [...(own.note ? [own.note] : []), ...own.skipped.map((x) => x.line)]) io.stderr.write(`${clean(line)}\n`);
      // In a git repo, the files are git's list: tracked and new ones, without what
      // .gitignore excludes.
      const files = top ? lsFiles(top, ['.'], io.env) : null;
      if (top && files === null) throw new MiraiError("git couldn't list the repo's files", EXIT.FAILURE);
      // Unit 38: with the local store, the documents are in MIRAI's store on this Mac: linted too
      // with no paths, or when a path names them; their problems are shown with full paths.
      const local = top ? localDocs(io) : null;
      const asked = args.positionals.map((p) => resolve(io.cwd, p));
      const inLocal = (p) => local && (p === local.base || p.startsWith(`${local.base}/`));
      const repoPaths = asked.filter((p) => !inLocal(p));
      const localPaths = asked.filter(inLocal);
      let result = { files: 0, skipped: 0, problems: [] };
      try {
        // Unit 53 (53-5): a started epic's flow, from its branch record in the store (none without one).
        const epics = top ? storeEpics(io) : null;
        const epicFlow = epics ? (id) => epics.get(id) ?? null : null;
        if (!asked.length || repoPaths.length) result = lintPaths({ root, paths: repoPaths, files, registry, docsRoot, project, epicFlow });
        const own = local && (asked.length ? localPaths : existsSync(local.docs) ? [local.docs] : []);
        if (own && own.length) {
          const r = lintPaths({ root: local.base, paths: own, files: null, registry, docsRoot: local.docsRoot, project });
          result = { files: result.files + r.files, skipped: result.skipped + r.skipped, problems: [...result.problems, ...r.problems.map((p) => ({ ...p, file: join(local.base, p.file) }))] };
        }
      } catch (err) {
        if (err instanceof LintPathError) throw new UsageError(clean(err.message), 'lint files or folders inside the repo');
        throw err;
      }
      const errors = result.problems.filter((p) => p.severity === 'error').length;
      const warnings = result.problems.length - errors;
      if (args.values.json) {
        // Escaped like the text output, so a file name or heading can't reach a CI log raw.
        const data = { schema_version: 1, files: result.files, skipped: result.skipped, errors, warnings, problems: result.problems };
        io.stdout.write(`${escapeInvisible(JSON.stringify(data, null, 2))}\n`);
      } else {
        for (const p of result.problems) {
          io.stdout.write(clean(`${p.file}:${p.line}:${p.column}: ${p.severity === 'warning' ? 'warning: ' : ''}${p.reason}`) + '\n');
          if (p.hint) io.stdout.write(`  hint: ${clean(p.hint)}\n`);
        }
        io.stdout.write(`${plural(result.files, 'file')}, ${plural(errors, 'problem')}, ${plural(warnings, 'warning')}, ${result.skipped} skipped\n`);
      }
      return errors > 0 ? EXIT.FAILURE : EXIT.OK;
    },
  };
}

export default createLintCommand();

// The checkout's top folder, or null outside git (or without git).
function gitTop(io) {
  try {
    return topLevel(io.cwd, io.env);
  } catch (err) {
    if (err instanceof MiraiError) return null;
    throw err;
  }
}

// The local store's documents, when the project keeps them there (unit 38): { base, docsRoot,
// docs }, or null (the repo store, or no MIRAI store for this repo yet).
function localDocs(io) {
  try {
    const store = openStore({ cwd: io.cwd, env: io.env });
    const { conn } = docsStoreFor({ cwd: io.cwd, env: io.env, store, trusted: false });
    if (conn.kind !== 'local' || !existsSync(conn.base)) return null;
    const base = realpathSync(conn.base);
    return { base, docsRoot: conn.docsRoot, docs: join(base, conn.docsRoot) };
  } catch (err) {
    if (err.code === 'store-change') throw err;
    return null;
  }
}

// `[docs] root` and the repo names from the project config, or the defaults before
// `mirai init`. Only the project layer is read: both are team policy, which personal files
// can't change.
function projectSettings(root) {
  let config = frameworkDefaults();
  if (existsSync(join(root, PROJECT_CONFIG))) {
    const file = readConfigFile(join(root, PROJECT_CONFIG), { trust: 'project', source: PROJECT_CONFIG, within: root });
    config = checkConfig([{ kind: 'project', file }]).config;
  }
  return { docsRoot: config.docs.root, project: projectOf(config) };
}

// The epic branch records registered in this checkout's store, or null without a store.
function storeEpics(io) {
  try {
    return registeredEpics(openStore({ cwd: io.cwd, env: io.env }));
  } catch {
    return null;
  }
}
