import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';

import { EXIT } from '../exit-codes.js';
import { MiraiError } from '../errors.js';
import { readApprovedFile } from '../human-move.js';
import { lintPaths } from '../../lint/lint.js';
import { readFrontmatter } from '../../lint/frontmatter.js';
import { checkInitiative } from '../../store/connectors/common.js';
import { docsStoreFor } from '../../store/connectors/index.js';
import { openStore } from '../../store/home.js';
import { effectiveRegistry } from '../../trust/overlays.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import { workTreeChanges } from '../../store/git.js';
import { subjectHash, verifyResultFor } from '../../store/verify-results.js';
import { commitDocs } from '../../tess/run.js';
import { NO_SESSION } from '../../design/answers.js';
import { sitting } from '../../tickets/sitting.js';
import { epicTicketFiles, verifyOn } from '../../verify/gate.js';
import { refuseOnLint } from './approve.js';
import { renderEpicFile } from '../../tess/render.js';

// Unit 58j: an epic's decisions, written in and read once (src/tickets/sitting.js), for both places:
// `mirai tickets <initiative>`, from your session, does the writing and the reading (`read`); the approval
// only checks that they are done, and with --ask does them itself (`choose`, `read`).

export const commitChoices = ({ io, store, config, conn, initiative }) => {
  if (conn && conn.kind !== 'repo') return;
  if (workTreeChanges(store.checkout, store.gitEnv).length) commitDocs({ s: { store, config, initiative }, env: io.env, commits: [] }, 'your decisions on the ticket set', '');
};

// Whether the epic as it is now has its reading (or needs none).
export function hasReading({ store, config, base, id, path }) {
  return !verifyOn(config) || Boolean(verifyResultFor(store, id, subjectHash(readApprovedFile(base, base, path).bytes, epicTicketFiles(base, path, id))));
}

export async function settleEpic({ io, store, config, registry, project, base, conn, id, path, initiative, now, choose = null, read = false, command = 'verify' }) {
  return sitting({
    store, io, initiative, base, epicPath: path, tickets: epicTicketFiles(base, path, id), choose, now,
    check: !read ? null : (signing) => {
      renderEpicFile({ abs: join(base, path), root: base, registry, config, repo: store.checkout });
      const found = lintPaths({ root: base, paths: [join(base, posix.dirname(path))], files: null, registry, docsRoot: conn?.docsRoot ?? config.docs?.root ?? 'docs/mirai', project, repo: store.checkout }).problems.filter((p) => p.severity === 'error' && signing.has(p.file));
      refuseOnLint(io, [...new Set(found.map((p) => p.file))].map((f) => ({ path: f, errors: found.filter((p) => p.file === f) })));
    },
    commit: async () => commitChoices({ io, store, config, conn, initiative }),
    verify: async () => {
      if (hasReading({ store, config, base, id, path })) return;
      if (!read) throw Object.assign(new MiraiError('no fresh agent has read the set as it is now; nothing was signed', EXIT.BLOCKED), { code: 'no-verify', hint: NO_SESSION, next: `mirai tickets ${initiative}` });
      io.stdout.write('a fresh agent reads the result once; that can take half an hour, and you may leave\n');
      // Through mirai verify's own command: its token, its hook check, its progress and Ctrl-C.
      await (io.verifyCommand ?? (await import('./verify.js')).default).run({ positionals: [join(base, path)], values: {} }, io, { command });
      if (!hasReading({ store, config, base, id, path })) throw Object.assign(new MiraiError('the check of your decisions gave no result; your choices are kept, and nothing was signed', EXIT.BLOCKED), { code: 'no-verify', hint: 'run the same command again: it goes on from here' });
    },
  });
}

// An initiative's epic as the session's commands take it: { store, conn, config, registry, id, path, at }
// (`at`: what src/tickets/sitting.js reads), or null when it has none yet.
export function epicAt({ cwd, env, initiative }) {
  checkInitiative(initiative);
  const store = openStore({ cwd, env });
  const { conn } = docsStoreFor({ cwd, env, store });
  const abs = conn.pathOf('epic', initiative);
  if (!existsSync(abs)) return null;
  const { path, bytes } = readApprovedFile(conn.base, conn.base, abs);
  const id = String(readFrontmatter(bytes)?.value?.id ?? '');
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  return { store, conn, config, registry: effectiveRegistry(trust, store), id, path, at: { store, initiative, base: conn.base, epicPath: path, tickets: epicTicketFiles(conn.base, path, id) } };
}
