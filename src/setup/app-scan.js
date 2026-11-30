import { posix } from 'node:path';

import { repoReader } from '../lint/repo.js';
import { ROLES } from '../lint/context.js';

// The feature map's script (unit 49, Decision 2 "C"): what the code says, with no model. It lists
// - the routes: the backend's own list (for Laravel, routes/*.php read statically here; the
//   framework's `php artisan route:list --json`, run in its container by `mirai setup verify-app`,
//   is folded in with `artisanRoutes`), and the frontend router files (react-router, vue-router,
//   Angular, and the file-based routers of Next.js and SvelteKit);
// - the handles: every data-testid and ARIA role in the code, as the feature map writes them
//   (data-testid="task-<id>", list "Tasks", button "Log in", label "Email").
// A route is { route, kind: 'web' | 'api' | 'frontend', file }. Screens are the web and frontend
// routes a person opens; API routes are listed for the agent, never asked of the map.
// Everything read is data: nothing here runs the project's code.

const ROUTE_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte|php)$/i;
const ROUTER_WORDS = /react-router|vue-router|@angular\/router|createBrowserRouter|createRouter|<Routes\b|RouterModule/;
// Backend routes that are the framework's own, never a screen or something a test opens.
const FRAMEWORK_ROUTES = /^\/(?:sanctum\/|_ignition\/|_debugbar\/|telescope|horizon|livewire\/|storage\/|up$)/;

// A route as the map writes it: a leading /, no trailing /, parameters as :name.
export function normalRoute(text) {
  let r = String(text ?? '').trim();
  if (!r || /^https?:/i.test(r) || r.includes('*') && r !== '*') return null;
  if (r === '*' || r === '**') return null;
  r = r.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\??\}/g, ':$1').replace(/\[\.{3}([A-Za-z_][A-Za-z0-9_]*)\]/g, ':$1').replace(/\[([A-Za-z_][A-Za-z0-9_]*)\]/g, ':$1');
  if (!r.startsWith('/')) r = `/${r}`;
  r = r.replace(/\/{2,}/g, '/');
  if (r.length > 1) r = r.replace(/\/+$/, '');
  return /^\/[A-Za-z0-9_.:~@/-]*$/.test(r) ? r : null;
}

// Laravel's route files (routes/web.php, routes/api.php), read statically: Route::get/view/match/any
// and the prefixes of the groups around them. api.php's routes are under /api (Laravel's default).
export function laravelRoutes(text, file) {
  const kind = /(?:^|\/)routes\/api\.php$/.test(file) ? 'api' : 'web';
  const base = kind === 'api' ? '/api' : '';
  const out = [];
  // The prefixes open at each point: Route::prefix('x')->…->group(function () { … }).
  const stack = [];
  let depth = 0;
  const tokens = text.split(/(\{|\})/);
  let pendingPrefix = null;
  for (const t of tokens) {
    if (t === '{') {
      depth += 1;
      if (pendingPrefix !== null) {
        stack.push({ depth, prefix: pendingPrefix });
        pendingPrefix = null;
      }
      continue;
    }
    if (t === '}') {
      if (stack.length && stack.at(-1).depth === depth) stack.pop();
      depth -= 1;
      continue;
    }
    const prefix = () => stack.map((s) => s.prefix).join('');
    for (const m of t.matchAll(/Route::(get|view|any|match|redirect|permanentRedirect|post|put|patch|delete)\s*\(\s*(?:\[[^\]]*\]\s*,\s*)?['"]([^'"]*)['"]/g)) {
      const method = m[1];
      const route = normalRoute(`${base}/${prefix()}/${m[2]}`);
      if (route && !FRAMEWORK_ROUTES.test(route)) out.push({ route, kind: ['get', 'view', 'any', 'match', 'redirect', 'permanentRedirect'].includes(method) ? kind : 'api', file });
    }
    const p = [...t.matchAll(/(?:Route::|->)prefix\(\s*['"]([^'"]*)['"]\s*\)[^;{]*->group\s*\(\s*(?:static\s+)?function\s*\([^)]*\)\s*(?:use\s*\([^)]*\)\s*)?$/g)].at(-1);
    if (p) pendingPrefix = `/${p[1]}`;
    else if (/->group\s*\(\s*(?:static\s+)?function\s*\([^)]*\)\s*(?:use\s*\([^)]*\)\s*)?$/.test(t)) pendingPrefix = '';
  }
  return out;
}

// `php artisan route:list --json`'s answer (an array of { method, uri, middleware }), as routes.
export function artisanRoutes(json, file = 'php artisan route:list --json') {
  let list;
  try {
    list = typeof json === 'string' ? JSON.parse(json) : json;
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const r of list) {
    if (!r || typeof r.uri !== 'string') continue;
    const route = normalRoute(r.uri);
    if (!route || FRAMEWORK_ROUTES.test(route)) continue;
    const methods = String(r.method ?? '').split('|');
    const middleware = Array.isArray(r.middleware) ? r.middleware.map(String) : [];
    const api = route === '/api' || route.startsWith('/api/') || middleware.includes('api') || !methods.includes('GET');
    out.push({ route, kind: api ? 'api' : 'web', file });
  }
  return out;
}

// The frontend's router files: paths a router names (path="…", path: '…') in a file that uses a
// router, and the file-based routers' pages.
export function frontendRoutes(files) {
  const out = [];
  for (const f of files) {
    // Next.js pages/ and app/, SvelteKit routes/.
    const page = /(?:^|\/)pages\/(.+)\.(?:[jt]sx?)$/.exec(f.path);
    if (page && !/(?:^|\/)(?:_app|_document|_error|404|500)$/.test(page[1]) && !page[1].startsWith('api/')) {
      const r = normalRoute(page[1].replace(/(?:^|\/)index$/, ''));
      if (r) out.push({ route: r, kind: 'frontend', file: f.path });
      continue;
    }
    const app = /(?:^|\/)app\/(?:(.+)\/)?page\.(?:[jt]sx?|mdx)$/.exec(f.path);
    if (app) {
      const r = normalRoute((app[1] ?? '').split('/').filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith('@')).join('/'));
      if (r) out.push({ route: r, kind: 'frontend', file: f.path });
      continue;
    }
    const kit = /(?:^|\/)src\/routes\/(?:(.+)\/)?\+page\.svelte$/.exec(f.path);
    if (kit) {
      const r = normalRoute((kit[1] ?? '').split('/').filter((s) => !/^\(.*\)$/.test(s)).join('/'));
      if (r) out.push({ route: r, kind: 'frontend', file: f.path });
      continue;
    }
    if (!/\.(?:[cm]?[jt]sx?|vue|svelte)$/i.test(f.path) || !ROUTER_WORDS.test(f.text)) continue;
    for (const m of f.text.matchAll(/\bpath\s*(?:=|:)\s*\{?\s*(['"`])([^'"`$]*)\1/g)) {
      const r = normalRoute(m[2] === '' ? '/' : m[2]);
      if (r) out.push({ route: r, kind: 'frontend', file: f.path });
    }
  }
  return out;
}

// The element names that give a role without one written (HTML's implicit roles, the common ones).
const IMPLICIT = Object.freeze({
  button: 'button', a: 'link', form: 'form', ul: 'list', ol: 'list', li: 'listitem', nav: 'navigation', main: 'main', header: 'banner', footer: 'contentinfo',
  h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading', table: 'table', dialog: 'dialog', select: 'combobox', textarea: 'textbox', img: 'img', section: 'region', aside: 'complementary', article: 'article',
});
const INPUT_ROLES = Object.freeze({ checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', search: 'searchbox', range: 'slider', number: 'spinbutton', text: 'textbox', email: 'textbox', password: 'textbox', tel: 'textbox', url: 'textbox' });

// A JSX or template value: "x", 'x', {'x'}, {`task-${t.id}`} → the text with each ${…} as <name>.
function attrValue(raw) {
  const v = raw.trim().replace(/^\{\s*|\s*\}$/g, '');
  const q = /^(['"`])([\s\S]*)\1$/.exec(v);
  if (!q) return null;
  return q[2].replace(/\$\{\s*([^}]*)\}/g, (_, e) => `<${String(e).split(/[.\s()[\]]/).filter(Boolean).at(-1) ?? 'value'}>`).replace(/\s+/g, ' ').trim();
}
const ATTR = (name) => new RegExp(`\\b${name}\\s*=\\s*(\\{\\s*[\`'"][^\`'"]*[\`'"]\\s*\\}|"[^"]*"|'[^']*')`, 'g');

// The handles in one file's text: [{ handle, file }], in the map's form.
export function handlesIn(text, file) {
  const out = [];
  const add = (handle) => {
    if (!/""$/.test(handle)) out.push({ handle, file });
  };
  for (const m of text.matchAll(ATTR('data-testid'))) {
    const v = attrValue(m[1]);
    if (v) add(`data-testid="${v}"`);
  }
  // Each element's opening tag: its role (written, or implied) and its accessible name.
  for (const m of text.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)((?:\s+(?:=>|[^<>])*?)?)\s*(\/?)>/g)) {
    const tag = m[1].toLowerCase();
    const attrs = m[2] ?? '';
    const written = /\brole\s*=\s*["']([a-z]+)["']/.exec(attrs)?.[1];
    const type = /\btype\s*=\s*["']([a-z]+)["']/.exec(attrs)?.[1];
    const role = written ?? (tag === 'input' ? INPUT_ROLES[type ?? 'text'] : IMPLICIT[tag]);
    const labelRaw = [...attrs.matchAll(ATTR('aria-label'))][0]?.[1];
    let name = labelRaw ? attrValue(labelRaw) : null;
    // A button's, link's or heading's text, when it's plain (up to the next tag).
    if (!name && role && ['button', 'link', 'heading', 'tab', 'menuitem', 'option'].includes(role) && !m[3]) {
      const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 200);
      const t = /^([^<>{}]*(?:\{[^{}<>]*\}[^<>{}]*)*)</.exec(rest)?.[1];
      if (t && t.trim()) name = t.replace(/\{\s*([^}]*)\}/g, (_, e) => `<${String(e).split(/[.\s()[\]]/).filter(Boolean).at(-1) ?? 'value'}>`).replace(/\s+/g, ' ').trim();
    }
    if (role && ROLES.has(role)) {
      if (name) add(`${role} "${name}"`);
    }
    if (name && labelRaw && tag === 'input' && role === 'textbox') add(`label "${name}"`);
  }
  // <label …>Text</label>: a labelled field.
  for (const m of text.matchAll(/<label\b[^>]*>\s*([^<>{}]+?)\s*(?:<|\{)/g)) add(`label "${m[1].replace(/\s+/g, ' ').trim()}"`);
  return out;
}

const uniq = (list, key) => {
  const seen = new Set();
  return list.filter((x) => {
    const k = key(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

// The whole scan of a repo: { routes, screens, handles, laravel: [roots], frontend: [roots] }.
// `reader`: src/lint/repo.js's repoReader (tests pass their own); `artisan`: routes from
// `php artisan route:list --json`, folded in (they replace the static read of that backend).
export function scanApp({ root = null, reader = null, artisan = null } = {}) {
  const r = reader ?? repoReader(root);
  const files = r.sources(['.']).filter((f) => ROUTE_FILE.test(f.path) || /\.(?:html?|twig|blade\.php)$/i.test(f.path));
  const laravel = [...new Set(files.filter((f) => /(?:^|\/)routes\/(?:web|api)\.php$/.test(f.path)).map((f) => posix.dirname(posix.dirname(f.path))))].sort();
  let backend = [];
  if (artisan) backend = artisan;
  else for (const f of files.filter((x) => /(?:^|\/)routes\/(?:web|api)\.php$/.test(x.path))) backend.push(...laravelRoutes(f.text, f.path));
  const front = frontendRoutes(files);
  const routes = uniq([...backend, ...front], (x) => `${x.kind} ${x.route}`).sort((a, b) => (a.route < b.route ? -1 : a.route > b.route ? 1 : a.kind < b.kind ? -1 : 1));
  const screens = [...new Set(routes.filter((x) => x.kind !== 'api').map((x) => x.route))].sort();
  const handles = uniq(files.filter((f) => !/\.php$/.test(f.path) || /\.blade\.php$/.test(f.path)).flatMap((f) => handlesIn(f.text, f.path)), (x) => x.handle).sort((a, b) => (a.handle < b.handle ? -1 : 1));
  // The folders that hold the screens' code: where the handles are.
  const code = [...new Set(handles.map((h) => topCode(h.file)))].filter(Boolean).sort();
  return { routes, screens, handles, code, laravel, frontend: [...new Set(front.map((x) => topCode(x.file)))].sort() };
}

// The folder a source file's screen code is under: up to and including src/ (or the file's folder).
function topCode(path) {
  const parts = path.split('/');
  const i = parts.indexOf('src');
  if (i >= 0) return parts.slice(0, i + 1).join('/');
  const j = parts.findIndex((p) => ['resources', 'app', 'pages', 'components', 'views', 'templates'].includes(p));
  if (j >= 0) return parts.slice(0, j + 1).join('/');
  return parts.length > 1 ? parts.slice(0, -1).join('/') : '.';
}
