import { StoreError } from '../cli/errors.js';
import { storeDir } from '../os/index.js';

// The MIRAI home (unit 05a; D-47), outside every project: your user's Application Support on
// macOS, the XDG data folder on Linux (unit P01+P04, A.2; src/os/). Its own module (unit 14b) so
// the low-level store modules can use it without home.js's imports. `HOME` comes from the CLI's
// env, so tests use a temporary one. There is deliberately no MIRAI_HOME override: it would let
// MIRAI be pointed at a store someone else wrote; Linux's XDG_DATA_HOME is honoured only when it
// is yours and private (src/os/index.js, storeDir).
export function miraiHome(env) {
  try {
    return storeDir(env);
  } catch (err) {
    if (err?.code === 'bad-store-location') throw new StoreError(err.message, { code: /^HOME is not set/.test(err.message) ? 'no-home' : 'bad-store-location', hint: err.hint });
    throw err;
  }
}
