import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

import { readScreenshots, runTest, SCREENSHOT_LIMITS, SCRIPT_MAX_BYTES, QA_SCRIPT } from '../../src/tests/run.js';
import { inlineResult, runTests, screenshotImages } from '../../src/mcp/tools/tests.js';
import { mcpPolicyTools, testTools } from '../../src/launch/strict.js';
import { checkConfig } from '../../src/config/load.js';
import { CONFIG, fakeDocker, installed, resolvedApp, tempDir } from './run-fixture.js';

// Unit 49 T1: qa-explore, a level that takes a script as content. Without Docker: a fake docker
// records every call and leaves what the script would (screenshots in out/, a stray write in the
// copy). The real runs are P2 and the red team's ct-qa-* cases.

const QA = `${CONFIG}\n[[testing.levels]]\nname = "qa-explore"\ncommand = ["node"]\nservice = "app"\nrun = "oneoff"\nscript = true\n`;
// A PNG's first bytes are enough for MIRAI: it never decodes an image.
const png = (n, size = 64) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(size - 8, n)]);
const SCRIPT = 'const out = process.argv[2];\nconsole.log("RT start", out);\n';

test('49 T1: script only for a script = true level, and a script level only with one; the size cap; before anything runs', async () => {
  const r = installed({ config: QA });
  const f = fakeDocker({ resolved: resolvedApp() });
  await assert.rejects(runTest({ cwd: r.root, env: r.env, name: 'unit', script: SCRIPT, docker: f.docker }), (e) => e.code === 'no-script-level' && /doesn't take a script/.test(e.message));
  await assert.rejects(runTest({ cwd: r.root, env: r.env, name: 'qa-explore', docker: f.docker }), (e) => e.code === 'needs-script');
  await assert.rejects(runTest({ cwd: r.root, env: r.env, name: 'qa-explore', script: 'x'.repeat(SCRIPT_MAX_BYTES + 1), docker: f.docker }), (e) => e.code === 'bad-script' && /64|65536/.test(e.message));
  await assert.rejects(runTest({ cwd: r.root, env: r.env, name: 'qa-explore', script: 'a\0b', docker: f.docker }), (e) => e.code === 'bad-script');
  await assert.rejects(runTest({ cwd: r.root, env: r.env, name: 'qa-explore', script: SCRIPT, path: 'README.md', docker: f.docker }), (e) => e.code === 'bad-script');
  assert.equal(f.calls().length, 0, 'refused before Docker');
  // The config: script is a boolean on a level.
  assert.throws(() => checkConfig([{ kind: 'project', file: { value: { schema_version: 1, git: { integration_branch: 'main' }, testing: { levels: [{ name: 'q', command: ['node'], script: 'yes' }] } }, source: 'c.toml' } }]));
  // The templates and the server's policy name the script levels only when there are some.
  const cfg = { compose: { files: ['c.yml'], env_file: '.env.test' }, testing: { levels: [{ name: 'unit', service: 'app', command: ['t'] }, { name: 'qa-explore', service: 'pw', command: ['node'], script: true }] } };
  assert.deepEqual(testTools(cfg), { levels: ['unit', 'qa-explore'], checks: [], scripts: ['qa-explore'] });
  assert.deepEqual(testTools({ ...cfg, testing: { levels: [cfg.testing.levels[0]] } }), { levels: ['unit'], checks: [] });
  assert.deepEqual(mcpPolicyTools({ mcp: { tests: testTools(cfg), log: [] } }).run_tests, { levels: ['unit', 'qa-explore'], scripts: ['qa-explore'] });
});

test('49 T1: the run: the script written to out/ and run by the level\'s command in its container; screenshots kept with their caps; a write outside out/ isn\'t kept', async () => {
  const r = installed({ config: QA });
  const shots = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`AC-${String(i + 1).padStart(2, '0')}.png`, png(i + 1)]));
  shots['big.png'] = Buffer.alloc(SCREENSHOT_LIMITS.bytes + 1, 1);
  shots['page.html'] = '<html><body>Tasks</body></html>';
  const f = fakeDocker({ resolved: resolvedApp({ working_dir: '/e2e' }), outFiles: shots, copyFiles: { 'stray.txt': 'written outside out/\n' } });
  const res = await runTest({ cwd: r.root, env: r.env, name: 'qa-explore', script: SCRIPT, by: 'agent', docker: f.docker });
  assert.equal(res.outcome, 'pass');
  const run = f.calls().find((c) => c.args.includes('run')).args;
  const tail = run.slice(run.indexOf('run'));
  assert.deepEqual(tail.slice(-4), ['app', 'node', `/mirai/out/${QA_SCRIPT}`, '/mirai/out']);
  assert.ok(tail.includes('MIRAI_OUT=/mirai/out'), tail.join(' '));
  // The runner adds nothing stack-specific (14c T13): how the interpreter finds its packages is the
  // level's command, as setup writes it (env NODE_PATH=… node, in src/setup/verify-app.js).
  assert.ok(!tail.some((a) => a.startsWith('NODE_PATH=')));
  // The script is content, in the run's output folder, byte for byte; its hash is in the result.
  assert.equal(readFileSync(join(res.dir, 'out', QA_SCRIPT), 'utf8'), SCRIPT);
  assert.deepEqual(res.script, { bytes: Buffer.byteLength(SCRIPT), sha256: createHash('sha256').update(SCRIPT).digest('hex') });
  // At most 20 screenshots, 5 MB each; the rest named with why.
  assert.equal(res.screenshots.length, SCREENSHOT_LIMITS.count);
  assert.deepEqual(res.screenshots[0], { path: 'AC-01.png', size: 64, sha256: createHash('sha256').update(png(1)).digest('hex') });
  const left = Object.fromEntries(res.screenshots_left_out.map((x) => [x.path, x.why]));
  assert.match(left['big.png'], /over 5242880/);
  assert.match(left['AC-21.png'], /past the first 20/);
  // Kept in the store with the run.
  const stored = JSON.parse(readFileSync(join(res.dir, 'result.json'), 'utf8'));
  assert.equal(stored.screenshots.length, 20);
  assert.ok(existsSync(join(res.dir, 'out', 'AC-01.png')));
  // A write outside out/ went into the copy, which is gone: not kept, not listed.
  assert.equal(existsSync(join(res.dir, 'tree')), false);
  assert.ok(!res.out_files.some((x) => /stray/.test(x.path)));
  assert.ok(res.out_files.some((x) => x.path === 'page.html'));
});

test('49 T1: a screenshot that\'s a link is never read; the network is checked after the start as for every level', async () => {
  const out = tempDir('out');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(out, 'a.png'), png(1));
  symlinkSync('/etc/hosts', join(out, 'evil.png'));
  const got = readScreenshots(out);
  assert.deepEqual(got.kept.map((x) => x.path), ['a.png']);
  assert.deepEqual(got.left, [{ path: 'evil.png', why: 'a link' }]);
  // A network with outside access (the script could reach the internet) stops the run.
  const r = installed({ config: QA });
  const inspect = JSON.stringify([{ Name: '/x', Config: { Labels: { 'com.docker.compose.service': 'app' } }, HostConfig: {}, NetworkSettings: { Networks: {} }, Mounts: [{ Type: 'bind', Source: '@COPY@' }, { Type: 'bind', Source: '@OUT@' }] }]);
  const f = fakeDocker({ resolved: resolvedApp(), inspect });
  const res = await runTest({ cwd: r.root, env: r.env, name: 'qa-explore', script: SCRIPT, by: 'agent', docker: f.docker });
  assert.equal(res.outcome, 'pass');
  const calls = f.calls().map((c) => c.args.join(' '));
  assert.ok(calls.some((c) => c.startsWith('inspect oneoff1')), 'the one-off container is inspected after it starts');
  const frozen = JSON.parse(readFileSync(join(res.dir, 'compose.frozen.json'), 'utf8'));
  assert.equal(frozen.networks.default.internal, true, 'its network has no way out');
});

test('49 T1: run_tests through MCP: script checked (form, size, alone, only for a script level), the reply lists the screenshots and carries each as image content', async () => {
  const policy = { tools: { run_tests: { levels: ['unit', 'qa-explore'], scripts: ['qa-explore'] } } };
  const plainPolicy = { tools: { run_tests: { levels: ['unit'] } } };
  assert.ok(runTests.schema(policy).properties.script);
  assert.equal(runTests.schema(plainPolicy).properties.script, undefined, 'no script level, no script argument');
  assert.deepEqual(runTests.check({ level: 'qa-explore', script: SCRIPT }, policy), { args: { name: 'qa-explore', path: null, script: SCRIPT } });
  for (const [args, re] of [
    [{ level: 'unit', script: SCRIPT }, /unit takes no script/], [{ level: 'qa-explore' }, /runs a script you pass/], [{ level: 'qa-explore', script: '' }, /script's text/],
    [{ level: 'qa-explore', script: 'x'.repeat(SCRIPT_MAX_BYTES + 1) }, /over 65536 bytes/], [{ level: 'qa-explore', script: SCRIPT, path: 'a' }, /runs alone/],
  ]) assert.match(runTests.check(args, policy).refused, re, JSON.stringify(args).slice(0, 80));
  // The reply: screenshots by name and size, and each image read again from the run's folder.
  const r = installed({ config: QA });
  const f = fakeDocker({ resolved: resolvedApp(), outFiles: { 'AC-1-1.png': png(7), 'AC-1-2.png': png(8) } });
  const res = await runTest({ cwd: r.root, env: r.env, name: 'qa-explore', script: SCRIPT, by: 'agent', docker: f.docker });
  const inline = inlineResult(res);
  assert.deepEqual(inline.screenshots, [{ path: 'AC-1-1.png', size: 64 }, { path: 'AC-1-2.png', size: 64 }]);
  assert.ok(!JSON.stringify(inline).includes(res.dir), 'no store path in the reply');
  const images = screenshotImages(res);
  assert.deepEqual(images.map((i) => [i.type, i.mimeType, Buffer.from(i.data, 'base64').equals(png(7)) || Buffer.from(i.data, 'base64').equals(png(8))]), [['image', 'image/png', true], ['image', 'image/png', true]]);
  // A screenshot changed after the run (not the file that was kept) isn't sent.
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(res.dir, 'out', 'AC-1-2.png'), png(9));
  assert.equal(screenshotImages(res).length, 1);
  // Through the tool's run: the executor gets the script; the images come with the body.
  let seen = null;
  const ctx = { policy: { checkout: r.root, kind: 'headless', tools: policy.tools }, env: r.env, trust: null, deps: { runTest: async (o) => { seen = o; return res; } }, sameRepo: () => true, stop: () => ({}), clean: (s) => s, signal: null, note: () => {} };
  const outTool = await runTests.run({ name: 'qa-explore', path: null, script: SCRIPT }, ctx);
  assert.equal(seen.script, SCRIPT);
  assert.equal(outTool.images.length, 1);
  assert.equal(outTool.body.screenshots.length, 2);
});
