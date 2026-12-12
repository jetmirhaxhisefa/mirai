import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { makeUpdateRecord, recordText, updatePath } from '../../src/ci/records.js';
import { documentsPreCommit } from '../../src/hooks/pre-commit.js';
import { branchKeys, createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { openStore } from '../../src/store/home.js';
import { installed } from '../tests/run-fixture.js';

// Unit 55 (F145): `mirai init --refresh` writes your signed update record (54-13) for you to commit;
// MIRAI's pre-commit hook refused it as "not a record MIRAI writes". It now verifies it, as CI does.
test('F145: the pre-commit hook takes a signed update record and refuses a forged one or a stray file', () => {
  const f = installed({});
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  const store = openStore({ cwd: f.root, env: f.env });
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const rec = makeUpdateRecord({ version: '0.4.9', lockDigest: 'a'.repeat(64), repoId: store.repoId, signer: loadSigner(f.env, store) });
  const rel = updatePath('0.4.9', 'a'.repeat(64));
  const put = (path, text) => {
    mkdirSync(dirname(join(f.root, path)), { recursive: true });
    writeFileSync(join(f.root, path), text);
    f.git('add', path);
  };
  put(rel, recordText(rec));
  assert.deepEqual(documentsPreCommit({ root: f.root, env: f.env, store, keys }).refused, []);
  put(rel, recordText({ ...rec, version: '9.9.9' }));
  assert.match(documentsPreCommit({ root: f.root, env: f.env, store, keys }).refused[0].why, /signature doesn't verify/);
  f.git('rm', '-q', '--cached', rel);
  put('.mirai/records/_mirai/notes.json', '{}\n');
  assert.match(documentsPreCommit({ root: f.root, env: f.env, store, keys }).refused[0].why, /isn't a record MIRAI writes/);
});
