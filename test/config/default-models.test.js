import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { FRAMEWORK_PARTS, PACKAGE_ROOT } from '../../src/install/parts.js';
import { init } from '../../src/install/init.js';
import { frameworkDefaults } from '../../src/config/defaults.js';
import { knownModel, shippedModels } from '../../src/agent/models.js';
import { personalModels, withPersonalModels } from '../../src/config/personal-models.js';
import { openStore } from '../../src/store/home.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { gitIn, tempDir } from '../tests/run-fixture.js';

// The defaults moved to the 5.6 models (Jet, 2026-12-24). A project installed with a MIRAI whose
// defaults were 5.5, then updated with this one: a tier nobody set follows, a pinned one stays.

const OLD = { standard: 'claude-sonnet-5-5', deep: 'claude-opus-5-5' };
const NEW = { standard: 'claude-sonnet-5-6', deep: 'claude-opus-5-6' };

// This MIRAI with yesterday's defaults: its own code installs and renders the project.
function oldMirai() {
  const dir = join(tempDir('old-mirai'), 'pkg');
  for (const p of FRAMEWORK_PARTS) cpSync(join(PACKAGE_ROOT, p), join(dir, p), { recursive: true });
  const file = join(dir, 'src', 'config', 'defaults.js');
  let text = readFileSync(file, 'utf8');
  for (const t of ['standard', 'deep']) {
    assert.ok(text.includes(`${t}: '${NEW[t]}'`));
    text = text.replace(`${t}: '${NEW[t]}'`, `${t}: '${OLD[t]}'`);
  }
  writeFileSync(file, text);
  return dir;
}

async function updated(models = '') {
  const old = oldMirai();
  const root = tempDir('repo');
  const home = tempDir('home');
  const env = { PATH: '/usr/bin:/bin', HOME: home };
  const git = gitIn(root, home);
  git('init', '-q', '-b', 'main');
  writeFileSync(join(root, 'README.md'), '# r\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  (await import(join(old, 'src/install/init.js'))).init({ cwd: root, env, branch: 'main', packageRoot: old });
  const cfg = join(root, '.mirai', 'config.toml');
  if (models) {
    writeFileSync(cfg, `${readFileSync(cfg, 'utf8')}\n${models}`);
    (await import(join(old, 'src/install/render.js'))).render({ cwd: root, env });
  }
  git('add', '-A');
  git('commit', '-qm', 'the old MIRAI');
  // What every session and launch reads: main's config, and the model written in an agent's file.
  const kai = () => /^model: "?([^"\n]+)"?$/m.exec(readFileSync(join(root, '.claude/agents/mirai-developer.md'), 'utf8'))[1];
  const kaiBefore = kai();
  init({ cwd: root, env, refresh: true });
  git('add', '-A');
  git('commit', '-qm', 'the update');
  return { root, env, kaiBefore, kai: kai(), config: trustedConfig(snapshot({ cwd: root, env })).models };
}

test('the 5.6 defaults: a project that set nothing gets them with the update', async () => {
  const r = await updated();
  assert.equal(r.kaiBefore, OLD.standard);
  assert.deepEqual([r.config.standard, r.config.deep, r.config.light], [NEW.standard, NEW.deep, 'claude-haiku-5-5']);
  assert.equal(r.kai, NEW.standard, 'its agents\' files too');
});

test('the 5.6 defaults: a pinned model stays through the update, also when it is the old default; the other tier follows', async () => {
  const r = await updated('[models]\nstandard = "claude-sonnet-5-5"\n');
  assert.deepEqual([r.config.standard, r.config.deep], [OLD.standard, NEW.deep]);
  assert.equal(r.kai, OLD.standard);
  const deep = await updated('[models]\ndeep = "claude-opus-5-5"\n');
  assert.deepEqual([deep.config.standard, deep.config.deep], [NEW.standard, OLD.deep]);
});

test('the 5.6 defaults: a personal model stays; the 5.5 models are still known', async () => {
  const r = await updated();
  const store = openStore({ cwd: r.root, env: r.env });
  writeFileSync(join(store.dir, 'config.user.toml'), 'schema_version = 1\n[models]\nstandard = "claude-sonnet-5-5"\n', { mode: 0o600 });
  const list = shippedModels(join(r.root, '.mirai', 'framework', 'registry'));
  assert.equal(personalModels(store, { known: (m) => knownModel(list, m).known }).models.standard, OLD.standard);
  assert.equal(withPersonalModels({ models: r.config }, store).config.models.standard, OLD.standard);
  for (const m of [...Object.values(OLD), ...Object.values(frameworkDefaults().models)]) assert.deepEqual(knownModel(list, m), { known: true, alias: false }, m);
});
