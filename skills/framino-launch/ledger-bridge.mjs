// @ts-check
/**
 * Framino 2.0 Scene Router <-> Phase 2 Generation Ledger Bridge.
 *
 * Connects route plans (`router.mjs`) to the authoritative Phase 2 generation
 * ledger (`skills/framino-production/ledger.mjs`), Production Manifest
 * (`packages/framino-production/src/manifest.mjs`), and Asset Pipeline
 * (`packages/framino-production/src/assets.mjs`).
 *
 * Guarantees:
 *   - Every paid call is bound to an exact planHash, actual cost estimate,
 *     budget ceiling, manifest script/storyboard approvals, and explicit
 *     provider confirmation.
 *   - Never passes `--yes` or `--force`.
 *   - Never fabricates vendor calls or fake receipts.
 *   - Reuses `recover()`, `planCall()`, `beginCall()`, `succeedCall()`,
 *     `failCall()`, and `nextTake()` for crash recovery, checkpoint resume,
 *     idempotency, and double-charge prevention.
 */
import {
  ERROR_CODES,
  ManifestError,
  readManifest,
  requestKey,
  updateManifest,
  videoPath,
} from '../../packages/framino-production/src/manifest.mjs';
import {
  record as recordAssetFile,
  validate as validateAssetFile,
} from '../../packages/framino-production/src/assets.mjs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, posix, resolve } from 'node:path';
import { computePlanHash } from './router.mjs';
import {
  assertApproved,
  beginCall,
  failCall,
  nextTake,
  outName,
  planCall,
  recover,
  succeedCall,
  takeOfTask,
} from '../framino-production/ledger.mjs';

const money = (/** @type {unknown} */ n) => Number.isSafeInteger(n) && /** @type {number} */ (n) >= 0;
const isRecord = (/** @type {unknown} */ x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Whole seconds `openfilm get video --duration` accepts (get.mjs: integer, 2 to 30). */
const MIN_PROVIDER_DURATION_SEC = 2;
const MAX_PROVIDER_DURATION_SEC = 30;

/** A generation length the provider CLI will accept, or null. */
const providerDuration = (/** @type {unknown} */ seconds) => (
  typeof seconds === 'number'
  && Number.isInteger(seconds)
  && seconds >= MIN_PROVIDER_DURATION_SEC
  && seconds <= MAX_PROVIDER_DURATION_SEC
    ? seconds
    : null
);

/**
 * Why a paid shot cannot be dispatched, or null when its generation length is legal.
 * The timeline length may be trimmed from a longer generated clip, but only when the
 * route names that generated length so the estimate and the approval cover it.
 * @param {any} shot @param {any} route
 */
/** The length the approved route named. A missing pin is not filled from the live manifest. */
function pinnedDuration(route) {
  return isRecord(route) ? route.duration : undefined;
}

/**
 * Spend confirmation for this process only. A saved approval cannot carry it, and two
 * processes that share FRAMINO_SESSION_ID do not share it either.
 * @type {Set<string>}
 */
const spendGrants = new Set();

/** @param {string} planHash */
export function confirmSpend(planHash) {
  if (typeof planHash !== 'string' || !planHash) throw new TypeError('confirmSpend needs the plan hash');
  spendGrants.add(planHash);
}

function providerDurationProblem(shot, route) {
  const requested = pinnedDuration(route);
  if (providerDuration(requested) !== null) return null;
  return `Shot ${shot?.shot_id ?? '?'} asks for ${String(requested)}s, but openfilm get video takes a whole number`
    + ` from ${MIN_PROVIDER_DURATION_SEC} to ${MAX_PROVIDER_DURATION_SEC}. To generate a longer clip and trim it,`
    + ' set the route duration to that generated length so the estimate and approval cover it.';
}

/**
 * The id of the session a spend confirmation belongs to. A fresh process is a fresh
 * session, so a confirmation saved to disk never authorizes the next run. Tests pin it
 * through FRAMINO_SESSION_ID; a person confirms with `--confirm-spend` in the live run.
 */
export function currentSessionId() {
  return process.env.FRAMINO_SESSION_ID || `pid:${process.pid}`;
}

/**
 * Paid dispatch for one project runs one at a time. `beginCall` guards a second take with
 * an optimistic `updated_at` check, but two writers that stamp the same timestamp both
 * pass it, so overlapping calls for one take could both reach the provider and both charge.
 * @type {Map<string, Promise<void>>}
 */
const projectLocks = new Map();

/** @template T @param {string} root @param {() => Promise<T>} fn @returns {Promise<T>} */
function withProjectLock(root, fn) {
  const previous = projectLocks.get(root) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  projectLocks.set(root, run.then(() => {}, () => {}));
  return run;
}

/** @param {unknown} pid */
function pidAlive(pid) {
  if (!Number.isInteger(pid) || /** @type {number} */ (pid) <= 0) return false;
  try {
    process.kill(/** @type {number} */ (pid), 0);
    return true;
  } catch (err) {
    return isRecord(err) && err.code === 'EPERM';
  }
}

const DISPATCH_LOCK = '.framino-dispatch.lock';
const LOCK_STALE_MS = 2000;
const LOCK_WAIT_MS = 20000;

/**
 * One paid dispatch at a time for a project, across processes. The in-process queue
 * cannot see another process, and `beginCall`'s timestamp check lets two writers that
 * stamp the same instant both pass. The lock directory is created exclusively; a holder
 * that has died is replaced only after the directory has sat untouched.
 * @param {string} root
 */
async function acquireDispatchLock(root) {
  const dir = join(resolve(root), 'production', DISPATCH_LOCK);
  const stamp = join(dir, 'owner.json');
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (Date.now() < deadline) {
    try {
      await mkdir(dir);
    } catch (err) {
      if (!isRecord(err) || err.code !== 'EEXIST') throw err;
      let ownerPid = null;
      try {
        const parsed = JSON.parse(await readFile(stamp, 'utf8'));
        ownerPid = isRecord(parsed) ? parsed.pid : null;
      } catch { ownerPid = null; }
      let born = Date.now();
      try { born = (await stat(dir)).mtimeMs; } catch { born = Date.now(); }
      if (!pidAlive(ownerPid) && Date.now() - born > LOCK_STALE_MS) {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
        continue;
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 40));
      continue;
    }
    try {
      await writeFile(stamp, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      return dir;
    } catch (err) {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  }
  throw new ManifestError({
    code: 'invalid_request',
    message: 'Timed out waiting for the project dispatch lock; another process is still dispatching',
    retryable: true,
  });
}

/** @template T @param {string} root @param {() => Promise<T>} fn @returns {Promise<T>} */
async function withDispatchLock(root, fn) {
  const dir = await acquireDispatchLock(root);
  try {
    return await fn();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Whether a route entry represents a budget-eligible paid generative shot
 * (either already marked `ai-video` or awaiting approval from a dry-run plan).
 * Hard-blocked routes (`budget-exceeded`, `estimate-required`, etc.) never qualify.
 * @param {any} r
 */
function isPaidCandidateRoute(r) {
  if (!isRecord(r) || !money(r.estimatedCents)) return false;
  if (r.route === 'ai-video') return true;
  return r.route === 'blocked'
    && r.requiresApproval === true
    && (r.reason === 'approval-required' || r.reason === 'manifest-approval-required');
}

/**
 * Reasons the router stamps onto a shot only after it has already added the shot's
 * estimate to `reservedCents`. Dispatch stays closed (`isPaidCandidateRoute`); the hash
 * and the reservation total still have to count the shot, or a corrected approval cap
 * for the same plan is rejected as a mismatch.
 */
const RESERVED_BLOCK_REASONS = new Set([
  'approval-required',
  'manifest-approval-required',
  'approval-plan-mismatch',
  'approval-budget-exceeded',
]);

function isReservedPaidRoute(r) {
  if (!isRecord(r) || !money(r.estimatedCents)) return false;
  if (r.route === 'ai-video' || r.route === 'ai-video-candidate') return true;
  return r.route === 'blocked' && r.requiresApproval === true && RESERVED_BLOCK_REASONS.has(r.reason);
}

/**
 * The fingerprint rows a plan hashes, rebuilt from the plan as loaded. Mirrors
 * `planRoutes`: approval state never enters the hash, so a plan saved before approval
 * and the same plan saved after it hash identically, while a swapped shot, route,
 * cost or prompt does not.
 * @param {any} plan
 */
function fingerprintRowsOf(plan) {
  return (plan?.routes ?? []).map((/** @type {any} */ r) => ({
    shot_id: r.shot_id,
    targetRoute: r.route === 'ai-video-candidate' || isReservedPaidRoute(r) ? 'ai-video' : r.route,
    reason: r.route === 'ai-video-candidate' || isReservedPaidRoute(r) ? 'paid-candidate' : r.reason,
    asset_id: r.asset_id ?? null,
    componentId: r.componentId ?? null,
    version: r.version ?? null,
    provider: r.provider ?? null,
    model: r.model ?? null,
    estimatedCents: r.estimatedCents,
    manualOverride: r.manualOverride,
    prompt: r.prompt ?? null,
    duration: r.duration ?? null,
    aspectRatio: r.aspectRatio ?? null,
    resolution: r.resolution ?? null,
  }));
}

/**
 * Recompute a loaded plan's hash from its own contents.
 * @param {any} plan
 * @returns {string | null}
 */
export function recomputePlanHash(plan) {
  if (!isRecord(plan) || !money(plan.budgetCents) || !money(plan.reservedCents) || !Array.isArray(plan.routes)) {
    return null;
  }
  return computePlanHash({
    version: '2.0',
    budgetCents: plan.budgetCents,
    reservedCents: plan.reservedCents,
    fingerprintRows: fingerprintRowsOf(plan),
  });
}

/**
 * Create an explicit user approval record bound to a route plan's exact `planHash`
 * and budget ceiling.
 * @param {ReturnType<typeof import('./router.mjs').planRoutes>} plan
 * @param {{
 *   approvedBy?: string,
 *   maxBudgetCents?: number,
 *   providerConfirmation?: boolean,
 *   approvedAt?: string,
 * }} [options]
 */
export function createPlanApproval(plan, {
  approvedBy = 'user',
  maxBudgetCents,
  providerConfirmation = false,
  sessionId,
  approvedAt = new Date().toISOString(),
} = {}) {
  if (!isRecord(plan) || typeof plan.planHash !== 'string' || !plan.planHash) {
    throw new TypeError('A valid route plan with planHash is required');
  }
  const cap = maxBudgetCents ?? plan.budgetCents;
  if (!money(cap)) throw new TypeError('maxBudgetCents must be a non-negative integer');
  if (cap < plan.reservedCents) {
    throw new RangeError(`Approved budget cap (${cap} cents) is below reserved plan spend (${plan.reservedCents} cents)`);
  }
  if (plan.overBudgetCents > 0) {
    throw new RangeError('Cannot approve a plan that has shots exceeding the budget ceiling');
  }
  if ((plan.routes ?? []).some((/** @type {any} */ r) => r.reason === 'estimate-required')) {
    throw new RangeError('Cannot approve a plan with missing cost estimates');
  }
  return Object.freeze({
    state: 'approved',
    planHash: plan.planHash,
    budgetCents: plan.budgetCents,
    reservedCents: plan.reservedCents,
    maxBudgetCents: cap,
    providerConfirmation: Boolean(providerConfirmation),
    ...(typeof sessionId === 'string' && sessionId ? { sessionId } : {}),
    approvedBy: String(approvedBy || 'user'),
    approvedAt,
  });
}

/**
 * Strictly verify that an approval authorizes executing paid shots for `plan`.
 * @param {any} plan
 * @param {any} approval
 * @param {Record<string, any> | null} [manifest]
 * @param {{ requireProviderConfirmation?: boolean }} [options]
 * @returns {{ ok: boolean, code: string | null, reason: string }}
 */
export function verifyPlanApproval(plan, approval, manifest = null, { requireProviderConfirmation = true } = {}) {
  if (!isRecord(plan) || typeof plan.planHash !== 'string' || !plan.planHash) {
    return { ok: false, code: 'invalid_plan', reason: 'Route plan is missing a canonical planHash.' };
  }
  if (!money(plan.budgetCents) || !money(plan.reservedCents)) {
    return { ok: false, code: 'invalid_plan', reason: 'Route plan must include non-negative integer budgetCents and reservedCents.' };
  }
  if (!isRecord(approval) || approval.state !== 'approved') {
    return { ok: false, code: 'approval-required', reason: 'Paid generation requires explicit user approval.' };
  }
  // A plan loaded from an editable file can carry any hash string. Recompute it from
  // the plan's own routes so swapping a shot at the same price fails closed.
  const recomputed = recomputePlanHash(plan);
  if (recomputed === null || recomputed !== plan.planHash) {
    return {
      ok: false,
      code: 'approval-plan-mismatch',
      reason: 'Route plan contents do not reproduce its planHash; the plan file was edited after it was approved.',
    };
  }
  if (approval.planHash !== plan.planHash) {
    return {
      ok: false,
      code: 'approval-plan-mismatch',
      reason: `Approval planHash (${String(approval.planHash ?? 'none').slice(0, 12)}) does not match current plan (${plan.planHash.slice(0, 12)}).`,
    };
  }
  if (typeof plan.overBudgetCents === 'number' && plan.overBudgetCents > 0) {
    return {
      ok: false,
      code: 'budget-exceeded',
      reason: `Route plan has ${plan.overBudgetCents} cents over the budget ceiling.`,
    };
  }
  if (Array.isArray(plan.routes) && plan.routes.some((/** @type {any} */ r) => r?.reason === 'estimate-required')) {
    return {
      ok: false,
      code: 'estimate-required',
      reason: 'Route plan contains generative shots without an explicit cost estimate.',
    };
  }
  if (approval.reservedCents !== undefined && approval.reservedCents !== plan.reservedCents) {
    return {
      ok: false,
      code: 'approval-plan-mismatch',
      reason: `Approved reservedCents (${String(approval.reservedCents)}) does not match plan reservedCents (${plan.reservedCents}).`,
    };
  }
  if (Array.isArray(plan.routes)) {
    const candidateReservedCents = plan.routes
      .filter((/** @type {any} */ r) => isReservedPaidRoute(r))
      .reduce((/** @type {number} */ sum, /** @type {any} */ r) => sum + r.estimatedCents, 0);
    if (candidateReservedCents !== plan.reservedCents) {
      return {
        ok: false,
        code: 'approval-plan-mismatch',
        reason: `Route plan reservedCents (${plan.reservedCents}) does not match paid candidate routes total (${candidateReservedCents}); re-plan and re-approve.`,
      };
    }
  }
  if (!money(approval.maxBudgetCents) || approval.maxBudgetCents < plan.reservedCents || plan.reservedCents > plan.budgetCents) {
    return {
      ok: false,
      code: 'budget-exceeded',
      reason: `Reserved spend (${plan.reservedCents} cents) exceeds approved budget ceiling (${String(approval.maxBudgetCents)} cents).`,
    };
  }
  // Plan approval is reusable; the spend confirmation is not. A saved approval that says
  // providerConfirmation: true only proves an earlier session agreed. The grant lives in
  // this process, so sharing FRAMINO_SESSION_ID does not carry it over.
  if (requireProviderConfirmation) {
    if (approval.providerConfirmation !== true) {
      return {
        ok: false,
        code: 'provider-confirmation-required',
        reason: 'Paid vendor dispatch requires explicit provider spend confirmation in the current session.',
      };
    }
    if (!spendGrants.has(plan.planHash)) {
      return {
        ok: false,
        code: 'provider-confirmation-required',
        reason: 'Confirm the spend in this process. A session id saved in the approval file does not authorize it.',
      };
    }
  }
  if (manifest) {
    try {
      assertApproved(manifest);
    } catch (err) {
      return {
        ok: false,
        code: 'manifest-approval-required',
        reason: err instanceof Error ? err.message : 'Script and storyboard must be approved before generation.',
      };
    }
    const manifestPlanHash = typeof manifest.routing?.plan_hash === 'string' && manifest.routing.plan_hash
      ? manifest.routing.plan_hash
      : null;
    if (manifestPlanHash && manifestPlanHash !== plan.planHash) {
      return {
        ok: false,
        code: 'approval-plan-mismatch',
        reason: `Manifest routing plan_hash (${manifestPlanHash.slice(0, 12)}) does not match current plan (${plan.planHash.slice(0, 12)}); record the new plan approval before dispatching.`,
      };
    }
  }
  return { ok: true, code: null, reason: 'Approval matches exact planHash, budget ceiling, and manifest approvals.' };
}

/**
 * Build the exact `openfilm get video` CLI arguments for one shot take.
 * Never passes `--yes` or `--force`.
 * @param {{
 *   shot_id: string,
 *   take: number,
 *   provider: string,
 *   model: string,
 *   request: { prompt: string, duration: number, aspect_ratio: string, resolution?: string },
 * }} spec
 * @returns {string[]}
 */
export function buildOpenfilmGetVideoArgs({ shot_id, take, provider, model, request }) {
  if (!provider || !model) throw new TypeError('Provider and model are required to build openfilm get video arguments');
  if (!request?.prompt) throw new TypeError('A prompt is required to build openfilm get video arguments');
  if (providerDuration(request.duration) === null) {
    throw new TypeError(
      `--duration must be a whole number of seconds from ${MIN_PROVIDER_DURATION_SEC} to ${MAX_PROVIDER_DURATION_SEC}`
      + ` (openfilm get video rejects ${String(request?.duration)}); the shot's timeline length is separate from the generated length`,
    );
  }
  return [
    'get', 'video',
    '--via', String(provider),
    '--model', String(model),
    '--prompt', String(request.prompt),
    '--duration', String(request.duration),
    '--aspect-ratio', String(request.aspect_ratio),
    '--resolution', String(request.resolution ?? '1080p'),
    '--out', outName(shot_id, take),
  ];
}

/**
 * What the ledger already committed for one shot, independent of how the current plan
 * routes it. A shot that succeeded and is now routed `reuse` still consumed its
 * reservation and its generated seconds; dropping it from the count would let a later
 * plan spend the same budget and generation cap twice.
 * @param {Record<string, any>} manifest
 * @param {string} shot_id
 */
function committedForShot(manifest, shot_id) {
  const tasks = (manifest.tasks ?? []).filter((/** @type {any} */ t) => t.shot_id === shot_id);
  const committed = tasks.filter((/** @type {any} */ t) => t.state === 'succeeded' || t.state === 'running');
  let unknown = false;
  const cents = committed.reduce((/** @type {number} */ sum, /** @type {any} */ t) => {
    const reserved = manifest.reservations?.[t.task_id]?.cents;
    if (!money(reserved)) {
      unknown = true;
      return sum;
    }
    return sum + reserved;
  }, 0);
  const seconds = committed.reduce(
    (/** @type {number} */ sum, /** @type {any} */ t) => sum + (typeof t.request?.duration === 'number' ? t.request.duration : 0),
    0,
  );
  return { tasks: committed.length, cents, seconds, unknown };
}

/**
 * Inspect a manifest's ledger for a single shot and determine the safe checkpoint action.
 * Prevents double-charging if any take for the shot already succeeded.
 *
 * A task the ledger calls `succeeded` is only skippable while its clip is still on disk.
 * When recovery already found that clip missing, reporting `skip` would hide a shot that
 * needs a new take, so the result says `recover-first` instead.
 * @param {Record<string, any>} manifest
 * @param {string} shot_id
 * @param {{ missingClip?: boolean }} [options]
 */
export function inspectShotLedger(manifest, shot_id, { missingClip = false } = {}) {
  const tasks = (manifest.tasks ?? []).filter((/** @type {any} */ t) => t.shot_id === shot_id);
  const running = tasks.find((/** @type {any} */ t) => t.state === 'running');
  if (running) {
    const take = takeOfTask(running) ?? 1;
    return { ...planCall(manifest, shot_id, take), tasksCount: tasks.length };
  }
  const succeeded = tasks.find((/** @type {any} */ t) => t.state === 'succeeded');
  if (succeeded) {
    const take = takeOfTask(succeeded) ?? 1;
    if (missingClip) {
      return {
        action: 'recover-first',
        task: succeeded,
        shot: shot_id,
        take,
        reason: 'succeeded clip is missing on disk; recover it to abandoned before retrying as a new take',
        tasksCount: tasks.length,
      };
    }
    return { ...planCall(manifest, shot_id, take), tasksCount: tasks.length };
  }
  const last = tasks[tasks.length - 1] ?? null;
  if (last) {
    const take = takeOfTask(last) ?? 1;
    return { ...planCall(manifest, shot_id, take), tasksCount: tasks.length };
  }
  return { ...planCall(manifest, shot_id, nextTake(manifest, shot_id)), tasksCount: 0 };
}

/**
 * Recover crashed `running` tasks and abandoned vanished clips using Phase 2 `ledger.mjs`.
 * Supports `--dry-run` to preview what recovery would settle without mutating disk.
 * @param {string} root
 * @param {{
 *   dryRun?: boolean,
 *   validate?: Function,
 *   record?: Function,
 *   recordRecoveredAssets?: boolean,
 *   recoveredOrigin?: string | null,
 *   now?: string,
 * }} [options]
 */
export async function recoverProject(root, {
  dryRun = false,
  validate = validateAssetFile,
  record = recordAssetFile,
  recordRecoveredAssets = true,
  recoveredOrigin = null,
  now = new Date().toISOString(),
} = {}) {
  const before = await readManifest(root);
  const shots = new Map((before.shots ?? []).map((/** @type {any} */ s) => [s.shot_id, s]));

  if (dryRun) {
    /** @type {{ task_id: string, shot_id: string, wouldBecome: string, reason: string }[]} */
    const wouldResolve = [];
    /** @type {{ task_id: string, shot_id: string, wouldBecome: string, reason: string }[]} */
    const wouldAbandon = [];
    for (const task of before.tasks ?? []) {
      const take = takeOfTask(task);
      if (task.state === 'running') {
        const rel = Number.isInteger(take) ? videoPath(task.shot_id, /** @type {number} */ (take)) : task.receipt?.src ?? null;
        const v = rel
          ? await validate(rel, { root, kind: 'video', duration: shots.get(task.shot_id)?.duration_sec ?? null })
          : { status: 'invalid', invalid_reason: 'no clip path on task' };
        wouldResolve.push({
          task_id: task.task_id,
          shot_id: task.shot_id,
          wouldBecome: v.status === 'valid' ? 'succeeded' : 'failed',
          reason: v.status === 'valid' ? 'valid clip found on disk' : String(v.invalid_reason ?? 'clip missing or invalid'),
        });
      } else if (task.state === 'succeeded') {
        const rel = task.receipt?.src ?? (Number.isInteger(take) ? videoPath(task.shot_id, /** @type {number} */ (take)) : null);
        const v = rel
          ? await validate(rel, { root, kind: 'video', duration: shots.get(task.shot_id)?.duration_sec ?? null })
          : { status: 'invalid' };
        if (v.status !== 'valid') {
          wouldAbandon.push({
            task_id: task.task_id,
            shot_id: task.shot_id,
            wouldBecome: 'abandoned',
            reason: 'succeeded clip vanished or became invalid on disk',
          });
        }
      }
    }
    const missingShots = new Set(wouldAbandon.map((item) => item.shot_id));
    return {
      ok: true,
      dryRun: true,
      resolved: wouldResolve,
      abandoned: wouldAbandon,
      resumePlan: (before.shots ?? []).map((/** @type {any} */ s) => ({
        shot_id: s.shot_id,
        ...inspectShotLedger(before, s.shot_id, { missingClip: missingShots.has(s.shot_id) }),
      })),
    };
  }

  const outcome = await recover(root, { validate, now });
  /** @type {string[]} */
  const recordedAssets = [];
  if (recordRecoveredAssets && typeof record === 'function') {
    // Settle tasks that succeeded without ever being registered: a crash between
    // succeedCall and record() must not require another provider call. A shot that
    // already has a valid selected take keeps it.
    const mid = await readManifest(root);
    const pending = (mid.tasks ?? []).filter((/** @type {any} */ t) => {
      if (t.state !== 'succeeded') return false;
      const shot = (mid.shots ?? []).find((/** @type {any} */ s) => s.shot_id === t.shot_id);
      if (typeof shot?.selected_take === 'string' && shot.selected_take) {
        const selected = (mid.assets ?? []).find((/** @type {any} */ a) => a.asset_id === shot.selected_take);
        if (selected?.status === 'valid') return false;
      }
      // A valid asset with no selected take still needs the selection repaired. Skipping it
      // here left the shot unselected, and a later retry reported skipped without fixing it.
      return true;
    });
    for (const task of pending) {
      const take = takeOfTask(task);
      if (!Number.isInteger(take)) continue;
      const shot = (mid.shots ?? []).find((/** @type {any} */ s) => s.shot_id === task.shot_id);
      const already = (mid.assets ?? []).find((/** @type {any} */ a) => a.asset_id === task.asset_id && a.status === 'valid');
      if (already) {
        recordedAssets.push(already.asset_id);
        await updateManifest(root, (m) => {
          const target = m.shots.find((/** @type {any} */ s) => s.shot_id === task.shot_id);
          if (!target) return;
          const selected = (m.assets ?? []).find((/** @type {any} */ a) => a.asset_id === target.selected_take);
          if (selected?.status === 'valid') return;
          if (!Array.isArray(target.takes)) target.takes = [];
          if (!target.takes.includes(already.asset_id)) target.takes.push(already.asset_id);
          target.selected_take = already.asset_id;
        }, { now });
        continue;
      }
      const src = task.receipt?.src ?? videoPath(task.shot_id, /** @type {number} */ (take));
      const origin = recoveredOrigin ?? (task.provider === 'openfilm-service' ? 'openfilm-service' : `provider:${task.provider}`);
      const recorded = await record(root, {
        kind: 'video',
        shot_id: task.shot_id,
        take,
        path: src,
        origin,
        provider: task.provider,
        model: task.model,
        task_id: task.task_id,
      }, { duration: shot?.duration_sec ?? null, now });
      if (recorded?.asset?.status !== 'valid') continue;
      recordedAssets.push(recorded.asset.asset_id);
      await updateManifest(root, (m) => {
        const target = m.shots.find((/** @type {any} */ s) => s.shot_id === task.shot_id);
        if (!target) return;
        const selected = (m.assets ?? []).find((/** @type {any} */ a) => a.asset_id === target.selected_take);
        if (selected?.status === 'valid') return;
        if (!Array.isArray(target.takes)) target.takes = [];
        if (!target.takes.includes(recorded.asset.asset_id)) target.takes.push(recorded.asset.asset_id);
        target.selected_take = recorded.asset.asset_id;
      }, { now });
    }
  }
  const after = await readManifest(root);
  const abandonedShots = new Set((outcome.abandoned ?? []).map((/** @type {any} */ item) => {
    const task = (after.tasks ?? []).find((/** @type {any} */ t) => t.task_id === item.task_id);
    return task?.shot_id ?? null;
  }));
  return {
    ok: true,
    dryRun: false,
    resolved: outcome.resolved,
    abandoned: outcome.abandoned,
    recordedAssets,
    resumePlan: (after.shots ?? []).map((/** @type {any} */ s) => ({
      shot_id: s.shot_id,
      ...inspectShotLedger(after, s.shot_id, { missingClip: abandonedShots.has(s.shot_id) }),
    })),
  };
}

/**
 * Prepare a checkpointed, budget-verified paid generation plan against a project's
 * Production Manifest and Generation Ledger.
 * @param {string} root
 * @param {ReturnType<typeof import('./router.mjs').planRoutes>} plan
 * @param {{
 *   approval?: Record<string, any> | null,
 *   provider?: string,
 *   model?: string,
 *   resolution?: string,
 *   dryRun?: boolean,
 *   validate?: Function,
 *   now?: string,
 * }} [options]
 */
/** @param {any} plan */
function planShapeError(plan) {
  if (!isRecord(plan) || !Array.isArray(plan.routes)) return 'Route plan needs a routes array.';
  if (plan.routes.some((/** @type {any} */ r) => !isRecord(r) || typeof r.shot_id !== 'string' || !r.shot_id)) {
    return 'Every route must be an object with a shot_id.';
  }
  return null;
}

/**
 * The prompt and aspect the approved route pinned. A route that pinned nothing is refused:
 * filling the request from the live manifest would let an edit after approval change the
 * call without changing the hash.
 * @param {any} shot @param {any} route
 */
function approvedMedia(shot, route) {
  const prompt = typeof route?.prompt === 'string' && route.prompt ? route.prompt : null;
  if (!prompt) {
    return { ok: false, message: `Shot ${shot?.shot_id ?? '?'} has no prompt on the approved route; re-plan so the approval covers it.` };
  }
  const manifestPrompt = typeof shot?.generation_prompt === 'string' ? shot.generation_prompt : '';
  if (manifestPrompt && manifestPrompt !== prompt) {
    return {
      ok: false,
      message: `Shot ${shot.shot_id} prompt in the manifest differs from the approved route; re-plan and re-approve it.`,
    };
  }
  const aspect = typeof route?.aspectRatio === 'string' && route.aspectRatio ? route.aspectRatio : null;
  if (!aspect) {
    return { ok: false, message: `Shot ${shot?.shot_id ?? '?'} has no aspect ratio on the approved route; re-plan so the approval covers it.` };
  }
  if (shot?.aspect_ratio && shot.aspect_ratio !== aspect) {
    return {
      ok: false,
      message: `Shot ${shot.shot_id} aspect ratio in the manifest differs from the approved route; re-plan and re-approve it.`,
    };
  }
  return { ok: true, prompt, aspect_ratio: aspect };
}

/** Provider, model, and resolution the approved route named. Caller values may only repeat them. */
function approvedService(route, provider, model, resolution) {
  if (typeof route?.provider !== 'string' || !route.provider || typeof route?.model !== 'string' || !route.model) {
    return { ok: false, message: `Shot ${route?.shot_id ?? '?'} has no provider and model on the approved route; re-plan so the approval covers them.` };
  }
  if (typeof route?.resolution !== 'string' || !route.resolution) {
    return { ok: false, message: `Shot ${route?.shot_id ?? '?'} has no resolution on the approved route; re-plan so the approval covers it.` };
  }
  if ((provider && provider !== route.provider) || (model && model !== route.model) || (resolution && resolution !== route.resolution)) {
    return {
      ok: false,
      message: `Shot ${route.shot_id} would use a provider, model, or resolution the approved route did not name; re-plan and re-approve it.`,
    };
  }
  return { ok: true, provider: route.provider, model: route.model, resolution: route.resolution };
}

/** A charge the executor actually reported, or null when the provider's bill is unknown. @param {any} outcome */
function observedCharge(outcome) {
  return money(outcome?.chargedCents) ? outcome.chargedCents : null;
}

/** A project-relative path, compared after slash and `.` normalization. Absolute paths are refused. */
function canonicalAssetPath(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const slashed = value.trim().replace(/\\/g, '/');
  if (posix.isAbsolute(slashed)) return null;
  const norm = posix.normalize(slashed);
  if (!norm || norm === '.' || norm === '..' || norm.startsWith('../') || norm.startsWith('/')) return null;
  return norm;
}

export async function preparePaidPlan(root, plan, {
  approval = null,
  provider = 'unconfigured',
  model = 'unconfigured',
  resolution = '1080p',
  dryRun = true,
  validate = validateAssetFile,
  now = new Date().toISOString(),
} = {}) {
  const shape = planShapeError(plan);
  if (shape) {
    return {
      ok: false,
      dryRun,
      planHash: isRecord(plan) && typeof plan.planHash === 'string' ? plan.planHash : null,
      approvalCheck: { ok: false, code: 'invalid_plan', reason: shape },
      recovery: { ok: false, dryRun, resolved: [], abandoned: [], resumePlan: [] },
      budget: {
        ceilingCents: 0, alreadyCommittedCents: 0, plannedSpendCents: 0, totalProjectedCents: 0, remainingCents: 0,
      },
      actions: [],
    };
  }
  const recovery = await recoverProject(root, { dryRun, validate, now });
  const manifest = await readManifest(root);
  const approvalCheck = verifyPlanApproval(plan, approval, manifest, { requireProviderConfirmation: true });
  const maxTakes = manifest.brief?.limits?.max_takes_per_shot ?? 3;
  const maxGenSec = manifest.brief?.limits?.max_generated_seconds ?? Infinity;

  const ceilingCents = money(approval?.maxBudgetCents)
    ? Math.min(plan.budgetCents, approval.maxBudgetCents)
    : plan.budgetCents;
  const shotsById = new Map((manifest.shots ?? []).map((/** @type {any} */ s) => [s.shot_id, s]));
  let alreadyCommittedCents = 0;
  let plannedSpendCents = 0;
  let generatedSeconds = 0;
  let committedCostUnknown = false;

  // Count every succeeded or in-flight task, whatever the current plan routes that shot
  // as. A clip now reused still spent its reservation and its generated seconds. A task
  // with no reservation has an unknown cost: guessing from the current route (often 0
  // once the shot is reused) would let a later shot spend past the ceiling.
  for (const shot of manifest.shots ?? []) {
    const committed = committedForShot(manifest, shot.shot_id);
    if (committed.unknown) committedCostUnknown = true;
    alreadyCommittedCents += committed.cents;
    generatedSeconds += committed.seconds;
  }

  const actions = [];
  for (const r of plan.routes ?? []) {
    if (!isPaidCandidateRoute(r)) {
      actions.push({
        shot_id: r.shot_id,
        route: r.route,
        action: r.route === 'blocked' ? 'blocked' : 'local',
        reason: r.reason,
        ...(r.requiresApproval ? { requiresApproval: true } : {}),
        ...(money(r.estimatedCents) ? { estimatedCents: r.estimatedCents } : {}),
        chargeCents: 0,
      });
      continue;
    }
    const shot = shotsById.get(r.shot_id);
    if (!shot) {
      actions.push({ shot_id: r.shot_id, route: 'ai-video', action: 'blocked', reason: 'shot-not-in-manifest', chargeCents: 0 });
      continue;
    }
    const durationProblem = providerDurationProblem(shot, r);
    if (durationProblem) {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'unsupported-duration',
        explanation: durationProblem,
        chargeCents: 0,
      });
      continue;
    }
    const ledgerState = inspectShotLedger(manifest, r.shot_id, {
      missingClip: recovery.abandoned.some((/** @type {any} */ item) => item.shot_id === r.shot_id),
    });
    if (ledgerState.action === 'recover-first') {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'succeeded-clip-missing-recover-first',
        task_id: ledgerState.task?.task_id ?? null,
        chargeCents: 0,
      });
      continue;
    }
    if (ledgerState.action === 'skip') {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'skip',
        reason: 'already-succeeded-no-double-charge',
        task_id: ledgerState.task?.task_id ?? null,
        chargeCents: 0,
      });
      continue;
    }
    if (ledgerState.action === 'resolve') {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'running-task-must-recover-first',
        task_id: ledgerState.task?.task_id ?? null,
        chargeCents: 0,
      });
      continue;
    }
    const take = ledgerState.next_take ?? nextTake(manifest, r.shot_id);
    if (take > maxTakes) {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'max-takes-exceeded',
        take,
        maxTakes,
        chargeCents: 0,
      });
      continue;
    }
    const media = approvedMedia(shot, r);
    if (!media.ok) {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'request-plan-mismatch',
        explanation: media.message,
        chargeCents: 0,
      });
      continue;
    }
    const generatedSec = providerDuration(pinnedDuration(r));
    if (generatedSeconds + generatedSec > maxGenSec) {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'max-generated-seconds-exceeded',
        chargeCents: 0,
      });
      continue;
    }
    if (committedCostUnknown) {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'committed-cost-unknown',
        explanation: 'A succeeded or running task has no reservation, so its committed cost is unknown.',
        take,
        chargeCents: 0,
      });
      continue;
    }
    if (alreadyCommittedCents + plannedSpendCents + r.estimatedCents > ceilingCents) {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'budget-exceeded',
        take,
        estimatedCents: r.estimatedCents,
        chargeCents: 0,
      });
      continue;
    }
    const service = approvedService(r, provider, model, resolution);
    if (!service.ok) {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'request-plan-mismatch',
        explanation: service.message,
        take,
        chargeCents: 0,
      });
      continue;
    }
    const shotProvider = service.provider;
    const shotModel = service.model;
    const req = {
      prompt: media.prompt,
      duration: generatedSec,
      aspect_ratio: media.aspect_ratio,
      resolution: service.resolution,
      first_frame_sha256: null,
      last_frame_sha256: null,
      reference_sha256s: [],
    };
    const key = requestKey({
      ...req,
      project_id: manifest.project_id,
      shot_id: r.shot_id,
      take,
      provider: shotProvider,
      model: shotModel,
    });
    const cliArgs = buildOpenfilmGetVideoArgs({
      shot_id: r.shot_id,
      take,
      provider: shotProvider,
      model: shotModel,
      request: req,
    });
    if (!approvalCheck.ok) {
      actions.push({
        shot_id: r.shot_id,
        route: r.route,
        action: 'blocked',
        reason: approvalCheck.code,
        requiresApproval: true,
        take,
        request_key: key,
        cliArgs,
        chargeCents: 0,
        estimatedCents: r.estimatedCents,
      });
      continue;
    }
    plannedSpendCents += r.estimatedCents;
    generatedSeconds += generatedSec;
    actions.push({
      shot_id: r.shot_id,
      route: 'ai-video',
      action: 'dispatch',
      reason: ledgerState.action === 'new-take' ? 'retry-as-new-take' : 'ready-to-dispatch',
      take,
      out: outName(r.shot_id, take),
      provider: shotProvider,
      model: shotModel,
      request: req,
      request_key: key,
      cliArgs,
      chargeCents: r.estimatedCents,
    });
  }

  return {
    ok: approvalCheck.ok && !actions.some((a) => a.action === 'blocked'),
    dryRun,
    planHash: plan.planHash,
    approvalCheck,
    recovery,
    budget: {
      ceilingCents,
      alreadyCommittedCents,
      plannedSpendCents,
      totalProjectedCents: alreadyCommittedCents + plannedSpendCents,
      remainingCents: Math.max(0, ceilingCents - alreadyCommittedCents - plannedSpendCents),
    },
    actions,
  };
}

/**
 * Execute a single paid generation shot through the authoritative Phase 2 Generation Ledger.
 *
 * Strictly enforces:
 *   - Exact `planHash` + budget ceiling + manifest script/storyboard approvals + providerConfirmation
 *   - No unresolved `running` task (must call `recoverProject` first)
 *   - Idempotent skip if a take already succeeded with a valid clip on disk (no double-charge)
 *   - New take number on retry after failed/abandoned take
 *   - Atomic `beginCall()` BEFORE calling `executor`
 *   - Disk validation via `assets.mjs` before marking `succeeded` and recording the asset
 *   - Real caller-provided `executor` only (never invents fake vendor output)
 *
 * @param {string} root
 * @param {{
 *   plan: ReturnType<typeof import('./router.mjs').planRoutes>,
 *   approval: Record<string, any> | null,
 *   shot_id: string,
 *   provider: string,
 *   model: string,
 *   resolution?: string,
 *   request?: Record<string, any>,
 *   executor: (ctx: any) => Promise<any>,
 *   validate?: Function,
 *   record?: Function,
 *   recordAsset?: boolean,
 *   now?: string,
 * }} spec
 */
/** Select an already-valid asset when a succeeded take has none. @param {string} root @param {string} shot_id @param {unknown} asset_id @param {string} now */
async function repairShotSelection(root, shot_id, asset_id, now) {
  if (typeof asset_id !== 'string' || !asset_id) return;
  await updateManifest(root, (m) => {
    const target = m.shots.find((/** @type {any} */ s) => s.shot_id === shot_id);
    if (!target) return;
    const selected = (m.assets ?? []).find((/** @type {any} */ a) => a.asset_id === target.selected_take);
    if (selected?.status === 'valid') return;
    const asset = (m.assets ?? []).find((/** @type {any} */ a) => a.asset_id === asset_id && a.status === 'valid');
    if (!asset) return;
    if (!Array.isArray(target.takes)) target.takes = [];
    if (!target.takes.includes(asset.asset_id)) target.takes.push(asset.asset_id);
    target.selected_take = asset.asset_id;
  }, { now });
}

export function executePaidShot(root, spec) {
  return withProjectLock(root, () => withDispatchLock(root, () => dispatchPaidShot(root, spec)));
}

async function dispatchPaidShot(root, {
  plan,
  approval,
  shot_id,
  provider,
  model,
  resolution = '1080p',
  request,
  executor,
  validate = validateAssetFile,
  record = recordAssetFile,
  recordAsset = true,
  now = new Date().toISOString(),
}) {
  if (typeof executor !== 'function') {
    throw new ManifestError({
      code: 'not_connected',
      message: 'No real provider executor supplied; refusing to fabricate a vendor call',
      retryable: false,
    });
  }
  const manifest = await readManifest(root);
  const approvalCheck = verifyPlanApproval(plan, approval, manifest, { requireProviderConfirmation: true });
  if (!approvalCheck.ok) {
    throw new ManifestError({
      code: 'invalid_request',
      message: `${approvalCheck.code}: ${approvalCheck.reason}`,
      retryable: false,
    });
  }
  const route = (plan.routes ?? []).find((/** @type {any} */ r) => r.shot_id === shot_id);
  if (!route) {
    throw new ManifestError({ code: 'invalid_request', message: `Shot ${shot_id} is not in the route plan`, retryable: false });
  }
  if (!isPaidCandidateRoute(route)) {
    throw new ManifestError({
      code: 'invalid_request',
      message: `Shot ${shot_id} is routed as "${route.route}" (${route.reason}), not an eligible ai-video candidate`,
      retryable: false,
    });
  }
  const shot = (manifest.shots ?? []).find((/** @type {any} */ s) => s.shot_id === shot_id);
  if (!shot) {
    throw new ManifestError({ code: 'invalid_request', message: `Shot ${shot_id} is not in manifest.shots`, retryable: false });
  }

  // Guard 1: Check existing ledger state (prevent double-charge and running-task resubmission)
  const ledgerState = inspectShotLedger(manifest, shot_id);
  if (ledgerState.action === 'resolve') {
    throw new ManifestError({
      code: 'invalid_request',
      message: `Shot ${shot_id} has a running task (${ledgerState.task?.task_id}); run recoverProject() first and never resubmit`,
      retryable: true,
    });
  }
  if (ledgerState.action === 'skip') {
    const take = takeOfTask(ledgerState.task) ?? 1;
    const rel = ledgerState.task?.receipt?.src ?? videoPath(shot_id, take);
    const check = await validate(rel, { root, kind: 'video', duration: shot.duration_sec });
    if (check.status === 'valid') {
      await repairShotSelection(root, shot_id, ledgerState.task?.asset_id, now);
      return {
        ok: true,
        status: 'skipped',
        reason: 'already-succeeded-no-double-charge',
        shot_id,
        take,
        task: ledgerState.task,
        chargedCents: 0,
      };
    }
    throw new ManifestError({
      code: 'asset_invalid',
      message: `Succeeded clip for ${shot_id} take ${take} is missing or invalid; run recoverProject() to abandon before retrying as a new take`,
      retryable: true,
    });
  }

  // Guard 2: the request is the one the approved plan named. A caller cannot swap the
  // prompt, the length, the provider or the model after approval; reference frames are
  // the only thing added here, and they are recorded on the task before the call.
  const durationProblem = providerDurationProblem(shot, route);
  if (durationProblem) {
    throw new ManifestError({ code: 'invalid_request', message: durationProblem, retryable: false });
  }
  const generatedSec = providerDuration(pinnedDuration(route));
  const service = approvedService(route, provider, model, resolution);
  if (!service.ok) {
    throw new ManifestError({ code: 'invalid_request', message: service.message, retryable: false });
  }
  const boundProvider = service.provider;
  const boundModel = service.model;
  const media = approvedMedia(shot, route);
  if (!media.ok) {
    throw new ManifestError({ code: 'invalid_request', message: media.message, retryable: false });
  }
  const bound = {
    prompt: media.prompt,
    duration: generatedSec,
    aspect_ratio: media.aspect_ratio,
    resolution: service.resolution,
  };
  const drift = (/** @type {Record<string, unknown>} */ overrides) => Object.entries(overrides)
    .filter(([, value]) => value !== undefined)
    .find(([key, value]) => bound[/** @type {keyof typeof bound} */ (key)] !== value);
  const drifted = drift({
    prompt: request?.prompt,
    duration: request?.duration,
    aspect_ratio: request?.aspect_ratio,
    resolution: request?.resolution,
  });
  if (drifted || (provider && route.provider && provider !== route.provider) || (model && route.model && model !== route.model)) {
    throw new ManifestError({
      code: 'invalid_request',
      message: `Shot ${shot_id} would run a request the approved plan did not name`
        + ` (${drifted ? drifted[0] : 'provider or model'} changed); re-plan and re-approve it`,
      retryable: false,
    });
  }
  const req = {
    ...bound,
    first_frame_sha256: request?.first_frame_sha256 ?? null,
    last_frame_sha256: request?.last_frame_sha256 ?? null,
    reference_sha256s: request?.reference_sha256s ?? [],
  };

  // Guard 3: budget and generation cap count every committed task, not only shots the
  // current plan still routes as paid. A clip now reused still spent its reservation.
  const take = ledgerState.next_take ?? nextTake(manifest, shot_id);
  const maxTakes = manifest.brief?.limits?.max_takes_per_shot ?? 3;
  if (take > maxTakes) {
    throw new ManifestError({
      code: 'invalid_request',
      message: `Shot ${shot_id} take ${take} exceeds brief.limits.max_takes_per_shot (${maxTakes})`,
      retryable: false,
    });
  }
  let spentCents = 0;
  let generatedSeconds = 0;
  for (const other of manifest.shots ?? []) {
    if (other.shot_id === shot_id) continue;
    const committed = committedForShot(manifest, other.shot_id);
    if (committed.unknown) {
      throw new ManifestError({
        code: 'invalid_request',
        message: `A committed task for ${other.shot_id} has no reservation, so its cost is unknown; refusing to dispatch until that cost is recorded`,
        retryable: false,
      });
    }
    spentCents += committed.cents;
    generatedSeconds += committed.seconds;
  }
  const ceiling = Math.min(plan.budgetCents, approval.maxBudgetCents);
  if (spentCents + route.estimatedCents > ceiling) {
    throw new ManifestError({
      code: 'balance',
      message: `Executing ${shot_id} (${route.estimatedCents} cents) would exceed budget ceiling (${spentCents}/${ceiling} cents)`,
      retryable: false,
    });
  }
  const maxGenSec = manifest.brief?.limits?.max_generated_seconds ?? Infinity;
  if (generatedSeconds + generatedSec > maxGenSec) {
    throw new ManifestError({
      code: 'invalid_request',
      message: `Executing ${shot_id} (${generatedSec}s) would exceed brief.limits.max_generated_seconds (${maxGenSec}s)`,
      retryable: false,
    });
  }

  // Guard 4: write the running task, with its reservation, before the provider. The
  // cross-process lock holds this read and write together. beginCall alone cannot:
  // two calls can both read "no task" before either write lands, and both then dispatch.
  const cliArgs = buildOpenfilmGetVideoArgs({ shot_id, take, provider: boundProvider, model: boundModel, request: req });
  const task = await beginCall(root, {
    shot: shot_id,
    take,
    provider: boundProvider,
    model: boundModel,
    request: req,
    planHash: plan.planHash,
    estimatedCents: route.estimatedCents,
  }, { now });
  await updateManifest(root, (m) => {
    if (!isRecord(m.reservations)) m.reservations = {};
    m.reservations[task.task_id] = { shot_id, take, cents: route.estimatedCents, request_key: task.request_key };
  }, { now });

  // Call caller-supplied executor. If it throws unexpectedly (simulated crash), task stays `running` for recoverProject().
  const outcome = await executor({
    root,
    shot_id,
    take,
    out: outName(shot_id, take),
    expectedPath: videoPath(shot_id, take),
    cliArgs,
    request: req,
    task,
  });

  if (!outcome || outcome.ok !== true) {
    const rawCode = outcome?.error?.code;
    const code = ERROR_CODES.includes(rawCode) ? rawCode : 'provider_error';
    const error = {
      code,
      message: String(outcome?.error?.message ?? 'Provider call failed'),
      retryable: Boolean(outcome?.error?.retryable ?? (code === 'rate_limited' || code === 'timeout' || code === 'provider_error')),
    };
    await failCall(root, { shot: shot_id, take, error }, { now });
    return {
      ok: false,
      status: 'failed',
      haltRun: code === 'balance' || code === 'not_connected',
      shot_id,
      take,
      task_id: task.task_id,
      error,
      estimatedCents: route.estimatedCents,
      chargedCents: observedCharge(outcome),
    };
  }

  // Validate the clip that belongs to THIS take. A receipt naming another take's file,
  // including a `./` or backslash spelling of it, is refused. A receipt with no src
  // still lands on the expected take file.
  const expectedPath = videoPath(shot_id, take);
  const namedSrc = outcome.receipt?.src ?? null;
  const namedPath = namedSrc === null ? null : canonicalAssetPath(namedSrc);
  if (namedSrc !== null && namedPath !== canonicalAssetPath(expectedPath)) {
    const error = {
      code: 'asset_invalid',
      message: `Receipt for ${shot_id} take ${take} names ${namedSrc}, not the reserved take file ${expectedPath}`,
      retryable: true,
    };
    await failCall(root, { shot: shot_id, take, error }, { now });
    return {
      ok: false,
      status: 'failed',
      haltRun: false,
      shot_id,
      take,
      task_id: task.task_id,
      error,
      estimatedCents: route.estimatedCents,
      chargedCents: observedCharge(outcome),
    };
  }
  const landedPath = expectedPath;
  const validation = await validate(landedPath, { root, kind: 'video', duration: generatedSec });
  if (validation.status !== 'valid') {
    const error = {
      code: 'asset_invalid',
      message: `Landed clip at ${landedPath} failed validation: ${validation.invalid_reason ?? 'unknown'}`,
      retryable: true,
    };
    await failCall(root, { shot: shot_id, take, error }, { now });
    return {
      ok: false,
      status: 'failed',
      haltRun: false,
      shot_id,
      take,
      task_id: task.task_id,
      error,
      estimatedCents: route.estimatedCents,
      chargedCents: observedCharge(outcome),
    };
  }

  const actualProvider = outcome.provider ?? boundProvider;
  const actualModel = outcome.model ?? boundModel;
  const receipt = {
    src: validation.path ?? landedPath,
    dur: outcome.receipt?.dur ?? validation.media?.duration_sec ?? null,
    hasAudio: outcome.receipt?.hasAudio ?? (validation.media?.audio_codec != null),
  };
  await succeedCall(root, { shot: shot_id, take, receipt, provider: actualProvider, model: actualModel }, { now });

  let recordedAsset = null;
  if (recordAsset && typeof record === 'function') {
    const origin = outcome.origin ?? (actualProvider === 'openfilm-service' ? 'openfilm-service' : `provider:${actualProvider}`);
    const recorded = await record(root, {
      kind: 'video',
      shot_id,
      take,
      path: receipt.src,
      origin,
      provider: actualProvider,
      model: actualModel,
      task_id: task.task_id,
    }, { duration: generatedSec, now });
    // record() keeps a broken file as an invalid entry instead of throwing. Selecting it
    // would hand the adapter a shot with nothing playable while reporting success.
    if (recorded?.asset?.status !== 'valid') {
      return {
        ok: false,
        status: 'unregistered',
        haltRun: false,
        shot_id,
        take,
        task_id: task.task_id,
        receipt,
        asset: recorded?.asset ?? null,
        error: {
          code: 'asset_invalid',
          message: `Take ${take} of ${shot_id} was generated but did not register as a valid asset`
            + ` (${recorded?.asset?.invalid_reason ?? 'unknown'}); the provider call already happened, so retry as a new take`,
          retryable: true,
        },
        estimatedCents: route.estimatedCents,
        chargedCents: observedCharge(outcome),
      };
    }
    recordedAsset = recorded.asset;
    await updateManifest(root, (m) => {
      const target = m.shots.find((/** @type {any} */ s) => s.shot_id === shot_id);
      if (!target) return;
      if (!Array.isArray(target.takes)) target.takes = [];
      if (!target.takes.includes(recordedAsset.asset_id)) target.takes.push(recordedAsset.asset_id);
      target.selected_take = recordedAsset.asset_id;
    }, { now });
  }

  return {
    ok: true,
    status: 'succeeded',
    shot_id,
    take,
    task_id: task.task_id,
    provider: actualProvider,
    model: actualModel,
    receipt,
    asset: recordedAsset,
    estimatedCents: route.estimatedCents,
    chargedCents: observedCharge(outcome),
  };
}

/**
 * Persist a plan-bound approval record and route summary into `production/manifest.json`
 * (inside schema-permitted extension fields, preserving Phase 2 manifest validity).
 * @param {string} root
 * @param {ReturnType<typeof import('./router.mjs').planRoutes>} plan
 * @param {ReturnType<typeof createPlanApproval>} approval
 * @param {{ now?: string }} [options]
 */
export async function recordPlanApprovalInManifest(root, plan, approval, { now = new Date().toISOString() } = {}) {
  const check = verifyPlanApproval(plan, approval, null, { requireProviderConfirmation: false });
  if (!check.ok) {
    throw new ManifestError({
      code: 'invalid_request',
      message: `${check.code}: ${check.reason}`,
      retryable: false,
    });
  }
  return updateManifest(root, (m) => {
    m.routing = {
      plan_hash: plan.planHash,
      budget_cents: plan.budgetCents,
      reserved_cents: plan.reservedCents,
      remaining_budget_cents: plan.remainingBudgetCents,
      approved_at: approval.approvedAt,
      approved_by: approval.approvedBy,
      max_budget_cents: approval.maxBudgetCents,
      provider_confirmation: approval.providerConfirmation,
      summary: plan.summary,
    };
  }, { now });
}
