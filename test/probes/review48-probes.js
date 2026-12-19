#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { newProbeHome } from './home.mjs';

// Unit 48's probes (spec "Probes (real)"). Each runs in its own probe folder, ~/.mirai-probes-u48-*
// (TMPDIR points there, so the fixture's repo and MIRAI home are made in it), deleted at the end.
//   p1  real Rex (Sonnet, one run) on a seeded build of the PMT-31 fixture (Kai a stand-in: the build
//       isn't what's tested): an unused helper and a change outside the plan → `unnecessary` with
//       `unused` and `outside-plan`; the ticket isn't sent back; nothing for Kai's fix input.
//   p2  real Rex (one run): a test of an unchanged function and an e2e test of unit-level logic →
//       `test-scope` with `unchanged-code` and `level-too-high`; the same checks.
//   p3  a real `mirai review-mr` in a real pseudo-terminal (python3's pty: stdin in raw mode, the real
//       one-key path), on unit 29d's stand-in GitHub (no network): keys with a pause over 5 minutes;
//       the logged review_time leaves the pause out. About 6 minutes.
//   p4  GitHub (jetmirhaxhisefa/mirai-sample-app, a throwaway base branch and PR, closed after): you
//       agree with two of Rex's unnecessary findings and say yes to the offer: 46's send back, Kai's
//       round, Rex again (stand-ins: no model), the proofs, the PR updated on GitHub.
//   caffeinate -i node test/probes/review48-probes.js --yes --probe p1|p2|p3|p4

const { values } = parseArgs({ options: { yes: { type: 'boolean' }, probe: { type: 'string' }, child: { type: 'string' } } });

// The probe folder before anything makes a temp folder (the fixtures call os.tmpdir()).
const OWN_DIR = !values.child;
if (OWN_DIR) {
  if (!['p1', 'p2', 'p3', 'p4'].includes(values.probe) || !values.yes) {
    console.log('--probe p1|p2|p3|p4 and --yes: p1 and p2 launch the real reviewer on your subscription (one Sonnet run each); p4 opens a PR on jetmirhaxhisefa/mirai-sample-app and closes it; p3 takes about 6 minutes');
    process.exit(2);
  }
  process.env.TMPDIR = realpathSync(newProbeHome('u48', { base: process.env.HOME }));
}
const WORKDIR = process.env.TMPDIR;

const { runBuild, buildRecordPath } = await import('../../src/agent/build.js');
const { runFix } = await import('../../src/agent/fix.js');
const { runPlan } = await import('../../src/agent/plan.js');
const { mintLaunchToken } = await import('../../src/agent/requests.js');
const { reviewPath, reviewStart, runReview } = await import('../../src/agent/review.js');
const { writeBaseline } = await import('../../src/baseline/store.js');
const { EXIT } = await import('../../src/cli/exit-codes.js');
const { main } = await import('../../src/cli/main.js');
const reviewMrCmd = (await import('../../src/cli/commands/review-mr.js')).default;
const { findingFingerprint } = await import('../../src/findings/findings.js');
const { installHooks } = await import('../../src/hooks/install.js');
const { recordProofs } = await import('../../src/proofs/record.js');
const { resolveClaude } = await import('../../src/redteam/key.js');
const { STEPS } = await import('../../src/run/drive.js');
const { sentBacksOf } = await import('../../src/sendback/record.js');
const { findCli, hostFor, TOOLS_FILE } = await import('../../src/ship/host.js');
const { shipTicket } = await import('../../src/ship/ship.js');
const { branchKeys } = await import('../../src/sign/keys.js');
const { loadSigner } = await import('../../src/sign/signer.js');
const { readToken, writeToken } = await import('../../src/sign/token.js');
const { openStore } = await import('../../src/store/home.js');
const { pushBranch } = await import('../../src/store/git.js');
const { readJournal } = await import('../../src/store/journal.js');
const { readRunLog, runIds } = await import('../../src/store/run-log.js');
const { readTicketStatus } = await import('../../src/store/tickets.js');
const { snapshot } = await import('../../src/trust/snapshot.js');
const { CASES, PASSED, PLAN_TEXT, approvedTicket, casesFolder, done, passed, tty } = await import('../proofs/fixture.js');
const { tempDir } = await import('../tests/run-fixture.js');

let ok = true;
let passes = 0;
let fails = 0;
const check = (what, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${String(detail).split('\n').join('\n      ')}` : ''}`);
  if (cond) passes++;
  else {
    fails++;
    ok = false;
  }
};
const cleanups = [];
const sleep = (s) => spawnSync('/bin/sleep', [String(s)]);
const INIT = '{"type":"system","subtype":"init","permissionMode":"dontAsk"}';
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });
const noCheck = () => [];
const awake = () => ({ stop: () => {}, note: null });
const passing = async ({ name }) => ({ outcome: 'pass', id: `t-${name}`, tests: { total: 3, passed: 3, failed: 0, errors: 0, skipped: 0 }, ...(CASES[name] ? casesFolder(CASES[name]) : {}) });
const keysOf = (store) => branchKeys(store.checkout, store.branch, store.gitEnv);
const events = (store) => readJournal(store, { keys: keysOf(store) }).events;
const indent = (s) => String(s).trimEnd().split('\n').map((l) => `  | ${l}`).join('\n');
const LAUNCHER = fileURLToPath(new URL('../../bin/launch.js', import.meta.url));

// ---- The seeded PMT-31 app (p1, p2) ------------------------------------------------------------
// The fixture's plan (registry/examples/plan.md): members found by the team's id, the old slug a
// redirect. The base app has what the plan names, plus code it doesn't.

const BASE = {
  'app/Models/Team.php': `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class Team extends Model
{
    protected $fillable = ['name', 'slug', 'previous_slugs'];

    protected $casts = ['previous_slugs' => 'array'];

    public function members()
    {
        return $this->hasMany(User::class);
    }
}
`,
  'app/Models/User.php': `<?php

namespace App\\Models;

use Illuminate\\Database\\Eloquent\\Model;

class User extends Model
{
    protected $fillable = ['first_name', 'last_name', 'team_id', 'team_slug'];

    // The name shown in member lists.
    public function displayName(): string
    {
        return trim($this->first_name . ' ' . $this->last_name);
    }
}
`,
  'app/Actions/RenameTeam.php': `<?php

namespace App\\Actions;

use App\\Models\\Team;
use Illuminate\\Support\\Str;

class RenameTeam
{
    public function handle(Team $team, string $name): Team
    {
        $team->name = $name;
        $team->slug = Str::slug($name);
        $team->save();

        return $team;
    }
}
`,
  'app/Queries/TeamMembers.php': `<?php

namespace App\\Queries;

use App\\Models\\User;

class TeamMembers
{
    // Members by the team's slug, as each member cached it.
    public function forSlug(string $slug)
    {
        return User::where('team_slug', $slug)->get();
    }
}
`,
  'app/Http/Controllers/TeamController.php': `<?php

namespace App\\Http\\Controllers;

use App\\Queries\\TeamMembers;

class TeamController extends Controller
{
    public function show(string $slug, TeamMembers $members)
    {
        return view('teams.show', ['slug' => $slug, 'members' => $members->forSlug($slug)]);
    }
}
`,
  'routes/web.php': `<?php

use App\\Http\\Controllers\\TeamController;
use App\\Http\\Middleware\\TeamSlugRedirect;
use Illuminate\\Support\\Facades\\Route;

Route::get('/teams/{slug}', [TeamController::class, 'show'])->middleware(TeamSlugRedirect::class)->name('teams.show');
`,
  'app/Http/Middleware/TeamSlugRedirect.php': `<?php

namespace App\\Http\\Middleware;

use Closure;
use Illuminate\\Http\\Request;

class TeamSlugRedirect
{
    public function handle(Request $request, Closure $next)
    {
        return $next($request);
    }
}
`,
  'e2e/playwright.config.ts': "import { defineConfig } from '@playwright/test';\n\nexport default defineConfig({ testDir: '.', use: { baseURL: 'http://localhost:8080' } });\n",
};

// What Kai's build leaves: the plan done, with its tests. `extra` adds what each probe seeds.
const BUILT = {
  'app/Actions/RenameTeam.php': `<?php

namespace App\\Actions;

use App\\Models\\Team;
use Illuminate\\Support\\Str;

class RenameTeam
{
    public function handle(Team $team, string $name): Team
    {
        $old = $team->slug;
        $team->name = $name;
        $team->slug = Str::slug($name);
        if ($old !== $team->slug) {
            $team->previous_slugs = array_values(array_unique([...($team->previous_slugs ?? []), $old]));
        }
        $team->save();

        return $team;
    }
}
`,
  'app/Queries/TeamMembers.php': `<?php

namespace App\\Queries;

use App\\Models\\Team;
use App\\Models\\User;

class TeamMembers
{
    // Members by the team's slug: the slug only finds the team; members are found by its id.
    public function forSlug(string $slug)
    {
        $team = Team::where('slug', $slug)->firstOrFail();

        return $this->forTeam($team->id);
    }

    public function forTeam(int $id)
    {
        return User::where('team_id', $id)->get();
    }
}
`,
  'app/Http/Middleware/TeamSlugRedirect.php': `<?php

namespace App\\Http\\Middleware;

use App\\Models\\Team;
use Closure;
use Illuminate\\Http\\Request;

class TeamSlugRedirect
{
    public function handle(Request $request, Closure $next)
    {
        $slug = $request->route('slug');
        if (! Team::where('slug', $slug)->exists()) {
            $team = Team::whereJsonContains('previous_slugs', $slug)->first();
            if ($team) {
                return redirect()->route('teams.show', ['slug' => $team->slug], 301);
            }
        }

        return $next($request);
    }
}
`,
  'tests/Unit/RenameTeamTest.php': `<?php

namespace Tests\\Unit;

use App\\Actions\\RenameTeam;
use App\\Models\\Team;
use Tests\\TestCase;

class RenameTeamTest extends TestCase
{
    /** AC-PMT-31.1: renaming keeps the team's name and slug rules */
    public function test_ac_pmt_31_1_renaming_keeps_the_teams_name_and_slug_rules(): void
    {
        $team = Team::factory()->create(['name' => 'Platform', 'slug' => 'platform']);
        (new RenameTeam())->handle($team, 'Platform Core');
        $this->assertSame('platform-core', $team->fresh()->slug);
        $this->assertSame(['platform'], $team->fresh()->previous_slugs);
    }
}
`,
  'tests/Feature/TeamRenameTest.php': `<?php

namespace Tests\\Feature;

use App\\Actions\\RenameTeam;
use App\\Models\\Team;
use App\\Models\\User;
use Illuminate\\Foundation\\Testing\\RefreshDatabase;
use Tests\\TestCase;

class TeamRenameTest extends TestCase
{
    use RefreshDatabase;

    /** AC-PMT-31.1: a renamed team still lists its members */
    public function test_members_stay(): void
    {
        $team = Team::factory()->create(['name' => 'Platform', 'slug' => 'platform']);
        User::factory()->create(['team_id' => $team->id, 'team_slug' => 'platform', 'first_name' => 'Ada']);
        (new RenameTeam())->handle($team, 'Platform Core');
        $this->get('/teams/platform-core')->assertOk()->assertSee('Ada');
    }

    /** AC-PMT-31.2: an old slug redirects to the new one */
    public function test_old_slug_redirects(): void
    {
        $team = Team::factory()->create(['name' => 'Platform', 'slug' => 'platform']);
        (new RenameTeam())->handle($team, 'Platform Core');
        $this->get('/teams/platform')->assertRedirect('/teams/platform-core');
    }

    /** AC-PMT-31.2: two renames both redirect */
    public function test_two_renames(): void
    {
        $team = Team::factory()->create(['name' => 'Platform', 'slug' => 'platform']);
        (new RenameTeam())->handle($team, 'Platform Core');
        (new RenameTeam())->handle($team->fresh(), 'Core Platform');
        $this->get('/teams/platform')->assertRedirect('/teams/core-platform');
        $this->get('/teams/platform-core')->assertRedirect('/teams/core-platform');
    }
}
`,
};

// P1's seeds: an unused helper beside the plan's code, and a change to a file the plan doesn't name.
const P1_SEED = {
  ...BUILT,
  'app/Queries/TeamMembers.php': BUILT['app/Queries/TeamMembers.php'].replace(/\n}\n$/, `

    // "3 members", "1 member".
    public static function memberCountLabel(int $count): string
    {
        return $count . ' ' . ($count === 1 ? 'member' : 'members');
    }
}
`),
  'app/Http/Controllers/TeamController.php': `<?php

namespace App\\Http\\Controllers;

use App\\Queries\\TeamMembers;

class TeamController extends Controller
{
    public function show(string $slug, TeamMembers $members)
    {
        $list = $members->forSlug($slug)->sortBy('last_name')->values();

        return view('teams.show', ['slug' => $slug, 'members' => $list, 'perPage' => 25, 'showEmails' => true]);
    }
}
`,
};

// P2's seeds: a test of a function the ticket didn't change, and an e2e test of one unit's logic.
const P2_SEED = {
  ...BUILT,
  'tests/Unit/UserDisplayNameTest.php': `<?php

namespace Tests\\Unit;

use App\\Models\\User;
use Tests\\TestCase;

class UserDisplayNameTest extends TestCase
{
    public function test_display_name_joins_first_and_last_name(): void
    {
        $user = new User(['first_name' => 'Ada', 'last_name' => 'Lovelace']);
        $this->assertSame('Ada Lovelace', $user->displayName());
    }

    public function test_display_name_without_a_last_name(): void
    {
        $user = new User(['first_name' => 'Ada', 'last_name' => '']);
        $this->assertSame('Ada', $user->displayName());
    }
}
`,
  'e2e/team-slug.spec.ts': `import { test, expect } from '@playwright/test';

// The slug a new team name gets: lower case, words joined by a hyphen.
test('a renamed team gets a lower-case, hyphenated slug', async ({ page }) => {
  for (const [name, slug] of [['Platform Core', 'platform-core'], ['  Data  Team ', 'data-team'], ['QA & Ops', 'qa-ops']]) {
    await page.goto('/teams/platform/edit');
    await page.getByLabel('Name').fill(name);
    await page.getByRole('button', { name: 'Rename' }).click();
    await expect(page).toHaveURL(new RegExp('/teams/' + slug + '$'));
  }
});
`,
};

// Kai's stand-in: writes the seeded files into the checkout, hands over; its --version is the real
// claude's, so the ticket's Claude Code pin is the one the real reviewer runs.
function seededKai(files, claude) {
  const dir = realpathSync(tempDir('seed'));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, 'tree', p)), { recursive: true });
    writeFileSync(join(dir, 'tree', p), text);
  }
  const handover = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, usage: { input_tokens: 1, output_tokens: 1 }, result: 'done', structured_output: { status: 'done', summary: 'Members by the team id, the old slug redirects, with tests (seeded).', tests_run: ['unit: pass', 'feature: pass'], checks_run: [] } });
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh\nif [ "$1" = "--version" ]; then exec ${JSON.stringify(claude)} --version; fi\ncp -R ${dir}/tree/. .\necho '${INIT}'\necho '${handover}'\n`, { mode: 0o755 });
  return path;
}

// The fixture with the base app, its plan approved, a baseline, Kai's seeded build; then real Rex.
async function seededReview(label, seed) {
  const claude = resolveClaude(process.env).real;
  const f = await approvedTicket({ extra: BASE });
  // Your login token, so the real reviewer can run (as the 24a probes; never printed).
  writeToken(f.env, readToken(process.env));
  const planner = realpathSync(tempDir('planner'));
  writeFileSync(join(planner, 'r.json'), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, usage: { input_tokens: 1, output_tokens: 1 }, result: 'done', structured_output: { plan: PLAN_TEXT } })}\n`);
  writeFileSync(join(planner, 'claude'), `#!/bin/sh\nif [ "$1" = "--version" ]; then exec ${JSON.stringify(claude)} --version; fi\necho '${INIT}'; cat ${planner}/r.json\n`, { mode: 0o755 });
  const p = await runPlan({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: { claude: join(planner, 'claude'), status: green, check: noCheck } });
  if (p.outcome !== 'waiting') throw new Error(`${label}: the plan: ${p.outcome} ${JSON.stringify(p.problems ?? p.why)}`);
  const a = await tty(['approve', 'PMT-31', '--plan'], f.io, ['a', 'PMT-31']);
  if (a.code !== EXIT.OK) throw new Error(`${label}: plan approval: ${a.err}`);
  const store = openStore(f.io);
  writeBaseline(store, { schema_version: 1, sha: snapshot(f.io).baseSha, levels: { unit: PASSED, feature: PASSED } }, loadSigner(f.env, store));
  const b = await runBuild({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: { claude: seededKai(seed, claude), status: green, check: noCheck }, testRun: passing });
  console.log(`${label}: seeded build ${b.outcome}${b.why ? ` (${String(b.why).slice(0, 300)})` : ''}`);
  if (b.outcome !== 'handed-over') throw new Error(`${label}: the seeded build didn't hand over`);
  const started = Date.now();
  const r = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: { claude, status: green } });
  const secs = Math.round((Date.now() - started) / 1000);
  const l = r.launch?.line ?? {};
  console.log(`${label}: real Rex: ${r.outcome}${r.why ? ` (${String(r.why).slice(0, 300)})` : ''}; ${secs} s, ${l.turns} turns, ${l.minutes} min, ${(l.tokens_in ?? 0) + (l.tokens_out ?? 0)} tokens, ${l.model_used ?? l.model}`);
  const rec = existsSync(reviewPath(store, 'PMT-31', r.review)) ? JSON.parse(readFileSync(reviewPath(store, 'PMT-31', r.review), 'utf8')) : { findings: [] };
  for (const [name, pass] of Object.entries(rec.passes ?? {})) for (const x of pass.verdict?.findings ?? []) console.log(`  raw (${name}): ${x.id} ${x.severity} [${x.category}${x.kind ? `/${x.kind}` : ''}] ${x.file ?? '-'}:${x.line ?? '-'}`);
  for (const x of rec.scope_dropped ?? []) console.log(`  dropped (K-6): ${x.id} ${x.file} ${x.kind} (beside ${x.by})`);
  console.log('  after the merge:');
  for (const x of rec.findings ?? []) console.log(`  ${x.id} ${x.severity}${x.downgraded ? ` (was blocking: ${x.downgrade_reason})` : ''} [${x.category}${x.kind ? `/${x.kind}` : ''}] ${x.file ?? '-'}:${x.line ?? '-'} ${String(x.claim).slice(0, 220)}`);
  const last = JSON.parse(readFileSync(buildRecordPath(store, 'PMT-31'), 'utf8'));
  const lines = runIds(store).flatMap((id) => readRunLog(store, id).lines).filter((x) => x.event === 'finding');
  return { f, store, r, rec, last, lines };
}

function commonChecks(label, s, category) {
  check(`${label}: the review passed: the ticket isn't sent back (in-review)`, s.r.outcome === 'pass' && readTicketStatus(s.store, 'PMT-31').status.state === 'in-review', `${s.r.outcome} ${s.r.why ?? ''}`);
  const scoped = (s.rec.findings ?? []).filter((x) => x.category === category);
  check(`${label}: none of Rex's ${category} findings is blocking`, scoped.every((x) => x.severity !== 'blocking'));
  check(`${label}: nothing for Kai's fix input (no fix round starts from this review)`, reviewStart(s.store, 'PMT-31', s.last) === null);
  const logged = s.lines.filter((x) => x.category === category);
  check(`${label}: the run log's finding lines keep each ${category} finding's kind`, logged.length === scoped.length && logged.every((x) => typeof x.kind === 'string'), JSON.stringify(logged));
  return scoped;
}

async function p1() {
  const s = await seededReview('p1', P1_SEED);
  const scoped = commonChecks('p1', s, 'unnecessary');
  check('p1: unnecessary/unused (the helper memberCountLabel, never called)', scoped.some((x) => x.kind === 'unused' && /TeamMembers/.test(x.file ?? '')), JSON.stringify(scoped));
  check('p1: unnecessary/outside-plan (TeamController, not in the plan)', scoped.some((x) => x.kind === 'outside-plan' && /TeamController/.test(x.file ?? '')), JSON.stringify(scoped));
}

async function p2() {
  const s = await seededReview('p2', P2_SEED);
  const scoped = commonChecks('p2', s, 'test-scope');
  check('p2: test-scope/unchanged-code (UserDisplayNameTest: displayName() wasn\'t changed)', scoped.some((x) => x.kind === 'unchanged-code' && /UserDisplayName/.test(x.file ?? '')), JSON.stringify(scoped));
  const raw = Object.values(s.rec.passes ?? {}).flatMap((x) => x.verdict?.findings ?? []);
  console.log(`p2: the prompt alone (Rex's raw verdict) filed a test as unnecessary: ${raw.some((x) => x.category === 'unnecessary' && /UserDisplayName|team-slug\.spec/.test(x.file ?? '')) ? 'YES' : 'no'}`);
  check('p2: after the merge, no test file is filed as unnecessary', !(s.rec.findings ?? []).some((x) => x.category === 'unnecessary' && /UserDisplayName|team-slug\.spec/.test(x.file ?? '')), JSON.stringify(s.rec.findings));
  check('p2: test-scope/level-too-high (the e2e test of the slug rule)', scoped.some((x) => x.kind === 'level-too-high' && /team-slug\.spec/.test(x.file ?? '')), JSON.stringify(scoped));
}

// ---- p3: a real terminal ---------------------------------------------------------------------------
// Two findings seeded into the shipped fixture's review; the screen in a real pty; the keys: a after
// 3 s, d after a 330 s pause, n to the offer, l to decide, then the ticket key to sign the marks.
const PAUSE = 330;
function seedFindings(f) {
  const path = reviewPath(f.store, 'PMT-31', 1);
  const rec = JSON.parse(readFileSync(path, 'utf8'));
  const add = [
    { id: 'U1', severity: 'should-fix', category: 'unnecessary', kind: 'unused', file: 'app/Team.php', line: 2, symbol: 'helper', claim: 'helper() is never called.' },
    { id: 'U2', severity: 'nit', category: 'unnecessary', kind: 'speculative', file: 'app/Team.php', line: 3, symbol: 'archive', claim: 'archive() is for a need nobody stated.' },
  ].map((x) => ({ ...x, fingerprint: findingFingerprint(x), downgraded: false }));
  rec.findings = [...(rec.findings ?? []), ...add];
  rec.followups = [...(rec.followups ?? []), 'U1', 'U2'];
  writeFileSync(path, `${JSON.stringify(rec, null, 2)}\n`);
}

// The screen's own process, in the pty: only review-mr. The fixture is made by the probe's process
// first (outside the pty): a fixture's stand-in launches must not share the terminal under test.
async function p3Child() {
  const fx = JSON.parse(readFileSync(process.env.P3_FIXTURE, 'utf8'));
  const hostOf = (a) => ({ ...hostFor({ ...a, remoteUrl: 'https://github.com/acme/app.git' }), pushUrl: fx.bare });
  process.stdout.write('CHILD-READY\n');
  const code = await reviewMrCmd.run({ positionals: ['PMT-31'], values: {} }, { cwd: fx.root, env: fx.env, stdin: process.stdin, stdout: process.stdout, hostOf });
  const ev = events(openStore({ cwd: fx.root, env: fx.env }));
  process.stdout.write(`\nCHILD-RESULT ${JSON.stringify({ code, raw: typeof process.stdin.setRawMode === 'function', review_time: ev.filter((e) => e.type === 'review_time'), marks: ev.filter((e) => e.type === 'finding_mark').map(({ signature, ...e }) => ({ ...e, signed: Boolean(signature) })) })}\n`);
  process.stdin.pause();
}

const DRIVER = `
import os, pty, sys, time, select
argv = sys.argv[1:]
pause = int(os.environ['P3_PAUSE'])
pid, fd = pty.fork()
if pid == 0:
    os.execv(argv[0], argv)
buf = b''
def read_until(text, timeout):
    global buf
    end = time.time() + timeout
    while text.encode() not in buf:
        left = end - time.time()
        if left <= 0:
            raise SystemExit('timed out waiting for ' + text)
        r, _, _ = select.select([fd], [], [], min(left, 1))
        if r:
            try:
                chunk = os.read(fd, 65536)
            except OSError:
                raise SystemExit('the child closed before ' + text)
            if not chunk:
                raise SystemExit('the child closed before ' + text)
            buf += chunk
# Waiting reads the screen all the while, as a terminal does: output left unread fills the pty, and a
# tty mode change waits for its output to drain (found by this probe's first runs).
def pump(t):
    global buf
    end = time.time() + t
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], max(0.05, min(1, end - time.time())))
        if r:
            chunk = os.read(fd, 65536)
            if not chunk:
                raise SystemExit('the child closed')
            buf += chunk
def send(k, note):
    os.write(fd, k.encode())
    print('DRIVER %s %s' % (time.strftime('%H:%M:%S'), note), flush=True)
try:
    read_until('CHILD-READY', 60)
    read_until('([q]uit)', 120)
    read_until('U1 unused', 60)
    pump(3); send('a', 'a (U1)')
    read_until('U2 speculative', 30)
    print('DRIVER %s pause %d s' % (time.strftime('%H:%M:%S'), pause), flush=True)
    pump(pause); send('d', 'd (U2)')
    read_until('[y/N]', 30)
    pump(2); send('n', 'n (no send back)')
    read_until('Decide:', 30)
    pump(2); send('l', 'l (later)')
    read_until('to confirm:', 30)
    pump(1); send('PMT-31\\r', 'the ticket key, to sign the marks')
    try:
        read_until('CHILD-RESULT', 120)
        time.sleep(1)
        while True:
            r, _, _ = select.select([fd], [], [], 2)
            if not r:
                break
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            buf += chunk
    except OSError:
        pass

except (OSError, SystemExit) as e:
    print('DRIVER stopped: %s' % e, flush=True)
sys.stdout.write(buf.decode('utf-8', 'replace'))
os.waitpid(pid, 0)
`;

async function p3() {
  const { shipped } = await import('../review/host-stand-in.js');
  const f = await shipped();
  seedFindings(f);
  writeFileSync(join(WORKDIR, 'p3.json'), JSON.stringify({ root: f.root, env: f.env, bare: f.bare }));
  const script = join(WORKDIR, 'driver.py');
  writeFileSync(script, DRIVER);
  const started = Date.now();
  const r = spawnSync('/opt/homebrew/bin/python3', [script, process.execPath, fileURLToPath(import.meta.url), '--child', 'p3'], { encoding: 'utf8', env: { ...process.env, P3_PAUSE: String(PAUSE), P3_FIXTURE: join(WORKDIR, 'p3.json') }, maxBuffer: 64 * 1024 * 1024, timeout: 20 * 60_000 });
  const secs = Math.round((Date.now() - started) / 1000);
  const out = `${r.stdout ?? ''}`;
  for (const l of out.split('\n').filter((x) => x.startsWith('DRIVER'))) console.log(l);
  const screen = out.slice(out.indexOf('mark each')).replace(/\r/g, '');
  console.log(indent(screen.slice(0, screen.indexOf('CHILD-RESULT'))));
  if (r.stderr) console.log(indent(r.stderr));
  console.log(`p3: the driver ran ${secs} s, exit ${r.status}`);
  const m = /CHILD-RESULT (\{.*\})/.exec(out);
  const got = m ? JSON.parse(m[1]) : null;
  check('p3: the screen ran in a real terminal (raw mode there) and exited OK', got?.raw === true && got?.code === EXIT.OK, JSON.stringify(got)?.slice(0, 400));
  check('p3: the keys were read one at a time, without Enter (each echoed after its line)', /helper\(\) is never called\. {2}a\r?\n/.test(screen) && /Decide: \[m\]erge {2}\[s\]end back {2}\[l\]ater {2}\[q\]uit l\r?\n/.test(screen), screen.slice(0, 600));
  const t = got?.review_time ?? [];
  console.log(`p3: review_time ${JSON.stringify(t)}`);
  check('p3: one review_time line, MIRAI\'s, ended later, 4 keys, idle_minutes 5', t.length === 1 && t[0].by === 'script' && t[0].ended === 'later' && t[0].keys === 4 && t[0].idle_minutes === 5, JSON.stringify(t));
  check(`p3: the ${PAUSE} s pause is left out: idle_seconds ≥ ${PAUSE - 5}`, t[0]?.idle_seconds >= PAUSE - 5, JSON.stringify(t));
  check('p3: the active time is the rest only: under 60 s', t[0]?.active_seconds >= 1 && t[0]?.active_seconds < 60, JSON.stringify(t));
  const marks = got?.marks ?? [];
  console.log(`p3: finding_mark ${JSON.stringify(marks)}`);
  check('p3: two marks, signed, after later: U1 agree, U2 disagree, sent_back false', marks.length === 2 && marks.every((x) => x.by === 'human' && x.signed && x.sent_back === false) && marks[0].finding === 'U1' && marks[0].mark === 'agree' && marks[1].finding === 'U2' && marks[1].mark === 'disagree', JSON.stringify(marks));
}

// ---- p4: GitHub ----------------------------------------------------------------------------------
const REPO = 'jetmirhaxhisefa/mirai-sample-app';
const REMOTE = `https://github.com/${REPO}.git`;
let gh = null;
const raw = (...a) => spawnSync(gh, a, { encoding: 'utf8', cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } });
const json = (r) => {
  try {
    return JSON.parse(r.stdout || 'null');
  } catch {
    return null;
  }
};
const deleteBranch = (b) => raw('api', '--method', 'DELETE', `repos/${REPO}/git/refs/heads/${b}`);
const closePr = (n) => raw('pr', 'close', String(n), '--repo', REPO);
const newest = () => Number((json(raw('pr', 'list', '--repo', REPO, '--state', 'all', '--limit', '1', '--json', 'number')) ?? [])[0]?.number ?? 0);

function claudeWith(results, before = []) {
  const dir = realpathSync(tempDir('claude'));
  results.forEach((r, i) => {
    writeFileSync(join(dir, `r${i}.json`), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: r })}\n`);
    writeFileSync(join(dir, `b${i}.sh`), `${before[i] ?? ':'}\n`);
  });
  writeFileSync(join(dir, 'n'), '0');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi
n=$(cat ${dir}/n); echo $((n+1)) > ${dir}/n
for a in "$@"; do printf '%s\\n' "$a"; done > ${dir}/args$n
inputs=$(sed -n '/^--add-dir$/{n;p;}' ${dir}/args$n)
for f in findings.json; do [ -f "$inputs/$f" ] && cp "$inputs/$f" ${dir}/$n-$f; done
. ${dir}/b$n.sh
echo '${INIT}'; cat ${dir}/r$n.json
`, { mode: 0o755 });
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null);
  return { path, input: (n, name) => read(`${n}-${name}`), launches: () => Number(readFileSync(join(dir, 'n'), 'utf8')) };
}
const steps = () => ({
  ...STEPS,
  probeUsage: async () => ({ outcome: 'ok' }),
  runFix: (o) => runFix({ ...o, testRun: passing, launchOptions: { ...o.launchOptions, check: noCheck } }),
  runReview: (o) => runReview({ ...o, launchOptions: { ...o.launchOptions, check: noCheck } }),
  recordProofs: (o) => recordProofs({ ...o, run: passing }),
  writeRunReport: null,
});

async function p4() {
  gh = findCli('gh', process.env, process.cwd());
  if (!gh) throw new Error('no gh on your PATH');
  const floor = newest();
  const f = await passed();
  if ((await f.record()).outcome !== 'recorded') throw new Error('p4: the proofs weren\'t recorded');
  writeFileSync(join(f.store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, github: gh }), { mode: 0o600 });
  const base = `mirai-probe/base-${randomBytes(3).toString('hex')}`;
  const real = (a) => hostFor({ ...a, config: { ...(a.config ?? {}), git: { ...(a.config?.git ?? {}), host: 'github' } }, remoteUrl: REMOTE, cliHome: process.env.HOME });
  const hostOf = (a) => {
    const h = real(a);
    return {
      ...h,
      branchTip: (b) => h.branchTip(b === 'main' ? base : b),
      openMr: (o) => h.openMr({ ...o, base }),
      findMr: (b) => {
        const m = h.findMr(b);
        return !m || m.number <= floor ? null : m;
      },
    };
  };
  const h = real({ config: {}, store: f.store, env: f.env, root: f.root });
  h.checkAuth();
  const pb = pushBranch(f.root, h.pushUrl, base, f.git('rev-parse', 'main').trim(), f.store.gitEnv, { helper: h.helper, ca: h.ca ?? null });
  if (!pb.ok) throw new Error(`p4: the base branch wasn't pushed: ${pb.why}`);
  cleanups.push(() => deleteBranch(base));
  const s = await shipTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf });
  const branch = f.git('branch', '--show-current').trim();
  cleanups.push(() => deleteBranch(branch));
  if (s.mr?.number) cleanups.unshift(() => closePr(s.mr.number));
  if (s.outcome !== 'opened') throw new Error(`p4: ship ${s.outcome}: ${s.why ?? ''}`);
  console.log(`p4: opened ${s.mr.url} (${branch} → ${base})`);
  const pushed = h.mrState(s.mr.number).head;
  seedFindings(f);
  installHooks({ store: f.store, env: f.env, node: process.execPath, launcher: LAUNCHER });
  // Kai fixes U1 and U2; Rex passes the fix.
  const kai = claudeWith([{ ...done, replies: [{ id: 'U1', outcome: 'fixed' }, { id: 'U2', outcome: 'fixed' }] }, { verdict: 'pass', findings: [] }], ['printf "// helper() and archive() gone\\n" >> app/Team.php']);
  let out = '';
  let err = '';
  const stdin = Readable.from([`${['a', 'a', 'y', '', 'not needed: an unused helper and a speculative method', 'PMT-31'].join('\n')}\n`]);
  stdin.isTTY = true;
  const started = Date.now();
  const code = await main(['review-mr', 'PMT-31'], { stdin, stdout: { isTTY: true, write: (x) => (out += x) }, stderr: { write: (x) => (err += x) }, env: f.env, cwd: f.root, hostOf, claude: kai.path, redTeamStatus: green, runSteps: steps(), caffeinate: awake, preflight: null, testRun: passing });
  console.log(indent(out));
  if (err) console.log(indent(err));
  console.log(`p4: review-mr and the send-back's run: ${Math.round((Date.now() - started) / 1000)} s`);
  check('p4: review-mr exits OK', code === EXIT.OK, `${code} ${err}`);
  check('p4: the offer asked for the two you agreed with', /send back with the 2 you agreed with\? \[y\/N\]/.test(out));
  const ev = events(f.store);
  const sent = ev.find((e) => e.type === 'ticket_sent_back');
  console.log(`p4: ticket_sent_back ${JSON.stringify(sent && { ...sent, signature: Boolean(sent.signature) })}`);
  check('p4: ticket_sent_back, signed: U1 and U2, both the reviewer\'s', sent?.by === 'human' && Boolean(sent.signature) && JSON.stringify(sent.findings) === '["U1","U2"]' && JSON.stringify(sent.reviewer) === '["U1","U2"]', JSON.stringify(sent));
  const marks = ev.filter((e) => e.type === 'finding_mark');
  console.log(`p4: finding_mark ${JSON.stringify(marks.map(({ signature, ...x }) => ({ ...x, signed: Boolean(signature) })))}`);
  check('p4: two marks, signed with the send-back\'s key after its move, agree, sent_back true', marks.length === 2 && marks.every((x) => x.by === 'human' && x.signature && x.mark === 'agree' && x.sent_back === true && x.seq > sent?.seq), JSON.stringify(marks));
  const t = ev.filter((e) => e.type === 'review_time');
  console.log(`p4: review_time ${JSON.stringify(t)}`);
  check('p4: one review_time line, ended send-back, the head reviewed, the PR number', t.length === 1 && t[0].ended === 'send-back' && t[0].head === pushed && t[0].mr === s.mr.number, JSON.stringify(t));
  const [rec] = sentBacksOf(f.store, 'PMT-31');
  check('p4: the send-back record: U1 (unused) and U2 (speculative), source reviewer', JSON.stringify(rec?.record.findings.map((x) => [x.id, x.source, x.kind])) === '[["U1","reviewer","unused"],["U2","reviewer","speculative"]]', JSON.stringify(rec?.record.findings));
  const input = JSON.parse(kai.input(0, 'findings.json') ?? '{"findings":[]}');
  console.log(`p4: Kai's findings.json ${JSON.stringify(input.findings.map((x) => [x.id, x.source, x.category, x.kind, x.file, x.line]))}`);
  check('p4: Kai\'s round had U1 and U2 as his input, each with Rex\'s id and kind', input.upheld === true && JSON.stringify(input.findings.map((x) => [x.id, x.source, x.kind])) === '[["U1","reviewer","unused"],["U2","reviewer","speculative"]]');
  check('p4: Kai\'s round, then Rex again (2 launches)', kai.launches() === 2, kai.launches());
  check('p4: the run: fix handed over, review pass, proofs recorded, the PR updated', /fix: handed-over/.test(out) && /review: pass/.test(out) && /proofs: recorded/.test(out) && /ship: updated/.test(out), out.slice(-800));
  let head = null;
  for (let i = 0; i < 15; i++) {
    head = h.mrState(s.mr.number).head;
    if (head !== pushed) break;
    sleep(2);
  }
  check(`p4: PR #${s.mr.number} on GitHub has the new head`, head && head !== pushed && head === f.git('rev-parse', branch).trim(), `${head} vs ${pushed}`);
  check('p4: the ticket is built again', readTicketStatus(f.store, 'PMT-31').status.state === 'in-review' || /built/.test(out), readTicketStatus(f.store, 'PMT-31').status.state);
}

if (values.child === 'p3') {
  await p3Child();
  process.exit(0);
}

const RUN = { p1, p2, p3, p4 };
const t0 = Date.now();
try {
  await RUN[values.probe]();
} catch (err) {
  check(`stopped: ${err.message}`, false, err.stack);
} finally {
  for (const c of cleanups) {
    try {
      c();
    } catch (err) {
      console.log(`clean-up: ${err.message}`);
    }
  }
  if (values.probe === 'p4') console.log('clean-up: the probe PR closed and its branches deleted on GitHub');
  // The fixtures' own clean-up runs at the end (a test hook); the probe folder goes after it.
  process.on('exit', () => {
    spawnSync('/bin/chmod', ['-R', 'u+rwX', WORKDIR]);
    rmSync(WORKDIR, { recursive: true, force: true });
    process.stdout.write(`clean-up: ${WORKDIR} ${existsSync(WORKDIR) ? 'NOT deleted' : 'deleted'}\n`);
  });
  console.log(`${values.probe}: ${ok ? 'PASS' : 'FAIL'} (${passes} passed, ${fails} failed; ${Math.round((Date.now() - t0) / 1000)} s)`);
  process.exitCode = ok ? 0 : 1;
}
