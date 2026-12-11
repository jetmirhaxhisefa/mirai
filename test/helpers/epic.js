import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createMachineKey, writePublicKeyFile, branchKeys } from '../../src/sign/keys.js';
import { loadRecordSigner } from '../../src/sign/signer.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent } from '../../src/store/journal.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { ensureEpicBranch } from '../../src/epic/branch.js';
import { installed, tempDir } from '../tests/run-fixture.js';

// Unit 53: a repo with MIRAI installed, the machine key committed on main, your identity, and a
// bare repo as the host (its path is the push URL, as HOST_URL allows in tests).
// `docs`: the epic BKT-50 (`branches` as given) and its tickets BKT-51..53 on main (BKT-52 after
// BKT-51), as ticketFlow and the pick read them.
export const epicDocs = ({ branches = 'epic', after = { 'BKT-52': ['BKT-51'] } } = {}) => ({
  'docs/mirai/holidays/epic-holidays.md': `---\nid: BKT-50\ntype: epic\nbranches: ${branches}\nrelease: per-ticket\n---\n# German public holidays\n`,
  ...Object.fromEntries(['BKT-51', 'BKT-52', 'BKT-53'].map((k, i) => [`docs/mirai/holidays/tickets/${k}.md`, `---\nid: ${k}\ntype: story\nepic: BKT-50\n${after[k] ? `after: [${after[k].join(', ')}]\n` : ''}---\n# Holiday ticket ${i + 1}\n`])),
});
export function epicRepo({ machine = true, docs = null } = {}) {
  const f = installed(docs ? { files: docs } : {});
  mkdirSync(join(f.home, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  chmodSync(join(f.home, '.config', 'mirai'), 0o700);
  chmodSync(join(f.home, '.config'), 0o700);
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  if (machine) {
    const m = createMachineKey(f.env);
    writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
    f.git('add', '-A');
    f.git('commit', '-qm', 'the machine key');
  }
  const bare = join(tempDir('host53'), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
  f.git('push', '-q', bare, 'main');
  const io = { cwd: f.root, env: f.env };
  const store = openStore(io);
  const host = { pushUrl: bare, helper: null, ca: null };
  const keys = () => branchKeys(store.checkout, store.branch, store.gitEnv);
  const make = (epic = 'BKT-50', o = {}) => {
    const trust = snapshot(io);
    return ensureEpicBranch({ store, env: f.env, trust, config: trustedConfig(trust), keys: keys(), signer: () => loadRecordSigner(f.env, store), epic, branch: `epic/${epic}`, host, unattended: true, ...o });
  };
  const hostTip = (branch) => {
    try {
      return execFileSync('/usr/bin/git', ['--git-dir', bare, 'rev-parse', '--verify', '-q', branch]).toString().trim();
    } catch {
      return null;
    }
  };
  // A ticket's commit on its own branch from the epic tip, landed as MIRAI lands it: the
  // machine-signed `landed` line, then a merge commit (never squash) into the epic branch.
  const land = (ticket, file, { epic = 'BKT-50', edit = null } = {}) => {
    const branch = `epic/${epic}`;
    f.git('checkout', '-q', branch);
    const parent = f.git('rev-parse', 'HEAD');
    f.git('checkout', '-qb', `feature/${ticket}`);
    writeFileSync(join(f.root, file), `${ticket}\n`);
    f.git('add', '-A');
    f.git('commit', '-qm', `${ticket}: change`);
    const head = f.git('rev-parse', 'HEAD');
    appendEvent(store, { type: 'landed', by: 'machine', ticket, epic, mr: 7, head, parent, code_hash: `sha256:${'a'.repeat(64)}`, proofs: { review: head, gate: head } }, { signer: loadRecordSigner(f.env, store) });
    f.git('checkout', '-q', branch);
    f.git('merge', '-q', '--no-ff', '-m', `Merge ${ticket}`, `feature/${ticket}`);
    if (edit) {
      writeFileSync(join(f.root, edit), 'slipped in\n');
      f.git('add', '-A');
      f.git('commit', '-q', '--amend', '--no-edit');
    }
    f.git('checkout', '-q', 'main');
    return { head, parent, merge: f.git('rev-parse', branch) };
  };
  return { ...f, io, store, bare, host, keys, make, hostTip, land };
}
