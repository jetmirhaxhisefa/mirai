import { itemLine, nextLine, restLines, sections, teamLines } from './common.js';

// Unit 56 (56-6, 56-28, 56-30): the report's page. One static HTML file: inline CSS, no JavaScript,
// no external resource, a Content-Security-Policy of `default-src 'none'; style-src 'unsafe-inline'`
// and no referrer. Every value goes through one escaper. Links: an MR and its diff (https, already
// checked against the origin's host in the model), a waiting plan (file://). Nothing else is a link.
// Pure: the model in, the page out.

export const CSP = "default-src 'none'; style-src 'unsafe-inline'";

export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"'`]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c]);

// A link only when it is one of the model's own: https for an MR or diff, file:// for a plan.
const safeHref = (url, kind) => {
  const s = String(url ?? '');
  if (kind === 'plan') return /^file:\/\/\/[^\s"'<>`]+$/.test(s) ? s : null;
  return /^https:\/\/[^\s"'<>`\\]{1,500}$/.test(s) ? s : null;
};
const a = (url, kind, text) => {
  const href = safeHref(url, kind);
  return href ? `<a href="${escapeHtml(href)}" rel="noreferrer">${escapeHtml(text)}</a>` : escapeHtml(text);
};

const CSS = `body{font:15px/1.45 -apple-system,system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1d1d1f;background:#fff}
h1{font-size:1.2rem;margin:0 0 .25rem}header p{margin:.1rem 0}h2{font-size:1.05rem;margin:1.6rem 0 .4rem;border-bottom:1px solid #ddd}
ul{list-style:none;padding:0;margin:0}li{margin:.45rem 0}code{font:13px ui-monospace,Menlo,monospace;background:#f2f2f2;padding:.05rem .3rem;border-radius:3px}
.d{display:block;margin-left:1.2rem;color:#555}.next{margin-top:1.6rem;font-weight:600}
@media (prefers-color-scheme:dark){body{color:#eee;background:#1c1c1e}code{background:#333}.d{color:#aaa}h2{border-color:#444}a{color:#6cb4ff}}`;

export function renderHtml(model) {
  const out = [];
  out.push('<!DOCTYPE html>', '<html lang="en">', '<head>', '<meta charset="utf-8">', `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(CSP)}">`, '<meta name="referrer" content="no-referrer">', '<meta name="viewport" content="width=device-width, initial-scale=1">', `<title>MIRAI report ${escapeHtml(model.run.id)}</title>`, `<style>${CSS}</style>`, '</head>', '<body>');
  out.push('<header>', `<h1>MIRAI: the run's report</h1>`);
  for (const l of model.header.lines) out.push(`<p class="h">${escapeHtml(l)}</p>`);
  if (model.partial) out.push('<p class="h">the run is still going: this is the report so far</p>');
  out.push('</header>');
  for (const s of sections(model)) {
    out.push(`<section id="${s.id}">`, `<h2>${escapeHtml(s.title)}</h2>`, '<ul>');
    for (const item of s.items) {
      const d = [];
      if (item.mr_shown) d.push(`<span class="d">${a(item.links?.mr, 'mr', item.mr_shown)}${item.links?.diff ? ` (${a(item.links.diff, 'mr', 'diff')})` : ''}</span>`);
      if (item.links?.plan) d.push(`<span class="d">${a(item.links.plan, 'plan', 'the plan')}</span>`);
      if (item.command) d.push(`<span class="d"><code>${escapeHtml(item.command)}</code></span>`);
      out.push(`<li data-id="${escapeHtml(item.id)}"><span class="w">${escapeHtml(itemLine(item))}</span>${d.join('')}</li>`);
    }
    if (s.id === 'rest') for (const l of restLines(model)) out.push(`<li class="f">${escapeHtml(l)}</li>`);
    if (!s.items.length && s.id !== 'rest') out.push(`<li class="f">${s.id === 'needs-you' ? 'nothing' : 'nothing ready to merge'}</li>`);
    out.push('</ul>', '</section>');
  }
  const team = teamLines(model);
  if (team.length) out.push('<section id="team">', '<h2>Team</h2>', '<ul>', ...team.map((l) => `<li class="f">${escapeHtml(l.trim())}</li>`), '</ul>', '</section>');
  out.push(`<p class="next">${escapeHtml(nextLine(model))}</p>`, `<p class="d">as of ${escapeHtml(model.as_of)}; run <code>mirai report</code> for the text, <code>mirai report --open</code> to rebuild this page</p>`, '</body>', '</html>');
  return `${out.join('\n')}\n`;
}
