// dockerdown.mjs <work> down|up: points the probe home's own Docker socket link at nothing, or back
// at Docker Desktop's socket. Jet's Docker Desktop is never stopped; only this probe sees "down".
import { lstatSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
const [work, what] = process.argv.slice(2);
const link = join(work, 'home', '.docker', 'run', 'docker.sock');
const real = join(process.env.HOME, '.docker', 'run', 'docker.sock');
if (!lstatSync(link).isSymbolicLink()) throw new Error(`${link} isn't the probe's link`);
rmSync(link);
symlinkSync(what === 'down' ? join(work, 'no-docker.sock') : real, link);
console.log(`${link} → ${readlinkSync(link)}`);
