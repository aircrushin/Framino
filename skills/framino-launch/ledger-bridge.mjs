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
      .filter((/** @type {any} */ r) => isPaidCandidateRoute(r))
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
  if (requireProviderConfirmation && approval.providerConfirmation !== true) {
    return {
      ok: false,
      code: 'provider-confirmation-required',
      reason: 'Paid vendor dispatch requires explicit provider spend confirmation in the current session.',
    };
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
 * Inspect a manifest's ledger for a single shot and determine the safe checkpoint action.
 * Prevents double-charging if any take for the shot already succeeded.
 * @param {Record<string, any>} manifest
 * @param {string} shot_id
 */
export function inspectShotLedger(manifest, shot_id) {
  const tasks = (manifest.tasks ?? []).filter((/** @type {any} */ t) => t.shot_id === shot_id);
  const running = tasks.find((/** @type {any} */ t) => t.state === 'running');
  if (running) {
    const take = takeOfTask(running) ?? 1;
    return { ...planCall(manifest, shot_id, take), tasksCount: tasks.length };
  }
  const succeeded = tasks.find((/** @type {any} */ t) => t.state === 'succeeded');
  if (succeeded) {
    const take = takeOfTask(succeeded) ?? 1;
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
    return {
      ok: true,
      dryRun: true,
      resolved: wouldResolve,
      abandoned: wouldAbandon,
      resumePlan: (before.shots ?? []).map((/** @type {any} */ s) => ({
        shot_id: s.shot_id,
        ...inspectShotLedger(before, s.shot_id),
      })),
    };
  }

  const outcome = await recover(root, { validate, now });
  /** @type {string[]} */
  const recordedAssets = [];
  if (recordRecoveredAssets && typeof record === 'function') {
    const mid = await readManifest(root);
    for (const item of outcome.resolved ?? []) {
      if (item.to !== 'succeeded') continue;
      const task = (mid.tasks ?? []).find((/** @type {any} */ t) => t.task_id === item.task_id);
      if (!task) continue;
      const take = takeOfTask(task);
      if (!Number.isInteger(take)) continue;
      const existing = (mid.assets ?? []).find((/** @type {any} */ a) => a.asset_id === task.asset_id && a.status === 'valid');
      if (existing) continue;
      const shot = (mid.shots ?? []).find((/** @type {any} */ s) => s.shot_id === task.shot_id);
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
      if (recorded?.asset?.status === 'valid') {
        recordedAssets.push(recorded.asset.asset_id);
        await updateManifest(root, (m) => {
          const target = m.shots.find((/** @type {any} */ s) => s.shot_id === task.shot_id);
          if (!target) return;
          if (!Array.isArray(target.takes)) target.takes = [];
          if (!target.takes.includes(recorded.asset.asset_id)) target.takes.push(recorded.asset.asset_id);
          target.selected_take = recorded.asset.asset_id;
        }, { now });
      }
    }
  }
  const after = await readManifest(root);
  return {
    ok: true,
    dryRun: false,
    resolved: outcome.resolved,
    abandoned: outcome.abandoned,
    recordedAssets,
    resumePlan: (after.shots ?? []).map((/** @type {any} */ s) => ({
      shot_id: s.shot_id,
      ...inspectShotLedger(after, s.shot_id),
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
export async function preparePaidPlan(root, plan, {
  approval = null,
  provider = 'unconfigured',
  model = 'unconfigured',
  resolution = '1080p',
  dryRun = true,
  validate = validateAssetFile,
  now = new Date().toISOString(),
} = {}) {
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

  // Account for already-succeeded and in-flight running paid shots so resume never exceeds budget or limits
  for (const r of plan.routes ?? []) {
    if (!isPaidCandidateRoute(r)) continue;
    const ledgerState = inspectShotLedger(manifest, r.shot_id);
    const shot = shotsById.get(r.shot_id);
    if (ledgerState.action === 'skip' || ledgerState.action === 'resolve') {
      alreadyCommittedCents += r.estimatedCents;
      if (shot?.duration_sec) generatedSeconds += shot.duration_sec;
    }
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
    const ledgerState = inspectShotLedger(manifest, r.shot_id);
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
    if (generatedSeconds + shot.duration_sec > maxGenSec) {
      actions.push({
        shot_id: r.shot_id,
        route: 'ai-video',
        action: 'blocked',
        reason: 'max-generated-seconds-exceeded',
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
    const shotProvider = r.provider ?? provider;
    const shotModel = r.model ?? model;
    const req = {
      prompt: shot.generation_prompt,
      duration: shot.duration_sec,
      aspect_ratio: shot.aspect_ratio ?? manifest.brief.aspect_ratio,
      resolution,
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
    generatedSeconds += shot.duration_sec;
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
export async function executePaidShot(root, {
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

  // Guard 2: Enforce max_takes_per_shot and budget ceiling across committed + current spend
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
  const shotsById = new Map((manifest.shots ?? []).map((/** @type {any} */ s) => [s.shot_id, s]));
  for (const r of plan.routes ?? []) {
    if (r.shot_id === shot_id) continue;
    const otherState = inspectShotLedger(manifest, r.shot_id);
    if (isPaidCandidateRoute(r) && (otherState.action === 'skip' || otherState.action === 'resolve')) {
      spentCents += r.estimatedCents;
      const otherShot = shotsById.get(r.shot_id);
      if (otherShot?.duration_sec) generatedSeconds += otherShot.duration_sec;
    }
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
  if (generatedSeconds + shot.duration_sec > maxGenSec) {
    throw new ManifestError({
      code: 'invalid_request',
      message: `Executing ${shot_id} (${shot.duration_sec}s) would exceed brief.limits.max_generated_seconds (${maxGenSec}s)`,
      retryable: false,
    });
  }

  // Guard 3: Build canonical request and write `running` task atomically BEFORE calling provider
  const req = {
    prompt: request?.prompt ?? shot.generation_prompt,
    duration: request?.duration ?? shot.duration_sec,
    aspect_ratio: request?.aspect_ratio ?? shot.aspect_ratio ?? manifest.brief.aspect_ratio,
    resolution: request?.resolution ?? resolution,
    first_frame_sha256: request?.first_frame_sha256 ?? null,
    last_frame_sha256: request?.last_frame_sha256 ?? null,
    reference_sha256s: request?.reference_sha256s ?? [],
  };
  const cliArgs = buildOpenfilmGetVideoArgs({ shot_id, take, provider, model, request: req });
  const task = await beginCall(root, { shot: shot_id, take, provider, model, request: req }, { now });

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
      chargedCents: 0,
    };
  }

  // Validate landed media on disk before marking task succeeded
  const landedPath = outcome.receipt?.src ?? videoPath(shot_id, take);
  const validation = await validate(landedPath, { root, kind: 'video', duration: shot.duration_sec });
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
      chargedCents: 0,
    };
  }

  const actualProvider = outcome.provider ?? provider;
  const actualModel = outcome.model ?? model;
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
    }, { duration: shot.duration_sec, now });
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
    chargedCents: route.estimatedCents,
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
