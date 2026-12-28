// @ts-check
/**
 * Framino 2.0 Agent 3 — Comprehensive automated test suite.
 *
 * Covers:
 *   1. Component & Skills Registry (`skills/framino-launch/registry.mjs`): semver, lookup,
 *      custom adapter extension, strict parameter validation, skill query/search/install/update/verify
 *      with SHA-256 lockfile integrity and downgrade protection.
 *   2. Production Scene Router (`skills/framino-launch/router.mjs`): deterministic shot classification,
 *      asset reuse > code motion > fail-closed generative priority, strict motion param validation,
 *      manual overrides, budget fallback, deterministic planHash, and plan-bound approval checks.
 *   3. Generation Ledger Bridge (`skills/framino-launch/ledger-bridge.mjs`): approval binding,
 *      manifest recording, dry-run preflight, provider confirmation enforcement, crash recovery
 *      (both landed-clip -> succeeded/skip and missing-clip -> timeout/new-take), vanished-clip
 *      abandonment, no double-charge, budget & limit enforcement, and no fake provider calls.
 *   4. Structured 11-Stage Agent Workflow (`skills/framino-launch/workflow.mjs`): dry-run and full
 *      local assembly in 16:9 and 9:16 with screenshot copy, Phase 2 manifest + schema validation,
 *      native film.html round-trip stability, overwrite refusal, and project status/edit detection.
 *   5. CLI (`skills/framino-launch/launch.mjs`): preserved foundation commands + all new Framino 2.0
 *      subcommands via both `main()` and subprocess execution.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  compareSemver,
  computeSkillDigest,
  createRegistryAdapter,
  installSkill,
  listComponents,
  parseSemver,
  querySkills,
  satisfiesVersion,
  searchComponents,
  searchSkills,
  updateSkill,
  validateComponentParams,
  verifyAllInstalledSkills,
  verifySkillVersion,
  readSkillLock,
} from '../../../skills/framino-launch/registry.mjs';
import { classifyShot, computePlanHash, planRoutes } from '../../../skills/framino-launch/router.mjs';
import {
  buildOpenfilmGetVideoArgs,
  confirmSpend,
  createPlanApproval,
  currentSessionId,
  executePaidShot,
  preparePaidPlan,
  recordPlanApprovalInManifest,
  recoverProject,
  verifyPlanApproval,
} from '../../../skills/framino-launch/ledger-bridge.mjs';
import {
  WORKFLOW_STAGES,
  inspectProjectStatus,
  runAgentWorkflow,
} from '../../../skills/framino-launch/workflow.mjs';
import { main as launchCli } from '../../../skills/framino-launch/launch.mjs';
import { newManifest, problemsIn, readManifest, updateManifest, videoPath, writeManifest } from '../src/manifest.mjs';
import { readFilmAt, filmHtml } from '../src/film.mjs';
import { beginCall, succeedCall } from '../../../skills/framino-production/ledger.mjs';

const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..', '..');
const LAUNCH_BIN = join(REPO_ROOT, 'skills', 'framino-launch', 'launch.mjs');
const NOW = '2026-12-10T12:00:00Z';
const SESSION = 'test-session';
process.env.FRAMINO_SESSION_ID = SESSION;

/** Attach this process's spend confirmation. A saved session id is not enough. */
const confirmed = (/** @type {Record<string, any>} */ approval) => {
  confirmSpend(approval.planHash);
  return { ...approval, providerConfirmation: true, sessionId: currentSessionId() };
};

const SH01_PROMPT = 'Title card introducing Acme';
const SH02_PROMPT = 'Macro slow push-in of steam rising off ceramic coffee cup in morning light';

/** A paid shot whose route pins the request the manifest already approved. */
function paidShot(shot_id = 'sh02', extra = {}) {
  return {
    shot_id,
    requiresGenerative: true,
    estimatedCents: 120,
    duration_sec: 2,
    aspect_ratio: '16:9',
    generation_prompt: shot_id === 'sh01' ? SH01_PROMPT : SH02_PROMPT,
    provider: 'fal',
    model: 'seedance-2.0',
    resolution: '1080p',
    ...extra,
  };
}

/** Create a real 2-second test MP4 clip with ffmpeg (origin: agent-code). */
async function makeTestClip(destPath, durationSec = 2) {
  await mkdir(dirname(destPath), { recursive: true });
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=#64836D:s=320x180:r=24:d=${durationSec}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    destPath,
  ]);
}

/** Create a valid minimal 1x1 PNG file for local screenshot tests. */
async function makeTestPng(destPath) {
  await mkdir(dirname(destPath), { recursive: true });
  // Valid 1x1 solid green PNG
  const pngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
  await writeFile(destPath, Buffer.from(pngBase64, 'base64'));
}

/** Build a temporary Agent Skill folder with SKILL.md and openfilm.json. */
async function makeTestSkill(dir, { name = 'demo-skill', version = '1.2.0', description = 'Demo skill for testing', extraScript = null } = {}) {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nVersion ${version}.\n`,
    'utf8',
  );
  await writeFile(
    join(dir, 'openfilm.json'),
    `${JSON.stringify({ title: name, summary: description, version }, null, 2)}\n`,
    'utf8',
  );
  if (extraScript) {
    await writeFile(join(dir, 'helper.mjs'), extraScript, 'utf8');
  }
}

/** Create a temporary Phase 2 project with approved script + storyboard and one generative shot. */
async function makeApprovedPaidProject(dir, { maxTakes = 3, maxGeneratedSeconds = 45 } = {}) {
  await mkdir(join(dir, 'production'), { recursive: true });
  const m = newManifest({
    project_id: 'mixed-demo',
    title: 'Mixed Media Demo',
    now: NOW,
  });
  m.brief = {
    ...m.brief,
    idea: 'Product film with one cinematic b-roll shot',
    audience: 'developers',
    platform: 'youtube',
    duration_sec: 12,
    aspect_ratio: '16:9',
    limits: { max_generated_seconds: maxGeneratedSeconds, max_takes_per_shot: maxTakes },
  };
  m.video = { width: 1920, height: 1080, fps: 30 };
  m.approval.script = { state: 'approved', at: NOW };
  m.approval.storyboard = { state: 'approved', at: NOW };
  m.scenes = [{ scene_id: 'sc01', title: 'Opening', shots: ['sh01', 'sh02'] }];
  m.shots = [
    {
      shot_id: 'sh01',
      scene_id: 'sc01',
      order: 1,
      duration_sec: 5,
      visual_description: 'Title card introducing Acme',
      generation_prompt: 'Title card introducing Acme',
      aspect_ratio: '16:9',
      status: 'planned',
      takes: [],
      selected_take: null,
    },
    {
      shot_id: 'sh02',
      scene_id: 'sc01',
      order: 2,
      duration_sec: 2,
      visual_description: 'Cinematic steam rising off a ceramic cup in morning light',
      generation_prompt: 'Macro slow push-in of steam rising off ceramic coffee cup in morning light',
      aspect_ratio: '16:9',
      status: 'planned',
      takes: [],
      selected_take: null,
    },
  ];
  await writeManifest(dir, m, { now: NOW });
  return m;
}

/* -------------------------------------------------------------------------- */
/* 1. Component & Skills Registry                                             */
/* -------------------------------------------------------------------------- */

test('semver parser, comparator, and range matcher handle exact, caret, tilde, and bounds', () => {
  assert.deepEqual(parseSemver('1.2.3'), { major: 1, minor: 2, patch: 3, prerelease: [], build: null, raw: '1.2.3' });
  assert.equal(parseSemver('not-a-version'), null);
  assert.equal(compareSemver('1.2.3', '1.2.4') < 0, true);
  assert.equal(compareSemver('2.0.0', '1.9.9') > 0, true);
  assert.equal(compareSemver('1.0.0-alpha.1', '1.0.0') < 0, true);

  assert.equal(satisfiesVersion('0.1.0', '^0.1.0'), true);
  assert.equal(satisfiesVersion('0.2.0', '^0.1.0'), false);
  assert.equal(satisfiesVersion('1.4.2', '^1.2.0'), true);
  assert.equal(satisfiesVersion('2.0.0', '^1.2.0'), false);
  assert.equal(satisfiesVersion('1.2.9', '~1.2.3'), true);
  assert.equal(satisfiesVersion('1.3.0', '~1.2.3'), false);
  assert.equal(satisfiesVersion('1.5.0', '>=1.2.0 <2.0.0'), true);
  assert.equal(satisfiesVersion('1.1.9', '>=1.2.0'), false);
  assert.equal(satisfiesVersion('0.1.0', '*'), true);
  assert.equal(parseSemver('9007199254740993.0.0'), null);
  assert.equal(satisfiesVersion('9007199254740992.0.0', '9007199254740993.0.0'), false);
});

test('registry lists, searches, validates component params, and supports custom component adapters', () => {
  const all = listComponents();
  assert.equal(all.length, 5);
  const dataOnly = listComponents({ category: 'data', aspectRatio: '9:16', access: 'free' });
  assert.deepEqual(dataOnly.map((c) => c.id), ['metric-count']);

  const hits = searchComponents('browser screenshot');
  assert.equal(hits[0].id, 'product-browser-reveal');

  const ok = validateComponentParams({
    id: 'metric-count',
    duration: 4,
    aspectRatio: '16:9',
    props: { title: 'Faster builds', subtitle: 'Measured locally', value: 42, unit: '%' },
  }, { expectedVersion: '^0.1.0' });
  assert.equal(ok.ok, true);
  assert.equal(ok.scene?.id, 'metric-count');

  const bad = validateComponentParams({
    id: 'product-browser-reveal',
    duration: -2,
    aspectRatio: '1:1',
    props: {
      background: 'url(javascript:alert(1))',
      screenshot: 'assets/../secret.png',
      unknownProp: 'nope',
    },
  }, { expectedVersion: '^2.0.0' });
  assert.equal(bad.ok, false);
  const codes = new Set(bad.errors.map((e) => e.code));
  assert.equal(codes.has('version_mismatch'), true);
  assert.equal(codes.has('invalid_duration'), true);
  assert.equal(codes.has('unsupported_aspect_ratio'), true);
  assert.equal(codes.has('unknown_prop'), true);
  assert.equal(codes.has('invalid_color'), true);
  assert.equal(codes.has('invalid_asset_path'), true);

  // Extensible adapter for future Agent 2 component libraries (e.g. 30-component catalog)
  const customAdapter = createRegistryAdapter({
    components: [
      {
        id: 'kinetic-quote',
        category: 'typography',
        duration: 6,
        description: 'Kinetic pull quote',
        version: '1.0.0',
        engine: 'motion',
        editable: true,
        aspectRatios: ['16:9', '9:16'],
        access: 'free',
        props: { title: 'Quote', subtitle: 'Author', background: '#FFFFFF', accentColor: '#111111' },
      },
    ],
    normalizeScene: (s) => ({ ...s, version: '1.0.0', props: { title: 'Quote', subtitle: 'Author', background: '#FFFFFF', accentColor: '#111111', ...s.props } }),
  });
  assert.equal(listComponents({ adapter: customAdapter }).length, 1);
  assert.equal(validateComponentParams({ id: 'kinetic-quote', duration: 6, aspectRatio: '16:9' }, { adapter: customAdapter }).ok, true);
});

test('skills registry supports query, search, dry-run install, versioned install, update, downgrade guard, and SHA-256 tamper verification', async () => {
  const work = await mkdtemp(join(tmpdir(), 'framino-skills-test-'));
  try {
    const mine = join(work, 'my-skills');
    const srcV1 = join(work, 'src-v1');
    const srcV2 = join(work, 'src-v2');
    const srcV0 = join(work, 'src-v0');
    await makeTestSkill(srcV1, { name: 'launch-extra', version: '1.2.0', description: 'Extra launch templates' });
    await makeTestSkill(srcV2, { name: 'launch-extra', version: '1.3.0', description: 'Extra launch templates v1.3', extraScript: 'export const v = 2;\n' });
    await makeTestSkill(srcV0, { name: 'launch-extra', version: '1.0.0', description: 'Older launch templates' });

    // Query bundled & core skills from this checkout
    const bundled = querySkills({ mine, source: 'bundled' });
    assert.equal(bundled.some((s) => s.uid === 'framino/framino-launch' && s.version === '0.2.0'), true);
    const searched = searchSkills('launch workflow', { mine, includeComponents: true });
    assert.equal(searched.skills[0].uid, 'framino/framino-launch');

    // Version constraint rejection on dry-run install
    await assert.rejects(
      () => installSkill(srcV1, { mine, expectedVersion: '^2.0.0', dryRun: true }),
      (/** @type {any} */ err) => err.code === 'version_mismatch',
    );

    // Dry-run install leaves `mine` untouched
    const dry = await installSkill(srcV1, { mine, expectedVersion: '^1.0.0', dryRun: true });
    assert.equal(dry.ok, true);
    assert.equal(dry.dryRun, true);
    assert.equal(existsSync(mine), false);

    // Real install writes skill + lockfile with SHA-256
    const installed = await installSkill(srcV1, { mine, expectedVersion: '^1.2.0', now: NOW });
    assert.equal(installed.ok, true);
    assert.equal(installed.skills.length, 1);
    const uid = installed.skills[0].uid;
    const digestV1 = installed.skills[0].sha256;
    assert.match(digestV1, /^[0-9a-f]{64}$/);

    // Verify installed skill passes semver + integrity check
    const verified = verifySkillVersion(uid, { mine, expectedVersion: '^1.2.0' });
    assert.equal(verified.ok, true);
    assert.equal(verified.status, 'verified');
    assert.equal(verified.sha256, digestV1);

    // Re-updating from identical v1 reports up-to-date
    const upToDate = await updateSkill(uid, { mine, from: srcV1, now: NOW });
    assert.equal(upToDate.status, 'up-to-date');

    // Dry-run update to v2 reports update-available without mutating disk
    const dryUpdate = await updateSkill(uid, { mine, from: srcV2, expectedVersion: '>=1.3.0', dryRun: true });
    assert.equal(dryUpdate.status, 'update-available');
    assert.equal(dryUpdate.fromVersion, '1.2.0');
    assert.equal(dryUpdate.toVersion, '1.3.0');

    // Real update to v2 updates disk + lockfile
    const updated = await updateSkill(uid, { mine, from: srcV2, expectedVersion: '>=1.3.0', now: NOW });
    assert.equal(updated.status, 'updated');
    assert.equal(updated.toVersion, '1.3.0');
    assert.notEqual(updated.sha256, digestV1);

    // Downgrade to v0 is blocked unless allowDowngrade: true
    await assert.rejects(
      () => updateSkill(uid, { mine, from: srcV0 }),
      (/** @type {any} */ err) => err.code === 'version_downgrade',
    );
    const downgraded = await updateSkill(uid, { mine, from: srcV0, allowDowngrade: true, now: NOW });
    assert.equal(downgraded.status, 'updated');
    assert.equal(downgraded.toVersion, '1.0.0');

    // Tampering with an installed file fails SHA-256 integrity verification
    const installedFolder = downgraded.folder;
    await writeFile(join(installedFolder, 'tampered.txt'), 'unexpected change\n', 'utf8');
    const tamperedCheck = verifyAllInstalledSkills({ mine, expectedVersions: { [uid]: '^1.0.0' } });
    assert.equal(tamperedCheck.ok, false);
    assert.equal(tamperedCheck.results[0].status, 'integrity_mismatch');
    assert.notEqual(computeSkillDigest(installedFolder), downgraded.sha256);

    // A lock that cannot be parsed is corrupt, never empty: install and update refuse
    // to overwrite it, and verification reports it.
    const lockFile = join(mine, '.framino-skills-lock.json');
    const lockText = await readFile(lockFile, 'utf8');
    await writeFile(lockFile, '{ this is not json', 'utf8');
    const corrupt = readSkillLock(mine);
    assert.equal(corrupt.corrupt?.code, 'corrupt_lock');
    assert.deepEqual(corrupt.skills, {});
    await assert.rejects(() => installSkill(srcV1, { mine, now: NOW }), (/** @type {any} */ err) => err.code === 'corrupt_lock');
    await assert.rejects(() => updateSkill(uid, { mine, from: srcV2 }), (/** @type {any} */ err) => err.code === 'corrupt_lock');
    const reported = verifySkillVersion(uid, { mine });
    assert.equal(reported.ok, false);
    assert.equal(reported.issues.some((issue) => issue.code === 'corrupt_lock'), true);
    await writeFile(lockFile, lockText, 'utf8');

    // Updating from a folder that also holds a second skill must not install that one.
    const bundle = join(work, 'bundle');
    await makeTestSkill(join(bundle, 'launch-extra'), { name: 'launch-extra', version: '1.4.0', description: 'Bundled update' });
    await makeTestSkill(join(bundle, 'sneaky-extra'), { name: 'sneaky-extra', version: '9.9.9', description: 'Should not be installed' });
    const fromBundle = await updateSkill(uid, { mine, from: bundle, allowDowngrade: true, now: NOW });
    assert.equal(fromBundle.status, 'updated');
    assert.equal(fromBundle.toVersion, '1.4.0');
    const afterBundle = querySkills({ mine, source: 'mine', includeCore: false, includeBundled: false });
    assert.equal(afterBundle.some((s) => s.name === 'sneaky-extra'), false);

    // A front-matter name that is not a single path segment must not escape the temp dir.
    const escaped = join(work, 'escaped-src');
    await makeTestSkill(escaped, { name: '../launch-extra', version: '9.9.9', description: 'Path escape' });
    await assert.rejects(
      () => updateSkill(uid, { mine, from: escaped, allowDowngrade: true, now: NOW }),
      (/** @type {any} */ err) => err.code === 'invalid_skill_name',
    );
    const afterEscape = querySkills({ mine, source: 'mine', includeCore: false, includeBundled: false });
    assert.equal(afterEscape.some((s) => s.version === '9.9.9'), false);

    // An unreadable lock (e.g. a symlink to an unreadable target on POSIX, or a directory at the lock path on Windows) is a corrupt lock, not a missing one.
    if (process.platform === 'win32') {
      await unlink(lockFile);
      await mkdir(lockFile);
      try {
        const unreadable = readSkillLock(mine);
        assert.equal(unreadable.corrupt?.code, 'corrupt_lock');
      } finally {
        await rm(lockFile, { recursive: true, force: true });
      }
    } else {
      const hidden = join(work, 'hidden');
      await mkdir(hidden);
      await writeFile(join(hidden, 'lock.json'), lockText, 'utf8');
      await chmod(hidden, 0);
      try {
        await unlink(lockFile);
        await symlink(join(hidden, 'lock.json'), lockFile);
        const unreadable = readSkillLock(mine);
        assert.equal(unreadable.corrupt?.code, 'corrupt_lock');
      } finally {
        await chmod(hidden, 0o700);
      }
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

/* -------------------------------------------------------------------------- */
/* 2. Production Scene Router                                                 */
/* -------------------------------------------------------------------------- */

test('scene router classifies shots, auto-selects motion, validates strict params, honors overrides, and enforces plan-bound approval', () => {
  assert.equal(classifyShot({ visual_description: 'Browser dashboard screenshot walkthrough' }).sceneType, 'product-ui');
  assert.equal(classifyShot({ visual_description: '42% faster incident triage benchmark' }).sceneType, 'data');
  assert.equal(classifyShot({ visual_description: 'Photorealistic aerial drone shot of ocean waves' }).sceneType, 'live-action');

  const shots = [
    { shot_id: 'sh01', visual_description: 'Opening brand reveal', existingAsset: { asset_id: 'video-sh01-t1', kind: 'video', status: 'valid' } },
    { shot_id: 'sh02', visual_description: 'Show SaaS product browser interface' },
    { shot_id: 'sh03', visual_description: 'Cinematic steam rising off coffee cup', requiresGenerative: true, estimatedCents: 120 },
    { shot_id: 'sh04', visual_description: 'Optional b-roll shot', requiresGenerative: true, estimatedCents: 200, generativeOptional: true, fallbackComponentId: 'title-reveal' },
    { shot_id: 'sh05', visual_description: 'Call to action card', componentId: 'cta-card', props: { background: 'url(evil)' } },
  ];

  // Strict motion params reject unsafe props on sh05; sh04 falls back to motion when over budget; sh03 awaits approval
  const plan = planRoutes(shots, {
    budgetCents: 150,
    autoSelectMotion: true,
    strictMotionParams: true,
  });
  assert.deepEqual(
    plan.routes.map((r) => [r.shot_id, r.route, r.reason]),
    [
      ['sh01', 'reuse', 'valid-asset-reused'],
      ['sh02', 'motion', 'auto-motion-classified'],
      ['sh03', 'blocked', 'approval-required'],
      ['sh04', 'motion', 'budget-fallback-to-motion'],
      ['sh05', 'blocked', 'invalid-motion-params'],
    ],
  );
  assert.equal(plan.reservedCents, 120);
  assert.equal(plan.remainingBudgetCents, 30);
  assert.match(plan.planHash, /^[0-9a-f]{64}$/);

  // Determinism: identical inputs produce identical planHash; changing an estimate changes planHash
  const planAgain = planRoutes(shots, { budgetCents: 150, autoSelectMotion: true, strictMotionParams: true });
  assert.equal(plan.planHash, planAgain.planHash);
  const tamperedShots = shots.map((s) => (s.shot_id === 'sh03' ? { ...s, estimatedCents: 125 } : s));
  const tamperedPlan = planRoutes(tamperedShots, { budgetCents: 150, autoSelectMotion: true, strictMotionParams: true });
  assert.notEqual(tamperedPlan.planHash, plan.planHash);
  assert.equal(computePlanHash({ a: 1, b: 2 }), computePlanHash({ b: 2, a: 1 }));

  // Plan-bound approval unlocks sh03 ONLY for the exact matching planHash
  const approval = createPlanApproval(plan, { maxBudgetCents: 150, providerConfirmation: true, sessionId: SESSION, approvedBy: 'founder', approvedAt: NOW });
  const approvedPlan = planRoutes(shots, { budgetCents: 150, autoSelectMotion: true, strictMotionParams: true, approval });
  assert.equal(approvedPlan.routes.find((r) => r.shot_id === 'sh03')?.route, 'ai-video');

  // Passing approval from `plan` to `tamperedPlan` fails closed with approval-plan-mismatch
  const rejectedTampered = planRoutes(tamperedShots, { budgetCents: 150, autoSelectMotion: true, strictMotionParams: true, approval });
  assert.equal(rejectedTampered.routes.find((r) => r.shot_id === 'sh03')?.route, 'blocked');
  assert.equal(rejectedTampered.routes.find((r) => r.shot_id === 'sh03')?.reason, 'approval-plan-mismatch');

  // Manual overrides: force motion on sh03 (zero spend) and force reuse check failure on sh02
  const overridden = planRoutes(shots.slice(0, 3), {
    budgetCents: 150,
    autoSelectMotion: true,
    overrides: {
      sh03: { route: 'motion', componentId: 'title-reveal', reason: 'Keep launch zero-cost' },
      sh02: { route: 'reuse' },
    },
  });
  assert.equal(overridden.routes.find((r) => r.shot_id === 'sh03')?.route, 'motion');
  assert.equal(overridden.routes.find((r) => r.shot_id === 'sh03')?.reason, 'manual-motion-override');
  assert.equal(overridden.reservedCents, 0);
  assert.equal(overridden.routes.find((r) => r.shot_id === 'sh02')?.route, 'blocked');
  assert.equal(overridden.routes.find((r) => r.shot_id === 'sh02')?.reason, 'missing-valid-asset');
});

/* -------------------------------------------------------------------------- */
/* 3. Generation Ledger Bridge (Approval, Recovery, No Double Charge)         */
/* -------------------------------------------------------------------------- */

test('ledger bridge enforces plan-bound approval, provider confirmation, crash recovery, idempotent skip, and retries on new takes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-bridge-test-'));
  try {
    const initialManifest = await makeApprovedPaidProject(root, { maxTakes: 3 });
    const shots = [
      { shot_id: 'sh01', componentId: 'title-reveal', duration_sec: 5 },
      { shot_id: 'sh02', requiresGenerative: true, estimatedCents: 120, duration_sec: 2, aspect_ratio: '16:9', generation_prompt: initialManifest.shots[1].generation_prompt, provider: 'fal', model: 'seedance-2.0', resolution: '1080p' },
    ];
    const plan = planRoutes(shots, { budgetCents: 200 });

    // 3a. Approval without providerConfirmation is rejected by verifyPlanApproval & executePaidShot
    const noConfirmApproval = createPlanApproval(plan, { maxBudgetCents: 200, providerConfirmation: false, approvedAt: NOW });
    assert.equal(verifyPlanApproval(plan, noConfirmApproval, initialManifest, { requireProviderConfirmation: true }).code, 'provider-confirmation-required');

    // Tampered route-plan.json (mutated route estimate without recomputing planHash) is rejected fail-closed
    const tamperedPlan = {
      ...plan,
      routes: plan.routes.map((r) => (r.shot_id === 'sh02' ? { ...r, estimatedCents: 180 } : r)),
    };
    const validForTamperCheck = createPlanApproval(plan, { maxBudgetCents: 200, providerConfirmation: true, sessionId: SESSION, approvedBy: 'founder', approvedAt: NOW });
    assert.equal(verifyPlanApproval(tamperedPlan, validForTamperCheck, initialManifest).code, 'approval-plan-mismatch');
    const tamperedBoth = { ...tamperedPlan, reservedCents: 180 };
    assert.equal(verifyPlanApproval(tamperedBoth, validForTamperCheck, initialManifest).code, 'approval-plan-mismatch');

    // Valid approval with providerConfirmation passes verification and records cleanly into manifest
    const validApproval = createPlanApproval(plan, { maxBudgetCents: 200, providerConfirmation: true, sessionId: SESSION, approvedBy: 'founder', approvedAt: NOW });
    confirmSpend(validApproval.planHash);
    const approvedPlan = planRoutes(shots, { budgetCents: 200, approval: validApproval });
    await recordPlanApprovalInManifest(root, approvedPlan, validApproval, { now: NOW });
    const afterRecord = await readManifest(root);
    assert.deepEqual(problemsIn(afterRecord), []);
    assert.equal(afterRecord.routing.plan_hash, approvedPlan.planHash);

    // CLI args helper never passes --yes or --force
    const args = buildOpenfilmGetVideoArgs({
      shot_id: 'sh02',
      take: 1,
      provider: 'fal',
      model: 'seedance-2.0',
      request: { prompt: 'steam rising', duration: 2, aspect_ratio: '16:9' },
    });
    assert.equal(args.includes('--yes'), false);
    assert.equal(args.includes('--force'), false);

    // Missing executor refuses to fabricate a provider call
    await assert.rejects(
      () => executePaidShot(root, { plan: approvedPlan, approval: validApproval, shot_id: 'sh02', provider: 'fal', model: 'seedance-2.0', executor: /** @type {any} */ (null) }),
      (/** @type {any} */ err) => err.code === 'not_connected',
    );

    // Dry-run preflight works with BOTH the original dry-run `plan` (route: blocked/approval-required)
    // and the re-evaluated `approvedPlan`, while surfacing exact approval errors when invalid
    const preflightBad = await preparePaidPlan(root, plan, { approval: noConfirmApproval, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW });
    assert.equal(preflightBad.ok, false);
    assert.equal(preflightBad.actions.find((a) => a.shot_id === 'sh02')?.action, 'blocked');
    assert.equal(preflightBad.actions.find((a) => a.shot_id === 'sh02')?.reason, 'provider-confirmation-required');

    const preflightFromDry = await preparePaidPlan(root, plan, { approval: validApproval, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW });
    assert.equal(preflightFromDry.ok, true);
    assert.equal(preflightFromDry.actions.find((a) => a.shot_id === 'sh02')?.action, 'dispatch');
    assert.equal(preflightFromDry.budget.plannedSpendCents, 120);

    const preflight = await preparePaidPlan(root, approvedPlan, { approval: validApproval, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW });
    assert.equal(preflight.ok, true);
    assert.equal(preflight.actions.find((a) => a.shot_id === 'sh02')?.action, 'dispatch');
    assert.equal(preflight.budget.plannedSpendCents, 120);

    // Round-2 Minor 8: A new plan with a different planHash not yet recorded in manifest.routing fails preflight.
    const altShots = shots.map((s) => (s.shot_id === 'sh02' ? { ...s, estimatedCents: 130 } : s));
    const altPlan = planRoutes(altShots, { budgetCents: 200 });
    const altApproval = createPlanApproval(altPlan, { maxBudgetCents: 200, providerConfirmation: true, sessionId: SESSION, approvedBy: 'founder', approvedAt: NOW });
    confirmSpend(altApproval.planHash);
    assert.equal(verifyPlanApproval(altPlan, altApproval, afterRecord).code, 'approval-plan-mismatch');
    const stalePreflight = await preparePaidPlan(root, altPlan, { approval: altApproval, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW });
    assert.equal(stalePreflight.ok, false);
    assert.equal(stalePreflight.approvalCheck.code, 'approval-plan-mismatch');
    assert.equal(stalePreflight.actions.find((a) => a.shot_id === 'sh02')?.reason, 'approval-plan-mismatch');

    // 3b. Crash scenario A: process dies AFTER writing `running` task and BEFORE clip lands -> recover marks timeout, retry uses take 2
    await assert.rejects(
      () => executePaidShot(root, {
        plan: approvedPlan,
        approval: validApproval,
        shot_id: 'sh02',
        provider: 'fal',
        model: 'seedance-2.0',
        now: NOW,
        executor: async () => { throw new Error('Simulated process crash before clip landed'); },
      }),
      /Simulated process crash/,
    );
    // Unrecovered running task MUST NOT be resubmitted
    await assert.rejects(
      () => executePaidShot(root, {
        plan: approvedPlan,
        approval: validApproval,
        shot_id: 'sh02',
        provider: 'fal',
        model: 'seedance-2.0',
        now: NOW,
        executor: async () => ({ ok: true }),
      }),
      /run recoverProject\(\) first/,
    );
    // Dry-run recover predicts timeout without mutating disk
    const dryRec1 = await recoverProject(root, { dryRun: true, now: NOW });
    assert.equal(/** @type {any} */ (dryRec1.resolved[0]).wouldBecome, 'failed');
    // Real recover settles take 1 to failed/timeout
    const rec1 = await recoverProject(root, { dryRun: false, now: NOW });
    assert.equal(/** @type {any} */ (rec1.resolved[0]).to, 'failed');
    assert.equal(rec1.resumePlan.find((s) => s.shot_id === 'sh02')?.next_take, 2);

    // 3c. Crash scenario B: clip lands on disk for take 2 right before process crashes -> recover settles as succeeded & records asset, next call skips (0 spend!)
    const clipT2Path = join(root, videoPath('sh02', 2));
    await assert.rejects(
      () => executePaidShot(root, {
        plan: approvedPlan,
        approval: validApproval,
        shot_id: 'sh02',
        provider: 'fal',
        model: 'seedance-2.0',
        now: NOW,
        executor: async ({ expectedPath }) => {
          await makeTestClip(join(root, expectedPath), 2);
          throw new Error('Crash right after file landed');
        },
      }),
      /Crash right after file landed/,
    );
    assert.equal(existsSync(clipT2Path), true);
    const rec2 = await recoverProject(root, { dryRun: false, recoveredOrigin: 'agent-code', now: NOW });
    assert.equal(/** @type {any} */ (rec2.resolved[0]).to, 'succeeded');
    assert.equal(rec2.recordedAssets.includes('video-sh02-t2'), true);

    // Re-running executePaidShot MUST skip with chargedCents: 0 and NEVER call executor
    let calledAgain = false;
    const skipped = await executePaidShot(root, {
      plan: approvedPlan,
      approval: validApproval,
      shot_id: 'sh02',
      provider: 'fal',
      model: 'seedance-2.0',
      now: NOW,
      executor: async () => { calledAgain = true; return { ok: true }; },
    });
    assert.equal(calledAgain, false);
    assert.equal(skipped.status, 'skipped');
    assert.equal(skipped.chargedCents, 0);

    // A retry without recovery still repairs a missing selection instead of only reporting skipped.
    await updateManifest(root, (draft) => {
      const target = draft.shots.find((/** @type {any} */ s) => s.shot_id === 'sh02');
      target.selected_take = null;
    }, { now: NOW });
    let calledAfterClear = false;
    const repairedSkip = await executePaidShot(root, {
      plan: approvedPlan,
      approval: validApproval,
      shot_id: 'sh02',
      provider: 'fal',
      model: 'seedance-2.0',
      now: NOW,
      executor: async () => { calledAfterClear = true; return { ok: true }; },
    });
    assert.equal(calledAfterClear, false);
    assert.equal(repairedSkip.status, 'skipped');
    const repaired = await readManifest(root);
    assert.equal(repaired.shots.find((/** @type {any} */ s) => s.shot_id === 'sh02')?.selected_take, 'video-sh02-t2');

    // 3d. Vanished clip scenario: delete take 2 clip -> recover marks abandoned, next retry uses take 3
    await unlink(clipT2Path);
    const rec3 = await recoverProject(root, { dryRun: false, now: NOW });
    assert.equal(rec3.abandoned.length, 1);
    assert.equal(rec3.resumePlan.find((s) => s.shot_id === 'sh02')?.next_take, 3);

    // Execute take 3 cleanly with real ffmpeg clip
    const take3Res = await executePaidShot(root, {
      plan: approvedPlan,
      approval: validApproval,
      shot_id: 'sh02',
      provider: 'fal',
      model: 'seedance-2.0',
      now: NOW,
      executor: async ({ expectedPath }) => {
        await makeTestClip(join(root, expectedPath), 2);
        return {
          ok: true,
          origin: 'agent-code',
          receipt: { src: expectedPath, dur: 2, hasAudio: false },
        };
      },
    });
    assert.equal(take3Res.ok, true);
    assert.equal(take3Res.take, 3);
    assert.equal(take3Res.asset?.status, 'valid');
    assert.equal(take3Res.asset?.origin, 'agent-code');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('ledger bridge refuses execution when manifest script/storyboard approval is missing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-unapproved-test-'));
  try {
    const m = await makeApprovedPaidProject(root);
    await updateManifest(root, (draft) => { draft.approval.storyboard = { state: 'draft', at: null }; }, { now: NOW });
    const updated = await readManifest(root);
    const shots = [{ shot_id: 'sh02', requiresGenerative: true, estimatedCents: 100, duration_sec: 2 }];
    const plan = planRoutes(shots, { budgetCents: 200 });
    const approval = createPlanApproval(plan, { maxBudgetCents: 200, providerConfirmation: true, sessionId: SESSION, approvedAt: NOW });
    confirmSpend(plan.planHash);
    const check = verifyPlanApproval(plan, approval, updated, { requireProviderConfirmation: true });
    assert.equal(check.ok, false);
    assert.equal(check.code, 'manifest-approval-required');
    assert.equal(m.project_id, 'mixed-demo');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a saved approval does not confirm a spend, and an edited plan fails its own hash', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-approval-test-'));
  try {
    const manifest = await makeApprovedPaidProject(root);
    const shots = [{ shot_id: 'sh02', requiresGenerative: true, estimatedCents: 120, duration_sec: 2 }];
    const plan = planRoutes(shots, { budgetCents: 200 });
    const saved = createPlanApproval(plan, { maxBudgetCents: 200, providerConfirmation: true, approvedAt: NOW });

    // The confirmation was given in some earlier session; this one has not confirmed it.
    const stale = verifyPlanApproval(plan, saved, manifest);
    assert.equal(stale.ok, false);
    assert.equal(stale.code, 'provider-confirmation-required');

    // Confirming it here binds the spend to this process. Sharing the session id does not.
    const live = confirmed(saved);
    assert.equal(verifyPlanApproval(plan, live, manifest).ok, true);
    const previous = process.env.FRAMINO_SESSION_ID;
    process.env.FRAMINO_SESSION_ID = 'some-other-session';
    try {
      assert.equal(verifyPlanApproval(plan, live, manifest).ok, true);
    } finally {
      process.env.FRAMINO_SESSION_ID = previous;
    }
    const checker = join(root, 'check-grant.mjs');
    const planPath = join(root, 'plan.json');
    const approvalPath = join(root, 'approval.json');
    const manifestPath = join(root, 'manifest.json');
    await writeFile(planPath, JSON.stringify(plan), 'utf8');
    await writeFile(approvalPath, JSON.stringify(saved), 'utf8');
    await writeFile(manifestPath, JSON.stringify(manifest), 'utf8');
    const bridgeHref = pathToFileURL(join(REPO_ROOT, 'skills/framino-launch/ledger-bridge.mjs')).href;
    await writeFile(checker, [
      `import { verifyPlanApproval } from ${JSON.stringify(bridgeHref)};`,
      `import { readFile } from 'node:fs/promises';`,
      `const [planFile, approvalFile, manifestFile] = process.argv.slice(2);`,
      `const loadedPlan = JSON.parse(await readFile(planFile, 'utf8'));`,
      `const loadedApproval = JSON.parse(await readFile(approvalFile, 'utf8'));`,
      `const loadedManifest = JSON.parse(await readFile(manifestFile, 'utf8'));`,
      `const check = verifyPlanApproval(loadedPlan, loadedApproval, loadedManifest);`,
      `if (check.code !== 'provider-confirmation-required') {`,
      `  console.error(check.code ?? 'ok');`,
      `  process.exit(2);`,
      `}`,
    ].join('\n'), 'utf8');
    await execFileAsync(process.execPath, [checker, planPath, approvalPath, manifestPath], {
      env: { ...process.env, FRAMINO_SESSION_ID: SESSION },
    });

    // Same price, different shot: the hash string still matches but the contents do not.
    const swapped = {
      ...plan,
      routes: plan.routes.map((r) => (r.shot_id === 'sh02' ? { ...r, shot_id: 'sh01' } : r)),
    };
    assert.equal(verifyPlanApproval(swapped, live, manifest).code, 'approval-plan-mismatch');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('paid preflight rejects fractional durations and counts generation the current plan reuses', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-duration-test-'));
  try {
    await makeApprovedPaidProject(root, { maxGeneratedSeconds: 6 });
    const fractional = planRoutes(
      [{ shot_id: 'sh02', requiresGenerative: true, estimatedCents: 120, duration_sec: 1.6 }],
      { budgetCents: 200 },
    );
    const approval = confirmed(createPlanApproval(fractional, { maxBudgetCents: 200, approvedAt: NOW }));
    const blocked = await preparePaidPlan(root, fractional, { approval, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW });
    assert.equal(blocked.actions.find((a) => a.shot_id === 'sh02')?.reason, 'unsupported-duration');
    assert.throws(
      () => buildOpenfilmGetVideoArgs({ shot_id: 'sh02', take: 1, provider: 'fal', model: 'seedance-2.0', request: { prompt: 'steam', duration: 1.6, aspect_ratio: '16:9' } }),
      /whole number of seconds/,
    );

    // A 4s shot already succeeded. A new plan reuses that clip and adds another 4s shot.
    await beginCall(root, {
      shot: 'sh02', take: 1, provider: 'fal', model: 'seedance-2.0',
      request: { prompt: 'steam', duration: 4, aspect_ratio: '16:9', resolution: '1080p' },
    }, { now: NOW });
    await updateManifest(root, (draft) => {
      draft.reservations = { 't1-sh02': { shot_id: 'sh02', take: 1, cents: 120, request_key: 'k' } };
    }, { now: NOW });
    await succeedCall(root, { shot: 'sh02', take: 1, receipt: { src: videoPath('sh02', 1), dur: 4, hasAudio: false } }, { now: NOW });

    const reused = planRoutes([
      { shot_id: 'sh02', existingAsset: { asset_id: 'video-sh02-t1', kind: 'video', status: 'valid' } },
      paidShot('sh01', { estimatedCents: 100, duration_sec: 4 }),
    ], { budgetCents: 500 });
    const again = confirmed(createPlanApproval(reused, { maxBudgetCents: 500, approvedAt: NOW }));
    const second = await preparePaidPlan(root, reused, { approval: again, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW });
    assert.equal(second.actions.find((a) => a.shot_id === 'sh01')?.reason, 'max-generated-seconds-exceeded');
    assert.equal(second.budget.alreadyCommittedCents, 120);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a receipt for another take is refused, and an asset that fails registration is not selected', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-receipt-test-'));
  try {
    await makeApprovedPaidProject(root);
    const shots = [paidShot('sh02')];
    const plan = planRoutes(shots, { budgetCents: 200 });
    const approval = confirmed(createPlanApproval(plan, { maxBudgetCents: 200, approvedAt: NOW }));
    const approvedPlan = planRoutes(shots, { budgetCents: 200, approval });

    await makeTestClip(join(root, videoPath('sh02', 1)), 2);
    await makeTestClip(join(root, videoPath('sh02', 9)), 2);
    const wrong = await executePaidShot(root, {
      plan: approvedPlan, approval, shot_id: 'sh02', provider: 'fal', model: 'seedance-2.0', now: NOW,
      executor: async () => ({ ok: true, origin: 'agent-code', receipt: { src: videoPath('sh02', 9), dur: 2, hasAudio: false } }),
    });
    assert.equal(wrong.ok, false);
    assert.equal(wrong.error.code, 'asset_invalid');
    const afterWrong = await readManifest(root);
    assert.equal(afterWrong.tasks.find((/** @type {any} */ t) => t.task_id === 't1-sh02')?.state, 'failed');

    // The first take failed, so the retry is take 2. It lands, then vanishes before record().
    const vanished = await executePaidShot(root, {
      plan: approvedPlan, approval, shot_id: 'sh02', provider: 'fal', model: 'seedance-2.0', now: NOW,
      executor: async ({ expectedPath }) => {
        await makeTestClip(join(root, expectedPath), 2);
        return { ok: true, origin: 'agent-code', receipt: { src: expectedPath, dur: 2, hasAudio: false } };
      },
      record: async (project, asset, opts) => {
        await unlink(join(project, asset.path));
        const { record } = await import('../src/assets.mjs');
        return record(project, asset, opts);
      },
    });
    assert.equal(vanished.ok, false);
    assert.equal(vanished.status, 'unregistered');
    // A failed registration must not be reported as a free shot: the provider call happened.
    assert.notEqual(vanished.chargedCents, 0);
    assert.equal(vanished.estimatedCents, 120);
    const afterVanished = await readManifest(root);
    const shot = afterVanished.shots.find((/** @type {any} */ s) => s.shot_id === 'sh02');
    assert.equal(shot.selected_take, null);
    assert.equal(afterVanished.tasks.find((/** @type {any} */ t) => t.task_id === 't2-sh02')?.state, 'succeeded');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('two overlapping begins for the same take dispatch exactly one provider call', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-race-test-'));
  try {
    await makeApprovedPaidProject(root);
    const shots = [paidShot('sh02')];
    const plan = planRoutes(shots, { budgetCents: 200 });
    const approval = confirmed(createPlanApproval(plan, { maxBudgetCents: 200, approvedAt: NOW }));
    const approvedPlan = planRoutes(shots, { budgetCents: 200, approval });

    let calls = 0;
    const run = () => executePaidShot(root, {
      plan: approvedPlan, approval, shot_id: 'sh02', provider: 'fal', model: 'seedance-2.0', now: NOW, recordAsset: false,
      executor: async ({ expectedPath }) => {
        calls += 1;
        await makeTestClip(join(root, expectedPath), 2);
        return { ok: true, origin: 'agent-code', receipt: { dur: 2, hasAudio: false } };
      },
    });
    const [first, second] = await Promise.allSettled([run(), run()]);
    const fulfilled = [first, second].filter((r) => r.status === 'fulfilled').map((r) => r.value);
    // One call reaches the provider. The other either fails at beginCall or finds the
    // take already settled and skips it; neither charges a second time.
    assert.equal(calls, 1);
    assert.equal(fulfilled.filter((r) => r.status === 'succeeded').length, 1);
    assert.equal(fulfilled.every((r) => r.chargedCents === 0 || r.status === 'succeeded'), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('an unpinned route is not filled from the manifest or the caller', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-unpinned-test-'));
  try {
    await makeApprovedPaidProject(root);
    const noDuration = planRoutes([{
      shot_id: 'sh02', requiresGenerative: true, estimatedCents: 120,
      provider: 'fal', model: 'seedance-2.0', generation_prompt: SH02_PROMPT, aspect_ratio: '16:9',
    }], { budgetCents: 200 });
    assert.equal(noDuration.routes[0].duration, null);
    const durationApproval = confirmed(createPlanApproval(noDuration, { maxBudgetCents: 200, approvedAt: NOW }));
    const durationBlocked = await preparePaidPlan(root, noDuration, {
      approval: durationApproval, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW,
    });
    assert.equal(durationBlocked.actions.find((a) => a.shot_id === 'sh02')?.reason, 'unsupported-duration');

    const noProvider = planRoutes([{
      shot_id: 'sh02', requiresGenerative: true, estimatedCents: 120, duration_sec: 2,
      generation_prompt: SH02_PROMPT, aspect_ratio: '16:9',
    }], { budgetCents: 200 });
    const providerApproval = confirmed(createPlanApproval(noProvider, { maxBudgetCents: 200, approvedAt: NOW }));
    const providerBlocked = await preparePaidPlan(root, noProvider, {
      approval: providerApproval, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW,
    });
    assert.equal(providerBlocked.actions.find((a) => a.shot_id === 'sh02')?.reason, 'request-plan-mismatch');

    const pinned = planRoutes([paidShot('sh02')], { budgetCents: 200 });
    const pinnedApproval = confirmed(createPlanApproval(pinned, { maxBudgetCents: 200, approvedAt: NOW }));
    const wrongResolution = await preparePaidPlan(root, pinned, {
      approval: pinnedApproval, provider: 'fal', model: 'seedance-2.0', resolution: '720p', dryRun: true, now: NOW,
    });
    assert.equal(wrongResolution.actions.find((a) => a.shot_id === 'sh02')?.reason, 'request-plan-mismatch');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a committed task with no reservation blocks the next paid shot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-unknown-cost-'));
  try {
    await makeApprovedPaidProject(root);
    await beginCall(root, {
      shot: 'sh02', take: 1, provider: 'fal', model: 'seedance-2.0',
      request: { prompt: SH02_PROMPT, duration: 2, aspect_ratio: '16:9', resolution: '1080p' },
    }, { now: NOW });
    await succeedCall(root, {
      shot: 'sh02', take: 1, receipt: { src: videoPath('sh02', 1), dur: 2, hasAudio: false },
    }, { now: NOW });
    const shots = [paidShot('sh01', { estimatedCents: 100 })];
    const plan = planRoutes(shots, { budgetCents: 500 });
    const approval = confirmed(createPlanApproval(plan, { maxBudgetCents: 500, approvedAt: NOW }));
    const approved = planRoutes(shots, { budgetCents: 500, approval });
    const preflight = await preparePaidPlan(root, approved, {
      approval, provider: 'fal', model: 'seedance-2.0', dryRun: true, now: NOW,
    });
    assert.equal(preflight.actions.find((a) => a.shot_id === 'sh01')?.reason, 'committed-cost-unknown');
    assert.equal(preflight.budget.plannedSpendCents, 0);
    let called = false;
    await assert.rejects(
      () => executePaidShot(root, {
        plan: approved, approval, shot_id: 'sh01', provider: 'fal', model: 'seedance-2.0', now: NOW,
        executor: async () => { called = true; return { ok: true }; },
      }),
      /no reservation/,
    );
    assert.equal(called, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('two processes dispatch one provider call for the same take', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-two-process-'));
  try {
    await makeApprovedPaidProject(root);
    const shots = [paidShot('sh02')];
    const plan = planRoutes(shots, { budgetCents: 200 });
    const approval = createPlanApproval(plan, { maxBudgetCents: 200, providerConfirmation: true, approvedAt: NOW });
    const approvedPlan = planRoutes(shots, { budgetCents: 200, approval });
    const planPath = join(root, 'plan.json');
    const approvalPath = join(root, 'approval.json');
    const marker = join(root, 'calls.txt');
    await writeFile(planPath, JSON.stringify(approvedPlan), 'utf8');
    await writeFile(approvalPath, JSON.stringify(approval), 'utf8');
    const bridgeHref = pathToFileURL(join(REPO_ROOT, 'skills/framino-launch/ledger-bridge.mjs')).href;
    const worker = join(root, 'worker.mjs');
    await writeFile(worker, [
      `import { readFile, appendFile, mkdir } from 'node:fs/promises';`,
      `import { execFile } from 'node:child_process';`,
      `import { promisify } from 'node:util';`,
      `import { dirname, isAbsolute, join } from 'node:path';`,
      `import { confirmSpend, executePaidShot } from ${JSON.stringify(bridgeHref)};`,
      `const execFileAsync = promisify(execFile);`,
      `const [project, planFile, approvalFile, markerFile] = process.argv.slice(2);`,
      `const loadedPlan = JSON.parse(await readFile(planFile, 'utf8'));`,
      `const loadedApproval = JSON.parse(await readFile(approvalFile, 'utf8'));`,
      `confirmSpend(loadedPlan.planHash);`,
      `const result = await executePaidShot(project, {`,
      `  plan: loadedPlan, approval: loadedApproval, shot_id: 'sh02', provider: 'fal', model: 'seedance-2.0', now: ${JSON.stringify(NOW)}, recordAsset: false,`,
      `  executor: async ({ expectedPath }) => {`,
      `    await appendFile(markerFile, String(process.pid) + String.fromCharCode(10));`,
      `    const dest = isAbsolute(expectedPath) ? expectedPath : join(project, expectedPath);`,
      `    await mkdir(dirname(dest), { recursive: true });`,
      `    await execFileAsync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#64836D:s=320x180:r=24:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', dest]);`,
      `    return { ok: true, origin: 'agent-code', receipt: { dur: 2, hasAudio: false } };`,
      `  },`,
      `});`,
      `process.stdout.write(JSON.stringify({ ok: result.ok, status: result.status }) + String.fromCharCode(10));`,
    ].join('\n'), 'utf8');
    const run = () => execFileAsync(process.execPath, [worker, root, planPath, approvalPath, marker], {
      env: { ...process.env, FRAMINO_SESSION_ID: SESSION },
    });
    const [first, second] = await Promise.all([run(), run()]);
    const statuses = [JSON.parse(first.stdout).status, JSON.parse(second.stdout).status].sort();
    assert.deepEqual(statuses, ['skipped', 'succeeded']);
    const calls = (await readFile(marker, 'utf8')).trim().split(/\s+/).filter(Boolean);
    assert.equal(calls.length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('recovery registers a clip that succeeded without ever being recorded, and keeps an existing selection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'framino-reregister-test-'));
  try {
    await makeApprovedPaidProject(root);
    await makeTestClip(join(root, videoPath('sh02', 1)), 2);
    await beginCall(root, {
      shot: 'sh02', take: 1, provider: 'fal', model: 'seedance-2.0',
      request: { prompt: 'steam', duration: 2, aspect_ratio: '16:9', resolution: '1080p' },
    }, { now: NOW });
    await succeedCall(root, { shot: 'sh02', take: 1, receipt: { src: videoPath('sh02', 1), dur: 2, hasAudio: false } }, { now: NOW });

    const recovered = await recoverProject(root, { recoveredOrigin: 'agent-code', now: NOW });
    assert.deepEqual(recovered.recordedAssets, ['video-sh02-t1']);
    const manifest = await readManifest(root);
    const shot = manifest.shots.find((/** @type {any} */ s) => s.shot_id === 'sh02');
    assert.equal(shot.selected_take, 'video-sh02-t1');
    assert.equal(manifest.assets.find((/** @type {any} */ a) => a.asset_id === 'video-sh02-t1')?.status, 'valid');

    // A second recovery must not replace the selection the person already has.
    const again = await recoverProject(root, { recoveredOrigin: 'agent-code', now: NOW });
    assert.deepEqual(again.recordedAssets, []);
    const after = await readManifest(root);
    assert.equal(after.shots.find((/** @type {any} */ s) => s.shot_id === 'sh02')?.selected_take, 'video-sh02-t1');

    // The asset is already valid, but the selection was cleared. Recovery must select it
    // again without recording a second copy.
    await updateManifest(root, (draft) => {
      const target = draft.shots.find((/** @type {any} */ s) => s.shot_id === 'sh02');
      target.selected_take = null;
    }, { now: NOW });
    let rerecorded = false;
    const repaired = await recoverProject(root, {
      recoveredOrigin: 'agent-code',
      now: NOW,
      record: async () => { rerecorded = true; return { asset: { status: 'invalid' } }; },
    });
    assert.equal(rerecorded, false);
    assert.equal(repaired.recordedAssets.includes('video-sh02-t1'), true);
    const repairedManifest = await readManifest(root);
    assert.equal(repairedManifest.shots.find((/** @type {any} */ s) => s.shot_id === 'sh02')?.selected_take, 'video-sh02-t1');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('named reuse, exact beat totals, a raised approval cap, and a malformed plan', async () => {
  const named = planRoutes([{
    shot_id: 'sh01',
    asset: { asset_id: 'video-a', kind: 'video', status: 'valid' },
    existingAsset: { asset_id: 'video-b', kind: 'video', status: 'valid' },
    override: { route: 'reuse', asset_id: 'video-b' },
  }], { budgetCents: 0 });
  assert.equal(named.routes[0].reason, 'manual-reuse-override');
  assert.equal(named.routes[0].asset_id, 'video-b');

  const zero = planRoutes([{ shot_id: 'sh01', componentId: 'title-reveal', duration_sec: 0 }], { budgetCents: 0 });
  assert.equal(zero.routes[0].reason, 'invalid-motion-params');

  const oddVersion = validateComponentParams({ id: 'title-reveal', version: { toString: null } });
  assert.equal(oddVersion.errors.some((e) => e.code === 'invalid_version_constraint'), true);

  const counted = createRegistryAdapter({
    components: [{
      id: 'counter', category: 'data', duration: 2, description: 'Count', version: '1.0.0',
      engine: 'motion', editable: true, aspectRatios: ['16:9'], access: 'free',
      props: { count: 1, title: 'n' },
    }],
    normalizeScene: (s) => ({ ...s, version: '1.0.0', props: { count: 1, title: 'n', ...s.props } }),
  });
  assert.equal(validateComponentParams({ id: 'counter', props: { count: 3 } }, { adapter: counted }).ok, true);

  const short = await runAgentWorkflow('A 3 second spot', {
    dryRun: true, product: 'Acme', durationSec: 3, aspectRatio: '16:9', now: NOW,
  });
  assert.equal(short.script.totalDurationSec, 3);

  const shots = [{ shot_id: 'sh02', requiresGenerative: true, estimatedCents: 120, duration_sec: 2, generation_prompt: 'steam', aspect_ratio: '16:9', provider: 'fal', model: 'seedance-2.0', resolution: '1080p' }];
  const bare = planRoutes(shots, { budgetCents: 200 });
  const blocked = planRoutes(shots, {
    budgetCents: 200,
    approval: { state: 'approved', planHash: bare.planHash, maxBudgetCents: 100 },
  });
  assert.equal(blocked.routes[0].reason, 'approval-budget-exceeded');
  const raised = confirmed(createPlanApproval(blocked, { maxBudgetCents: 120, approvedAt: NOW }));
  assert.equal(verifyPlanApproval(blocked, raised, null).ok, true);

  const malformed = await preparePaidPlan('not-a-project', { routes: [null] }, { dryRun: true });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.approvalCheck.code, 'invalid_plan');
  assert.deepEqual(malformed.actions, []);

  const root = await mkdtemp(join(tmpdir(), 'framino-drift-test-'));
  try {
    await makeApprovedPaidProject(root);
    const drifted = planRoutes(shots, { budgetCents: 200 });
    const approval = confirmed(createPlanApproval(drifted, { maxBudgetCents: 200, approvedAt: NOW }));
    const approved = planRoutes(shots, { budgetCents: 200, approval });
    await assert.rejects(
      () => executePaidShot(root, {
        plan: approved, approval, shot_id: 'sh02', provider: 'fal', model: 'seedance-2.0', now: NOW,
        executor: async () => ({ ok: true }),
      }),
      /differs from the approved route/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/* -------------------------------------------------------------------------- */
/* 4. Structured 11-Stage Agent Workflow                                      */
/* -------------------------------------------------------------------------- */

test('11-stage Agent workflow supports dry-run, 16:9 and 9:16 local assembly with screenshot, manifest validation, overwrite refusal, and edit status detection', async () => {
  const work = await mkdtemp(join(tmpdir(), 'framino-workflow-test-'));
  try {
    assert.equal(WORKFLOW_STAGES.length, 11);
    const pngPath = join(work, 'product.png');
    await makeTestPng(pngPath);

    // 4a. Dry-run produces all 11 stages without writing to disk
    const dryDir = join(work, 'dry-project');
    const dry = await runAgentWorkflow('Create a 30s 16:9 launch video for PulseGrid targeting engineering leads', {
      targetDir: dryDir,
      dryRun: true,
      product: 'PulseGrid',
      accentColor: '#2F6F4E',
      screenshot: pngPath,
      verifiedMetric: { value: 42, unit: '%', title: 'Faster incident triage.', subtitle: 'Measured in Q3.' },
      now: NOW,
    });
    assert.equal(dry.ok, true);
    assert.equal(dry.dryRun, true);
    assert.equal(dry.stagesCompleted.length, 8);
    assert.equal(dry.routePlan.summary.zeroPaidApiReady, true);
    assert.equal(dry.budgetEstimate.reservedCents, 0);
    assert.equal(existsSync(dryDir), false);

    // 4b. Real 16:9 local assembly with screenshot
    const out169 = join(work, 'pulsegrid-16x9');
    const built = await runAgentWorkflow('Create a 30s 16:9 launch video for PulseGrid targeting engineering leads', {
      targetDir: out169,
      dryRun: false,
      product: 'PulseGrid',
      accentColor: '#2F6F4E',
      screenshot: pngPath,
      verifiedMetric: { value: 42, unit: '%', title: 'Faster incident triage.', subtitle: 'Measured in Q3.' },
      now: NOW,
    });
    assert.equal(built.ok, true);
    assert.equal(built.dryRun, false);
    assert.equal(built.stagesCompleted.length, 9);
    assert.deepEqual(built.nextStages, ['studio', 'export']);
    assert.equal(built.script.totalDurationSec, 30);
    assert.equal(existsSync(join(out169, 'film.html')), true);
    assert.equal(existsSync(join(out169, 'assets', 'product.png')), true);
    assert.equal(existsSync(join(out169, 'production', 'manifest.json')), true);
    assert.equal(existsSync(join(out169, 'production', 'script.md')), true);
    assert.equal(existsSync(join(out169, 'production', 'storyboard.md')), true);
    assert.equal(existsSync(join(out169, 'production', 'route-plan.json')), true);
    assert.equal(existsSync(join(out169, 'production', 'launch-plan.json')), true);

    // Manifest validates cleanly against Phase 2 contract
    const manifest = await readManifest(out169);
    assert.deepEqual(problemsIn(manifest), []);
    assert.equal(manifest.shots.length, 6);
    assert.equal(manifest.assets.every((a) => a.origin === 'agent-code' && a.status === 'valid'), true);

    // film.html parses via native film-doc.mjs, carries data-framino-motion + data-framino-test, and round-trips identically
    const { value, text } = await readFilmAt(out169);
    assert.deepEqual(value.stage, { w: 1920, h: 1080 });
    assert.equal(filmHtml(value, text), text);
    const videoTrack = value.tracks.find((t) => t.attrs?.['data-framino-track'] === 'video');
    assert.ok(videoTrack, 'expected video track in assembled film.html');
    const videoClips = videoTrack.clips;
    assert.equal(videoClips.length, 6);
    assert.equal(videoClips.every((c) => c.attrs['data-shot-id'] && c.attrs['data-framino-motion'] && c.attrs['data-framino-test'] === 'true'), true);
    assert.equal(existsSync(join(out169, 'captions', 'film.vtt')), true);

    // Refuses overwriting existing directory (EEXIST)
    await assert.rejects(
      () => runAgentWorkflow('Create a launch video for PulseGrid', { targetDir: out169, dryRun: false, product: 'PulseGrid' }),
      { code: 'EEXIST' },
    );

    // inspectProjectStatus reports clean state and separates real vs test assets
    const statusBefore = await inspectProjectStatus(out169);
    assert.equal(statusBefore.ok, true);
    assert.equal(statusBefore.film.edited, false);
    assert.equal(statusBefore.assets.realValidCount, 0);
    assert.equal(statusBefore.assets.testValidCount, 6);
    assert.equal(statusBefore.needsRecovery, false);

    // Modifying film.html is detected by inspectProjectStatus
    const editedFilm = text.replace('at="4"', 'at="4.1"');
    assert.notEqual(editedFilm, text);
    await writeFile(join(out169, 'film.html'), editedFilm, 'utf8');
    const statusAfter = await inspectProjectStatus(out169);
    assert.equal(statusAfter.film.edited, true);

    // 4c. Real 9:16 vertical assembly
    const out916 = join(work, 'pulsegrid-9x16');
    const builtVertical = await runAgentWorkflow('Create a 30s 9:16 TikTok launch video for PulseGrid', {
      targetDir: out916,
      dryRun: false,
      product: 'PulseGrid',
      aspectRatio: '9:16',
      now: NOW,
    });
    assert.equal(builtVertical.ok, true);
    const verticalFilm = await readFilmAt(out916);
    assert.deepEqual(verticalFilm.value.stage, { w: 1080, h: 1920 });

    // A motion shot whose parameters fail routing is a workflow failure, not an ok plan.
    const unsafe = await runAgentWorkflow('Create a 30s launch video for PulseGrid', {
      dryRun: true,
      product: 'PulseGrid',
      customBeats: [
        { title: 'Opening', componentId: 'cta-card', duration_sec: 5, props: { background: 'url(evil)' } },
      ],
      now: NOW,
    });
    assert.equal(unsafe.ok, false);
    assert.equal(unsafe.parameterErrors.length, 1);
    assert.equal(unsafe.parameterErrors[0].shot_id, 'sh01');

    // A reused file is copied into the project and validated before it is called valid.
    const reusedClip = join(work, 'library', 'intro.mp4');
    await makeTestClip(reusedClip, 2);
    const reusedOut = join(work, 'reused-film');
    const reused = await runAgentWorkflow('Create a 30s launch video for PulseGrid', {
      targetDir: reusedOut,
      dryRun: false,
      product: 'PulseGrid',
      customBeats: [
        { title: 'Opening', duration_sec: 2, existingAsset: { asset_id: 'video-sh01-t1', kind: 'video', status: 'valid', path: reusedClip, origin: 'local' } },
      ],
      now: NOW,
    });
    assert.equal(reused.ok, true);
    const reusedManifest = await readManifest(reusedOut);
    const reusedAsset = reusedManifest.assets.find((/** @type {any} */ a) => a.shot_id === 'sh01');
    assert.equal(reusedAsset.status, 'valid');
    assert.equal(reusedAsset.path.startsWith('assets/video/'), true);
    assert.equal(existsSync(join(reusedOut, reusedAsset.path)), true);
    assert.equal(existsSync(reusedClip), true);

    // A reused file that does not decode never enters the manifest.
    const garbage = join(work, 'library', 'garbage.mp4');
    await writeFile(garbage, 'not a video', 'utf8');
    await assert.rejects(
      () => runAgentWorkflow('Create a 30s launch video for PulseGrid', {
        targetDir: join(work, 'garbage-film'),
        dryRun: false,
        product: 'PulseGrid',
        customBeats: [
          { title: 'Opening', duration_sec: 2, existingAsset: { asset_id: 'video-sh01-t1', kind: 'video', status: 'valid', path: garbage, origin: 'local' } },
        ],
        now: NOW,
      }),
      /failed validation/,
    );

    // A reuse route with no source path must not assemble as a successful project.
    const missingPathOut = join(work, 'nopath-film');
    await assert.rejects(
      () => runAgentWorkflow('Create a 30s launch video for PulseGrid', {
        targetDir: missingPathOut,
        dryRun: false,
        product: 'PulseGrid',
        customBeats: [
          { title: 'Opening', duration_sec: 2, existingAsset: { asset_id: 'video-sh01-t1', kind: 'video', status: 'valid', origin: 'local' } },
        ],
        now: NOW,
      }),
      /no source path/,
    );
    assert.equal(existsSync(missingPathOut), false);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

/* -------------------------------------------------------------------------- */
/* 5. CLI Integration (`launch.mjs` main() & subprocess)                      */
/* -------------------------------------------------------------------------- */

test('launch.mjs CLI exposes components, validate, skills, workflow, storyboard, budget, plan, create, status, recover, and prepare-paid', async () => {
  /** @type {(args: string[]) => Promise<any>} */
  const runCli = (args) => launchCli(args);
  const work = await mkdtemp(join(tmpdir(), 'framino-cli-test-'));
  try {
    // Direct main() checks
    const comps = await runCli(['components', 'list', '--ratio', '16:9']);
    assert.equal(comps.ok, true);
    assert.equal(comps.components.length, 5);

    const compSearch = await runCli(['components', 'search', 'metric']);
    assert.equal(compSearch.results[0].id, 'metric-count');

    // Validate valid & invalid scene specs
    const validSpecPath = join(work, 'valid-spec.json');
    await writeFile(validSpecPath, JSON.stringify({ id: 'title-reveal', duration: 5, aspectRatio: '16:9', props: { title: 'Hello' } }), 'utf8');
    const valOk = await runCli(['validate', validSpecPath, '--version', '^0.1.0']);
    assert.equal(valOk.ok, true);

    const badSpecPath = join(work, 'bad-spec.json');
    await writeFile(badSpecPath, JSON.stringify({ id: 'title-reveal', duration: 0, aspectRatio: '1:1' }), 'utf8');
    const valBad = await runCli(['validate', badSpecPath]);
    assert.equal(valBad.ok, false);
    assert.equal(valBad.invalidCount, 1);

    // Skills CLI: list, search, install, verify, update
    const mine = join(work, 'mine');
    const sk1 = join(work, 'sk-v1');
    const sk2 = join(work, 'sk-v2');
    await makeTestSkill(sk1, { name: 'cli-skill', version: '1.0.0', description: 'CLI test skill' });
    await makeTestSkill(sk2, { name: 'cli-skill', version: '1.1.0', description: 'CLI test skill v1.1' });

    const skList = await runCli(['skills', 'list', '--source', 'bundled', '--mine', mine]);
    assert.equal(skList.ok, true);
    assert.equal(skList.skills.some((/** @type {any} */ s) => s.uid === 'framino/framino-launch'), true);

    const skSearch = await runCli(['skills', 'search', 'launch', '--mine', mine, '--include-components']);
    assert.equal(skSearch.ok, true);
    assert.equal(skSearch.count >= 1, true);
    assert.equal(Array.isArray(skSearch.components), true);

    const skInstall = await runCli(['skills', 'install', sk1, '--version', '^1.0.0', '--mine', mine]);
    assert.equal(skInstall.ok, true);
    const skVerify = await runCli(['skills', 'verify', '--mine', mine]);
    assert.equal(skVerify.ok, true);
    assert.equal(skVerify.checked, 1);
    const skUpdate = await runCli(['skills', 'update', skInstall.skills[0].uid, '--from', sk2, '--mine', mine]);
    assert.equal(skUpdate.status, 'updated');

    // Storyboard markdown output
    const md = await runCli(['storyboard', 'Create a 30s launch video for NovaKit', '--product', 'NovaKit', '--format', 'markdown']);
    assert.equal(typeof md, 'string');
    assert.match(md, /NovaKit/);
    assert.match(md, /^# .+Storyboard/im);

    // Markdown must not hide a failed workflow behind exit code 0.
    const failedSpec = join(work, 'failed-storyboard.json');
    await writeFile(failedSpec, JSON.stringify({
      idea: 'Create a 30s launch video for NovaKit',
      product: 'NovaKit',
      beats: [{ title: 'Opening', componentId: 'cta-card', duration_sec: 5, props: { background: 'url(evil)' } }],
    }), 'utf8');
    await assert.rejects(
      () => execFileAsync(process.execPath, [
        LAUNCH_BIN, 'storyboard', '--spec', failedSpec, '--product', 'NovaKit', '--format', 'markdown',
      ]),
      (/** @type {any} */ err) => err.code === 1 && /Storyboard/.test(String(err.stderr)),
    );

    // Budget & plan commands
    const shotsFile = join(work, 'shots.json');
    await writeFile(shotsFile, JSON.stringify([
      { shot_id: 'sh01', componentId: 'title-reveal' },
      { shot_id: 'sh02', requiresGenerative: true, estimatedCents: 150 },
    ]), 'utf8');
    const budget = await runCli(['budget', shotsFile, '--budget-cents', '200']);
    assert.equal(budget.ok, true);
    assert.equal(budget.dryRun, true);
    assert.equal(budget.reservedCents, 150);
    assert.equal(budget.perShot[1].route, 'blocked');
    assert.equal(budget.perShot[1].reason, 'approval-required');

    // Regression: Windows PowerShell UTF-8 BOM JSON and { shots: [...] } wrapper work consistently in validate, budget, and plan
    const bomSpecPath = join(work, 'bom-spec.json');
    await writeFile(bomSpecPath, `\uFEFF${JSON.stringify({ id: 'title-reveal', duration: 5, aspectRatio: '16:9', props: { title: 'BOM OK' } })}`, 'utf8');
    const valBom = await runCli(['validate', bomSpecPath]);
    assert.equal(valBom.ok, true);
    assert.equal(valBom.validCount, 1);

    const wrappedShotsFile = join(work, 'wrapped-shots.json');
    await writeFile(wrappedShotsFile, `\uFEFF${JSON.stringify({
      shots: [
        { shot_id: 'sh01', componentId: 'title-reveal' },
        { shot_id: 'sh02', requiresGenerative: true, estimatedCents: 150 },
      ],
    })}`, 'utf8');
    const wrappedBudget = await runCli(['budget', wrappedShotsFile, '--budget-cents', '200', '--auto-motion']);
    const wrappedPlan = await runCli(['plan', wrappedShotsFile, '--budget-cents', '200', '--auto-motion']);
    assert.equal(wrappedBudget.ok, true);
    assert.equal(wrappedPlan.planHash, wrappedBudget.planHash);
    assert.equal(wrappedPlan.reservedCents, 150);

    // Create dry-run & full workflow subprocess test
    const projOut = join(work, 'novakit-film');
    const { stdout: wfOut } = await execFileAsync(process.execPath, [
      LAUNCH_BIN, 'workflow', 'Create a 30s launch video for NovaKit',
      '--product', 'NovaKit', '--ratio', '16:9', '--out', projOut,
    ]);
    const wfJson = JSON.parse(wfOut);
    assert.equal(wfJson.ok, true);
    assert.equal(existsSync(join(projOut, 'film.html')), true);

    // Status subprocess test
    const { stdout: statusOut } = await execFileAsync(process.execPath, [LAUNCH_BIN, 'status', projOut]);
    const statusJson = JSON.parse(statusOut);
    assert.equal(statusJson.ok, true);
    assert.equal(statusJson.shots.total, 6);

    // Recover & prepare-paid CLI commands on an approved paid project
    const paidProj = join(work, 'paid-proj');
    await makeApprovedPaidProject(paidProj);
    const paidShots = [
      { shot_id: 'sh01', componentId: 'title-reveal', duration_sec: 5 },
      paidShot('sh02'),
    ];
    const paidPlan = planRoutes(paidShots, { budgetCents: 200 });
    const approval = createPlanApproval(paidPlan, { maxBudgetCents: 200, providerConfirmation: true, sessionId: SESSION, approvedAt: NOW });
    const approvedPlan = planRoutes(paidShots, { budgetCents: 200, approval });
    const dryPlanPath = join(work, 'dry-route-plan.json');
    const planPath = join(work, 'route-plan.json');
    const approvalPath = join(work, 'approval.json');
    await writeFile(dryPlanPath, JSON.stringify(paidPlan, null, 2), 'utf8');
    await writeFile(planPath, JSON.stringify(approvedPlan, null, 2), 'utf8');
    await writeFile(approvalPath, JSON.stringify(approval, null, 2), 'utf8');

    const recCli = await runCli(['recover', paidProj, '--dry-run']);
    assert.equal(recCli.ok, true);
    // CLI prepare-paid unlocks a dry-run route-plan.json once a matching approval.json is supplied
    const prepDryCli = await runCli(['prepare-paid', paidProj, dryPlanPath, '--approval', approvalPath, '--confirm-spend', '--provider', 'fal', '--model', 'seedance-2.0']);
    assert.equal(prepDryCli.ok, true);
    assert.equal(prepDryCli.dryRun, true);
    assert.equal(prepDryCli.actions.find((/** @type {any} */ a) => a.shot_id === 'sh02')?.action, 'dispatch');
    assert.equal(prepDryCli.budget.plannedSpendCents, 120);

    const prepCli = await runCli(['prepare-paid', paidProj, planPath, '--approval', approvalPath, '--confirm-spend', '--provider', 'fal', '--model', 'seedance-2.0']);
    assert.equal(prepCli.ok, true);
    assert.equal(prepCli.dryRun, true);
    assert.equal(prepCli.actions.find((/** @type {any} */ a) => a.shot_id === 'sh02')?.action, 'dispatch');

    // Invalid --source rejects cleanly
    await assert.rejects(() => runCli(['skills', 'list', '--source', 'invalid-src']), /--source must be one of/);

    // Ledger integration sanity check
    const t = await beginCall(paidProj, {
      shot: 'sh02', take: 1, provider: 'fal', model: 'seedance-2.0',
      request: { prompt: 'steam', duration: 2, aspect_ratio: '16:9', resolution: '1080p' },
    }, { now: NOW });
    assert.equal(t.state, 'running');
    await succeedCall(paidProj, { shot: 'sh02', take: 1, provider: 'fal', model: 'seedance-2.0', receipt: { src: videoPath('sh02', 1), dur: 2, hasAudio: false } }, { now: NOW });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
