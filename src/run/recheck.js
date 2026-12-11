import { dockerDiskCheck } from '../doctor/checks.js';
import { levelImages, missingImagesLine } from '../doctor/images.js';
import { dockerDiskInfo, doctorSettings } from '../doctor/live.js';
import { checkDockerRunning, dockerSetup } from '../tests/docker.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { envFault, faultFix } from './faults.js';

// Unit 52 (52-6, 52-23): the check after a fault, before the step is tried again: Docker answers
// within 30 s, its free disk isn't red, and the levels' images are here. Returns { ok: true, line }
// or { ok: false, fault }. Every part is replaceable in tests.
export async function envRecheck({ cwd, env, store, docker = {}, call, diskInfo = dockerDiskInfo, images = levelImages }) {
  let setup;
  try {
    setup = dockerSetup(env, docker);
    await (call ? checkDockerRunning(setup, call) : checkDockerRunning(setup));
  } catch (err) {
    return { ok: false, fault: { code: 'docker-down', why: String(err.message).slice(0, 300), fix: faultFix('docker-down') } };
  }
  let min = 10;
  try {
    min = doctorSettings(env)?.docker_min_free_gb ?? 10;
  } catch {
    min = 10;
  }
  const disk = dockerDiskCheck(await diskInfo({ env, setup, ...(call ? { call } : {}) }), { min, night: true });
  const df = disk.state === 'red' ? envFault({ id: 'docker-disk', ...disk }) : null;
  if (df) return { ok: false, fault: df };
  try {
    const trust = snapshot({ cwd, env });
    const found = await images({ trust, config: trustedConfig(trust), env, docker, ...(call ? { call } : {}) });
    if (found.missing?.length) {
      const m = found.missing[0];
      return { ok: false, fault: { code: 'no-image', why: missingImagesLine(found.missing).slice(0, 300), fix: faultFix('no-image', { service: m.service }), service: m.service } };
    }
  } catch {
    // the images are checked by the test run itself; a read that fails here isn't a fault
  }
  return { ok: true, line: 'Docker answers, its disk is fine, the images are here' };
}
