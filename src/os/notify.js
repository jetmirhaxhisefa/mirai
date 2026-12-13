import { spawnSync } from 'node:child_process';
import { accessSync, constants, readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { delimiter, join } from 'node:path';

// Unit 55 (55-22, 55-23): a desktop notification and an optional phone push, sent by the
// orchestrator only (never from a launch). The text is data: it travels in environment variables
// or as separate arguments, never inside a script, so a title holding quotes, `$(…)`, a newline or
// AppleScript/PowerShell syntax is shown as it is and runs nothing (bmad-loop's rule,
// `gates.py:104-130`). A notifier that is missing or fails returns { ok: false, why }; nothing here
// throws, and nothing here may stop a run.
//
// macOS runs live in the MVP; the Linux (`notify-send`) and Windows-through-WSL (`powershell.exe`)
// branches are built and their argv tested on any system, and run live in post-MVP 0b (PM-40).

export const TITLE_VAR = 'MIRAI_NOTIFY_TITLE';
export const BODY_VAR = 'MIRAI_NOTIFY_BODY';

// The fixed AppleScript: it reads both texts from the environment.
export const OSASCRIPT = `display notification (system attribute "${BODY_VAR}") with title (system attribute "${TITLE_VAR}")`;

// PowerShell's own registered AppUserModelID: a toast under an unregistered id is dropped silently.
export const POWERSHELL_APP_ID = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';

// The fixed WinRT toast script: both texts from $env:, set as XML text nodes (never parsed as XML).
export const POWERSHELL_SCRIPT = [
  '$ErrorActionPreference = "Stop"',
  '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
  '$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)',
  '$t = $xml.GetElementsByTagName("text")',
  `$t.Item(0).AppendChild($xml.CreateTextNode($env:${TITLE_VAR})) | Out-Null`,
  `$t.Item(1).AppendChild($xml.CreateTextNode($env:${BODY_VAR})) | Out-Null`,
  '$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)',
  `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("${POWERSHELL_APP_ID}").Show($toast)`,
].join('; ');

// Without terminal-notifier a click does nothing, so the body names the command (56 clash C1).
export const OPEN_HINT = 'mirai report --open';

const LIMIT = 400;
const oneLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, LIMIT);

// A program on PATH, or null.
export function whichOnPath(name, env = process.env) {
  for (const dir of String(env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, name);
    try {
      accessSync(p, constants.X_OK);
      return p;
    } catch {
      // not here
    }
  }
  return null;
}

// WSL: Linux whose kernel says Microsoft.
export function isWsl(env = process.env, readText = (p) => readFileSync(p, 'utf8')) {
  if (env.WSL_DISTRO_NAME) return true;
  try {
    return /microsoft/i.test(readText('/proc/version'));
  } catch {
    return false;
  }
}

// A file:// link only (56's report page); anything else is dropped.
const fileLink = (open) => (typeof open === 'string' && /^file:\/\/\/[^\s\u0000-\u001f]{1,1000}$/.test(open) ? open : null);

// The command for this system, as { cmd, args, env } (env: only the variables to add), or
// { none: why }. `which(name)` → a path or null; `wsl` → whether Linux is WSL.
export function notifyCommand({ title, body, open = null }, { platform = process.platform, which = (n) => whichOnPath(n), wsl = false } = {}) {
  const t = oneLine(title) || 'MIRAI';
  let b = oneLine(body);
  const link = fileLink(open);
  if (platform === 'darwin') {
    const tn = which('terminal-notifier');
    if (tn) return { cmd: tn, args: ['-title', t, '-message', b || ' ', ...(link ? ['-open', link] : [])], env: {} };
    if (link) b = `${b}${b ? ' ' : ''}(${OPEN_HINT})`;
    return { cmd: 'osascript', args: ['-e', OSASCRIPT], env: { [TITLE_VAR]: t, [BODY_VAR]: b } };
  }
  if (link) b = `${b}${b ? ' ' : ''}(${OPEN_HINT})`;
  if (platform === 'linux' && wsl) {
    return { cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_SCRIPT], env: { [TITLE_VAR]: t, [BODY_VAR]: b, WSLENV: `${TITLE_VAR}/u:${BODY_VAR}/u` } };
  }
  if (platform === 'linux') return { cmd: 'notify-send', args: ['--', t, b], env: {} };
  return { none: `no desktop notifier for ${platform}` };
}

// Shows one notification. `spawn(cmd, args, { env, timeout })` → { status, error, stderr } as
// spawnSync gives. Never throws; returns { ok, why }.
export function notify({ title, body, open = null }, { platform = process.platform, env = process.env, which = (n) => whichOnPath(n, env), wsl = null, spawn = spawnSync } = {}) {
  try {
    const c = notifyCommand({ title, body, open }, { platform, which, wsl: wsl ?? (platform === 'linux' && isWsl(env)) });
    if (c.none) return { ok: false, why: c.none };
    const r = spawn(c.cmd, c.args, { env: { ...env, ...c.env }, timeout: 10_000, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
    if (r?.error) return { ok: false, why: r.error.code === 'ENOENT' ? `${c.cmd} isn't installed` : `${c.cmd}: ${oneLine(r.error.message).slice(0, 150)}` };
    if (r?.status !== 0) return { ok: false, why: `${c.cmd} exited ${r?.status ?? 'by a signal'}${r?.stderr ? `: ${oneLine(r.stderr).slice(0, 120)}` : ''}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, why: oneLine(err?.message ?? err).slice(0, 180) || 'the notifier failed' };
  }
}

// The phone push (55-23): one plain-text POST of the line, nothing else (no headers carrying data,
// no attachments), 10 s at most. `request` is node:https's, replaceable in tests. Never rejects.
export const PHONE_TIMEOUT_MS = 10_000;
export function pushPhone(url, line, { request = httpsRequest, timeoutMs = PHONE_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const end = (r) => {
      if (!done) {
        done = true;
        resolve(r);
      }
    };
    try {
      if (typeof url !== 'string' || !url.startsWith('https://')) return end({ ok: false, why: 'the phone channel takes an https link only' });
      const body = Buffer.from(oneLine(line), 'utf8');
      const req = request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': body.length }, timeout: timeoutMs }, (res) => {
        res.resume();
        res.on('end', () => end(res.statusCode >= 200 && res.statusCode < 300 ? { ok: true } : { ok: false, why: `the push service answered ${res.statusCode}` }));
        res.on('error', () => end({ ok: false, why: 'the push service\'s answer broke off' }));
      });
      req.on('timeout', () => {
        req.destroy();
        end({ ok: false, why: `no answer from the push service in ${Math.round(timeoutMs / 1000)} s` });
      });
      req.on('error', (err) => end({ ok: false, why: `the push failed: ${err?.code ?? 'network error'}` }));
      req.end(body);
    } catch (err) {
      end({ ok: false, why: `the push failed: ${err?.code ?? 'error'}` });
    }
  });
}

// macOS without terminal-notifier: a click on the notification opens nothing (doctor and
// `mirai notify test` name it as optional; MIRAI never installs it).
export function clickOpensNothing(env = process.env, { platform = process.platform, which = (n) => whichOnPath(n, env) } = {}) {
  return platform === 'darwin' && !which('terminal-notifier');
}
