import { join } from 'node:path';

import { startedServices } from '../tests/compose.js';
import { checkDockerRunning, dockerCall, dockerSetup } from '../tests/docker.js';
import { trustedFile } from '../trust/snapshot.js';

// Unit 52 (52-18, F38): every service a test level or check starts (its service and what it
// depends on) has its image on this Mac. Read from the integration branch's compose files, as test
// runs read them (`docker compose config`), then `docker image inspect` per image. Returns
// { missing: [{ service, image, levels: [names] }], services } or { error } when Docker or Compose
// didn't answer. A missing image matters only to the levels that start that service.
export async function levelImages({ trust, config, env, call = dockerCall, docker = {} }) {
  const files = config?.compose?.files ?? [];
  if (!files.length || !config.compose?.env_file) return { missing: [], services: [] };
  let setup;
  try {
    setup = dockerSetup(env, docker);
    await checkDockerRunning(setup, call);
  } catch (err) {
    return { error: String(err.message).slice(0, 200) };
  }
  const tree = join(trust.dir, 'tree');
  try {
    for (const f of [...files, config.compose.env_file]) trustedFile(trust, f);
  } catch {
    return { error: 'a compose file or the env file isn\'t on the integration branch' };
  }
  const r = await call(setup, ['compose', '--progress', 'quiet', ...files.flatMap((f) => ['-f', join(tree, f)]), '--project-directory', tree, '--env-file', join(tree, config.compose.env_file), '--profile', '*', 'config', '--format', 'json'], { timeout: 60_000 });
  if (r.status !== 0) return { error: `docker compose config failed: ${String(r.stderr ?? '').trim().split('\n').pop() ?? ''}`.slice(0, 200) };
  let resolved;
  try {
    resolved = JSON.parse(r.stdout);
  } catch {
    return { error: 'docker compose config gave no readable JSON' };
  }
  const targets = [
    ...(config.testing?.levels ?? []).map((l) => ({ name: l.name, service: l.service })),
    ...Object.entries(config.checks ?? {}).map(([name, c]) => ({ name, service: Array.isArray(c) ? null : c?.service ?? null })),
  ].filter((t) => t.service && resolved.services?.[t.service]);
  const users = new Map();
  for (const t of targets) for (const s of startedServices(resolved, t.service)) users.set(s, [...(users.get(s) ?? []), t.name]);
  const missing = [];
  const seen = new Map();
  for (const [service, levels] of users) {
    const image = resolved.services[service]?.image;
    if (typeof image !== 'string' || !image) continue;
    if (!seen.has(image)) seen.set(image, (await call(setup, ['image', 'inspect', '--format', '{{.Id}}', image], { timeout: 20_000 })).status === 0);
    if (!seen.get(image)) missing.push({ service, image, levels });
  }
  return { missing, services: [...users.keys()] };
}

// A doctor line for the missing images, or null.
export const missingImagesLine = (missing) => (missing.length
  ? `${missing.map((m) => `${m.service}'s image ${m.image} isn't on this Mac (it stops ${m.levels.join(', ')}): docker compose build ${m.service}`).join('; ')}`
  : null);
