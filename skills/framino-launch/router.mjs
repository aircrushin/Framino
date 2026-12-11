// @ts-check
/**
 * Framino 2.0 Production Scene Router.
 *
 * Backward-compatible upgrade of the Launch Kit planning router.
 *
 * Routing priority:
 *   1. Reuse existing valid visual assets (video/image, status === 'valid') -> $0
 *   2. Prefer registered code motion components for suitable shots -> $0
 *   3. Use generative video ONLY when necessary (or explicitly overridden by user)
 *      AND bound to real caller-supplied cost estimate, remaining budget, and
 *      explicit user approval tied to the exact canonical planHash.
 *
 * Safety invariants:
 *   - Never invents cost estimates (integer USD cents supplied by caller only).
 *   - Never calls any external provider or mutates the generation ledger here.
 *   - Manual overrides honor user intent for routing preference while STILL
 *     enforcing valid assets, valid motion parameters/versions, real estimates,
 *     budget ceilings, and plan-bound approval.
 */
import { createHash } from 'node:crypto';
import { canonicalJson } from '../../packages/framino-production/src/manifest.mjs';
import { defaultRegistryAdapter, validateComponentParams } from './registry.mjs';

const money = (/** @type {unknown} */ n) => Number.isSafeInteger(n) && /** @type {number} */ (n) >= 0;
const isRecord = (/** @type {unknown} */ x) => x !== null && typeof x === 'object' && !Array.isArray(x);

export const ROUTE_MODES = Object.freeze(['reuse', 'motion', 'ai-video']);

/** Keyword heuristics for deterministic offline shot classification (no LLM runtime). */
const CLASSIFICATION_RULES = [
  {
    sceneType: 'live-action',
    visualNeed: 'photoreal-footage',
    motionSuitable: false,
    generativeRecommended: true,
    suggestedComponentId: null,
    patterns: [
      /\b(live[- ]action|photoreal|photorealistic|cinematic footage|human actor|person walking|aerial drone|street scene|handheld camera|ocean waves|real[- ]world|pouring coffee|steam rising|b[- ]roll)\b/i,
    ],
  },
  {
    sceneType: 'cta',
    visualNeed: 'call-to-action',
    motionSuitable: true,
    generativeRecommended: false,
    suggestedComponentId: 'cta-card',
    patterns: [
      /\b(cta|call to action|get started|sign up|try now|download|book a demo|start free|explore|visit|join now|closing card)\b/i,
    ],
  },
  {
    sceneType: 'product-ui',
    visualNeed: 'product-showcase',
    motionSuitable: true,
    generativeRecommended: false,
    suggestedComponentId: 'product-browser-reveal',
    patterns: [
      /\b(product|ui|interface|dashboard|browser|screenshot|app screen|workflow|demo screen|editor|workspace|web app|saas)\b/i,
    ],
  },
  {
    sceneType: 'data',
    visualNeed: 'metric-highlight',
    motionSuitable: true,
    generativeRecommended: false,
    suggestedComponentId: 'metric-count',
    patterns: [
      /\b(metric|kpi|stat|stats|percent|percentage|growth|benchmark|counter|number|revenue|latency|faster|reduction|roi|users?)\b/i,
      /\d+\s*(%|x|ms|s|k|m|\+)/i,
    ],
  },
  {
    sceneType: 'branding',
    visualNeed: 'brand-identity',
    motionSuitable: true,
    generativeRecommended: false,
    suggestedComponentId: 'brand-reveal',
    patterns: [
      /\b(brand|logo|monogram|identity|introducing|meet |opening reveal|brand intro|wordmark)\b/i,
    ],
  },
  {
    sceneType: 'typography',
    visualNeed: 'editorial-headline',
    motionSuitable: true,
    generativeRecommended: false,
    suggestedComponentId: 'title-reveal',
    patterns: [
      /\b(title|headline|tagline|statement|hook|problem|solution|chapter|quote|message|caption card|kinetic type|typography)\b/i,
    ],
  },
];

const EXPLICIT_SCENE_TYPE_MAP = Object.freeze({
  branding: { visualNeed: 'brand-identity', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'brand-reveal' },
  brand: { visualNeed: 'brand-identity', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'brand-reveal' },
  typography: { visualNeed: 'editorial-headline', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'title-reveal' },
  title: { visualNeed: 'editorial-headline', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'title-reveal' },
  'product-ui': { visualNeed: 'product-showcase', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'product-browser-reveal' },
  product: { visualNeed: 'product-showcase', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'product-browser-reveal' },
  data: { visualNeed: 'metric-highlight', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'metric-count' },
  metric: { visualNeed: 'metric-highlight', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'metric-count' },
  cta: { visualNeed: 'call-to-action', motionSuitable: true, generativeRecommended: false, suggestedComponentId: 'cta-card' },
  'live-action': { visualNeed: 'photoreal-footage', motionSuitable: false, generativeRecommended: true, suggestedComponentId: null },
  'generative-live-action': { visualNeed: 'photoreal-footage', motionSuitable: false, generativeRecommended: true, suggestedComponentId: null },
  cinematic: { visualNeed: 'photoreal-footage', motionSuitable: false, generativeRecommended: true, suggestedComponentId: null },
});

/**
 * Classify a shot deterministically from its metadata and narrative description.
 * @param {Record<string, any>} shot
 * @returns {{
 *   sceneType: string,
 *   visualNeed: string,
 *   motionSuitable: boolean,
 *   generativeRecommended: boolean,
 *   suggestedComponentId: string | null,
 *   signals: string[],
 *   reason: string,
 * }}
 */
export function classifyShot(shot) {
  if (!isRecord(shot)) throw new TypeError('Expected a shot object');
  const explicitType = typeof shot.sceneType === 'string' ? shot.sceneType.trim().toLowerCase() : null;
  if (explicitType && Object.hasOwn(EXPLICIT_SCENE_TYPE_MAP, explicitType)) {
    const mapped = EXPLICIT_SCENE_TYPE_MAP[/** @type {keyof typeof EXPLICIT_SCENE_TYPE_MAP} */ (explicitType)];
    return {
      sceneType: explicitType === 'generative-live-action' ? 'live-action' : explicitType,
      ...mapped,
      signals: [`explicit:${explicitType}`],
      reason: `Classified by explicit sceneType "${explicitType}"`,
    };
  }
  if (shot.screenshot) {
    return {
      sceneType: 'product-ui',
      visualNeed: 'product-showcase',
      motionSuitable: true,
      generativeRecommended: false,
      suggestedComponentId: 'product-browser-reveal',
      signals: ['has-screenshot'],
      reason: 'Shot includes a product screenshot suitable for product-browser-reveal',
    };
  }
  if (shot.metric != null || (isRecord(shot.props) && shot.props.value !== undefined)) {
    return {
      sceneType: 'data',
      visualNeed: 'metric-highlight',
      motionSuitable: true,
      generativeRecommended: false,
      suggestedComponentId: 'metric-count',
      signals: ['has-metric-value'],
      reason: 'Shot specifies a quantitative metric suitable for metric-count',
    };
  }

  const text = [
    shot.title,
    shot.subtitle,
    shot.visual_description,
    shot.generation_prompt,
    shot.voiceover,
    shot.visualNeed,
  ].filter((s) => typeof s === 'string' && s.trim()).join(' ');

  for (const rule of CLASSIFICATION_RULES) {
    const matched = rule.patterns.filter((re) => re.test(text));
    if (matched.length > 0) {
      return {
        sceneType: rule.sceneType,
        visualNeed: rule.visualNeed,
        motionSuitable: rule.motionSuitable,
        generativeRecommended: rule.generativeRecommended,
        suggestedComponentId: rule.suggestedComponentId,
        signals: matched.map((r) => r.source),
        reason: `Matched ${rule.sceneType} visual cues in shot description`,
      };
    }
  }

  if (shot.requiresGenerative === true) {
    return {
      sceneType: 'live-action',
      visualNeed: 'generative-video',
      motionSuitable: false,
      generativeRecommended: true,
      suggestedComponentId: null,
      signals: ['requiresGenerative'],
      reason: 'Shot explicitly requests generative video footage',
    };
  }

  return {
    sceneType: 'typography',
    visualNeed: 'editorial-headline',
    motionSuitable: true,
    generativeRecommended: false,
    suggestedComponentId: 'title-reveal',
    signals: ['default-editorial'],
    reason: 'Defaulting text/editorial shot to code motion graphics (title-reveal)',
  };
}

/** Check whether an asset object is a valid reusable visual asset. */
function isValidVisualAsset(/** @type {any} */ asset) {
  return Boolean(
    asset
    && asset.status === 'valid'
    && typeof asset.asset_id === 'string'
    && asset.asset_id.length > 0
    && asset.kind !== 'audio'
    && (asset.kind === 'video' || asset.kind === 'image'),
  );
}

/**
 * Resolve a reusable valid asset for a shot from inline `shot.asset` / `shot.existingAsset`,
 * override `asset_id`, or the Production Manifest's `assets[]`.
 * @param {Record<string, any>} shot
 * @param {Record<string, any> | null} manifest
 * @param {string | null} requestedAssetId
 */
function resolveReusableAsset(shot, manifest, requestedAssetId = null) {
  // `asset` wins for an unnamed reuse. A named override looks at both inline assets
  // before the manifest, so requesting the id on `existingAsset` still finds it when
  // `asset` holds a different valid clip.
  const inlineAssets = [shot.asset, shot.existingAsset].filter((/** @type {any} */ asset) => isValidVisualAsset(asset));
  if (requestedAssetId) {
    const named = inlineAssets.find((/** @type {any} */ asset) => asset.asset_id === requestedAssetId);
    if (named) return named;
    const fromManifest = (manifest?.assets ?? []).find((/** @type {any} */ a) => a.asset_id === requestedAssetId);
    return isValidVisualAsset(fromManifest) ? fromManifest : null;
  }
  if (inlineAssets.length) return inlineAssets[0];
  if (!manifest || !Array.isArray(manifest.assets)) return null;
  if (typeof shot.selected_take === 'string' && shot.selected_take) {
    const selected = manifest.assets.find((/** @type {any} */ a) => a.asset_id === shot.selected_take);
    if (isValidVisualAsset(selected)) return selected;
  }
  if (typeof shot.asset_id === 'string' && shot.asset_id) {
    const named = manifest.assets.find((/** @type {any} */ a) => a.asset_id === shot.asset_id);
    if (isValidVisualAsset(named)) return named;
  }
  const matching = manifest.assets.filter((/** @type {any} */ a) => a.shot_id === shot.shot_id && isValidVisualAsset(a));
  if (!matching.length) return null;
  return matching.sort((/** @type {any} */ a, /** @type {any} */ b) => (b.take ?? 0) - (a.take ?? 0))[0];
}

/**
 * Normalize a per-shot manual override from inline `shot.manualRoute` / `shot.override` or `options.overrides`.
 * @param {Record<string, any>} shot
 * @param {Record<string, any> | null} overridesMap
 */
function resolveOverride(shot, overridesMap) {
  const raw = (overridesMap && Object.hasOwn(overridesMap, shot.shot_id) ? overridesMap[shot.shot_id] : undefined)
    ?? shot.override
    ?? shot.manualRoute
    ?? null;
  if (raw == null) return null;
  if (typeof raw === 'string') {
    if (!ROUTE_MODES.includes(raw)) {
      throw new TypeError(`Invalid manual route override for ${shot.shot_id}: ${raw} (expected ${ROUTE_MODES.join(' | ')})`);
    }
    return { route: raw, componentId: shot.componentId ?? null, asset_id: shot.asset_id ?? null, provider: shot.provider ?? null, model: shot.model ?? null, reason: null };
  }
  if (!isRecord(raw) || !ROUTE_MODES.includes(raw.route)) {
    throw new TypeError(`Invalid override object for ${shot.shot_id}: route must be ${ROUTE_MODES.join(' | ')}`);
  }
  return {
    route: raw.route,
    componentId: raw.componentId ?? shot.componentId ?? null,
    asset_id: raw.asset_id ?? shot.asset_id ?? null,
    provider: raw.provider ?? shot.provider ?? null,
    model: raw.model ?? shot.model ?? null,
    reason: typeof raw.reason === 'string' ? raw.reason : null,
  };
}

/**
 * Compute a deterministic SHA-256 planHash over the exact shot intents, route targets,
 * cost estimates, overrides, and budget ceiling.
 * Crucially independent of approval state so an approval created against a dry-run
 * planHash matches the exact approved plan.
 * @param {Record<string, any>} payload
 * @returns {string}
 */
export function computePlanHash(payload) {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

/** Check manifest script + storyboard approval without mutating anything. */
function manifestApprovalState(/** @type {Record<string, any> | null} */ manifest) {
  if (!manifest) return { checked: false, ok: true, missing: [] };
  /** @type {string[]} */
  const missing = [];
  for (const key of ['script', 'storyboard']) {
    if (manifest.approval?.[key]?.state !== 'approved') missing.push(key);
  }
  return { checked: true, ok: missing.length === 0, missing };
}

/**
 * Validate a motion route candidate against the registry adapter.
 * @param {string} componentId
 * @param {Record<string, any>} shot
 * @param {ReturnType<typeof import('./registry.mjs').createRegistryAdapter>} adapter
 * @param {boolean} strictMotionParams
 */
function evaluateMotionCandidate(componentId, shot, adapter, strictMotionParams) {
  if (!adapter.has(componentId)) {
    return {
      ok: false,
      reason: 'unknown-component',
      explanation: `Motion component "${componentId}" is not registered.`,
      validationErrors: [{ path: 'componentId', code: 'unknown_component', message: `Unknown motion component: ${componentId}` }],
    };
  }
  const shouldValidate = strictMotionParams
    || shot.props !== undefined
    || shot.expectedVersion !== undefined
    || shot.componentVersion !== undefined
    || shot.aspectRatio !== undefined
    || shot.aspect_ratio !== undefined
    || shot.duration !== undefined
    || shot.duration_sec !== undefined;
  if (!shouldValidate) {
    const def = adapter.component(componentId);
    return { ok: true, component: def, scene: null };
  }
  const check = validateComponentParams(
    {
      id: componentId,
      duration: shot.duration ?? shot.duration_sec,
      aspectRatio: shot.aspectRatio ?? shot.aspect_ratio,
      props: shot.props ?? {},
    },
    { adapter, expectedVersion: shot.expectedVersion ?? shot.componentVersion },
  );
  if (!check.ok) {
    const versionErr = check.errors.find((e) => e.code === 'version_mismatch');
    return {
      ok: false,
      reason: versionErr ? 'version-mismatch' : 'invalid-motion-params',
      explanation: check.errors.map((e) => `${e.path || 'scene'}: ${e.message}`).join('; '),
      validationErrors: check.errors,
    };
  }
  return { ok: true, component: check.component, scene: check.scene };
}

/**
 * Plan routes for a list of shots.
 *
 * Backward compatible with `planRoutes(shots, { budgetCents, approved })`.
 * Adds content/visual/budget routing, manual overrides, per-shot reasons & budget occupancy,
 * deterministic `planHash`, and plan-bound approval verification.
 *
 * @param {Record<string, any>[]} shots
 * @param {{
 *   budgetCents?: number,
 *   approved?: boolean,
 *   approval?: Record<string, any> | null,
 *   manifest?: Record<string, any> | null,
 *   overrides?: Record<string, any> | null,
 *   autoSelectMotion?: boolean,
 *   strictMotionParams?: boolean,
 *   adapter?: ReturnType<typeof import('./registry.mjs').createRegistryAdapter>,
 * }} [options]
 */
export function planRoutes(shots, {
  budgetCents = 0,
  approved = false,
  approval = null,
  manifest = null,
  overrides = null,
  autoSelectMotion = false,
  strictMotionParams = false,
  adapter = defaultRegistryAdapter,
} = {}) {
  if (!Array.isArray(shots) || !money(budgetCents) || typeof approved !== 'boolean') {
    throw new TypeError('Invalid route plan or budget');
  }
  if (overrides !== null && !isRecord(overrides)) {
    throw new TypeError('Expected overrides to be an object keyed by shot_id');
  }

  const seen = new Set();
  let reservedCents = 0;
  let totalEstimatedCents = 0;
  let overBudgetCents = 0;

  /**
   * First pass: determine deterministic route candidates, costs, budget reservations,
   * and canonical plan fingerprint (independent of approval state).
   */
  const staged = shots.map((shot) => {
    if (!isRecord(shot) || typeof shot.shot_id !== 'string' || !/^sh\d{2}$/.test(shot.shot_id) || seen.has(shot.shot_id)) {
      throw new Error('Expected unique shot_id values');
    }
    seen.add(shot.shot_id);
    const override = resolveOverride(shot, overrides);
    const manualOverride = override !== null;
    const classification = (autoSelectMotion || shot.sceneType != null) ? classifyShot(shot) : null;

    /** Helper for a zero-cost route result. @param {Record<string, any>} extra @returns {Record<string, any>} */
    const zeroCost = (extra) => ({
      shot_id: shot.shot_id,
      estimatedCents: 0,
      manualOverride,
      ...(manualOverride ? { requestedRoute: override.route } : {}),
      ...(classification ? { sceneType: classification.sceneType } : {}),
      budgetUsedCents: reservedCents,
      budgetRemainingCents: budgetCents - reservedCents,
      budgetSharePct: 0,
      requiresApproval: false,
      ...extra,
    });

    // 1. Handle explicit manual override first (honors user intent, never bypasses safety gates)
    if (override) {
      if (override.route === 'reuse') {
        const asset = resolveReusableAsset(shot, manifest, override.asset_id);
        if (!asset) {
          return zeroCost({
            route: 'blocked',
            reason: 'missing-valid-asset',
            explanation: override.reason ?? 'Manual reuse override requested, but no valid visual asset is available for this shot.',
          });
        }
        return zeroCost({
          route: 'reuse',
          asset_id: asset.asset_id,
          assetKind: asset.kind,
          reason: 'manual-reuse-override',
          explanation: override.reason ?? `Manual override: reusing valid ${asset.kind} asset ${asset.asset_id} at zero cost.`,
        });
      }
      if (override.route === 'motion') {
        const chosenId = override.componentId ?? classification?.suggestedComponentId ?? null;
        if (!chosenId) {
          return zeroCost({
            route: 'blocked',
            reason: 'select-motion-component',
            explanation: 'Manual motion override requested, but no motion componentId was specified or matched.',
          });
        }
        const evaluated = evaluateMotionCandidate(chosenId, shot, adapter, strictMotionParams);
        if (!evaluated.ok) {
          return zeroCost({
            route: 'blocked',
            reason: evaluated.reason,
            explanation: evaluated.explanation,
            validationErrors: evaluated.validationErrors,
          });
        }
        return zeroCost({
          route: 'motion',
          componentId: evaluated.component.id,
          version: evaluated.component.version,
          reason: 'manual-motion-override',
          explanation: override.reason ?? `Manual override: rendering with motion component ${evaluated.component.id}@${evaluated.component.version} at zero cost.`,
        });
      }
      // override.route === 'ai-video' falls through to paid gate below
    }

    // 2. Default priority 1: reuse existing valid visual asset
    if (!override) {
      const asset = resolveReusableAsset(shot, manifest);
      if (asset) {
        return zeroCost({
          route: 'reuse',
          asset_id: asset.asset_id,
          assetKind: asset.kind,
          reason: 'valid-asset-reused',
          explanation: `Reusing existing valid ${asset.kind} asset ${asset.asset_id} (priority 1: zero generation cost).`,
        });
      }

      // 3. Default priority 2: explicit registered motion component
      if (shot.componentId != null) {
        const evaluated = evaluateMotionCandidate(shot.componentId, shot, adapter, strictMotionParams);
        if (!evaluated.ok) {
          return zeroCost({
            route: 'blocked',
            reason: evaluated.reason,
            explanation: evaluated.explanation,
            validationErrors: evaluated.validationErrors,
          });
        }
        return zeroCost({
          route: 'motion',
          componentId: evaluated.component.id,
          version: evaluated.component.version,
          reason: 'motion-component-selected',
          explanation: `Using registered motion component ${evaluated.component.id}@${evaluated.component.version} (priority 2: zero generation cost).`,
        });
      }

      // 4. Optional auto-selection of motion component for suitable shots
      if (autoSelectMotion && classification?.motionSuitable && classification.suggestedComponentId && shot.requiresGenerative !== true) {
        const evaluated = evaluateMotionCandidate(classification.suggestedComponentId, shot, adapter, strictMotionParams);
        if (evaluated.ok) {
          return zeroCost({
            route: 'motion',
            componentId: evaluated.component.id,
            version: evaluated.component.version,
            reason: 'auto-motion-classified',
            explanation: `Classified as ${classification.sceneType}; selected motion component ${evaluated.component.id}@${evaluated.component.version} at zero cost.`,
          });
        }
        return zeroCost({
          route: 'blocked',
          reason: evaluated.reason,
          explanation: evaluated.explanation,
          validationErrors: evaluated.validationErrors,
        });
      }

      // 5. Neither existing asset nor motion component, and generative not requested
      if (shot.requiresGenerative !== true) {
        return zeroCost({
          route: 'blocked',
          reason: 'select-existing-asset-or-motion',
          explanation: 'No valid asset or motion component selected, and generative video was not requested.',
        });
      }
    }

    // 6. Priority 3 (or manual ai-video override): generative video — fail closed on missing estimate / budget / approval
    const provider = override?.provider ?? shot.provider ?? null;
    const model = override?.model ?? shot.model ?? null;
    if (!money(shot.estimatedCents)) {
      return {
        shot_id: shot.shot_id,
        route: 'blocked',
        reason: 'estimate-required',
        explanation: 'Generative video requires an explicit non-negative integer USD cents estimate from the caller.',
        estimatedCents: null,
        manualOverride,
        ...(manualOverride ? { requestedRoute: override.route } : {}),
        ...(classification ? { sceneType: classification.sceneType } : {}),
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
        budgetUsedCents: reservedCents,
        budgetRemainingCents: budgetCents - reservedCents,
        budgetSharePct: 0,
        requiresApproval: true,
      };
    }

    const cost = shot.estimatedCents;
    totalEstimatedCents += cost;
    const remainingBefore = budgetCents - reservedCents;

    // Budget-aware fallback to code motion when generative is explicitly marked optional
    if (cost > remainingBefore) {
      if (!manualOverride && shot.generativeOptional === true && typeof shot.fallbackComponentId === 'string') {
        const fallback = evaluateMotionCandidate(shot.fallbackComponentId, shot, adapter, strictMotionParams);
        if (fallback.ok) {
          return zeroCost({
            route: 'motion',
            componentId: fallback.component.id,
            version: fallback.component.version,
            fallbackFromGenerative: true,
            reason: 'budget-fallback-to-motion',
            explanation: `Estimated generative cost (${cost} cents) exceeds remaining budget (${remainingBefore} cents); fell back to motion component ${fallback.component.id}@${fallback.component.version}.`,
          });
        }
      }
      overBudgetCents += cost - Math.max(0, remainingBefore);
      return {
        shot_id: shot.shot_id,
        route: 'blocked',
        reason: 'budget-exceeded',
        explanation: `Estimated cost (${cost} cents) exceeds remaining budget (${remainingBefore} cents of ${budgetCents} cents ceiling).`,
        estimatedCents: cost,
        manualOverride,
        ...(manualOverride ? { requestedRoute: override.route } : {}),
        ...(classification ? { sceneType: classification.sceneType } : {}),
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
        budgetUsedCents: reservedCents,
        budgetRemainingCents: remainingBefore,
        budgetSharePct: 0,
        requiresApproval: true,
      };
    }

    reservedCents += cost;
    const budgetSharePct = budgetCents > 0 ? Math.round((cost / budgetCents) * 10000) / 100 : 0;
    return {
      shot_id: shot.shot_id,
      route: 'ai-video-candidate',
      reason: manualOverride ? 'manual-ai-video-override' : 'eligible-for-existing-ledger-and-provider-confirmation',
      explanation: manualOverride
        ? (override.reason ?? `Manual override: generative video (${cost} cents) fits remaining budget; requires plan-bound approval and provider confirmation.`)
        : `Generative video (${cost} cents) fits within budget (${reservedCents}/${budgetCents} cents reserved); requires plan-bound approval and provider confirmation.`,
      estimatedCents: cost,
      manualOverride,
      ...(manualOverride ? { requestedRoute: override.route } : {}),
      ...(classification ? { sceneType: classification.sceneType } : {}),
      ...(provider ? { provider } : {}),
      ...(model ? { model } : {}),
      budgetUsedCents: reservedCents,
      budgetRemainingCents: budgetCents - reservedCents,
      budgetSharePct,
      requiresApproval: true,
      // Kept on the route (not only inside the hash) so a plan saved to disk can be
      // rehashed by the ledger bridge. Approval state never enters them.
      prompt: shot.generation_prompt ?? shot.prompt ?? null,
      duration: shot.duration_sec ?? shot.duration ?? null,
      aspectRatio: shot.aspect_ratio ?? shot.aspectRatio ?? null,
      resolution: shot.resolution ?? '1080p',
    };
  });

  // Deterministic canonical planHash independent of approval outcome
  const fingerprintRows = staged.map((r) => ({
    shot_id: r.shot_id,
    targetRoute: r.route === 'ai-video-candidate' ? 'ai-video' : r.route,
    reason: r.route === 'ai-video-candidate' ? 'paid-candidate' : r.reason,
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
  const planHash = computePlanHash({ version: '2.0', budgetCents, reservedCents, fingerprintRows });

  // Evaluate approval binding (planHash + budget ceiling + manifest approvals)
  const manifestCheck = manifestApprovalState(manifest);
  let effectiveApproved = false;
  let approvalStatus = 'not-approved';
  let blockReason = 'approval-required';
  let blockExplanation = 'Paid generative route is blocked until explicit user approval is bound to this planHash and budget.';

  if (approval != null) {
    if (!isRecord(approval) || approval.state !== 'approved') {
      approvalStatus = 'not-approved';
      blockReason = 'approval-required';
    } else if (approval.planHash !== planHash) {
      approvalStatus = 'plan-hash-mismatch';
      blockReason = 'approval-plan-mismatch';
      blockExplanation = `Approval planHash (${String(approval.planHash ?? 'none').slice(0, 12)}) does not match current route plan (${planHash.slice(0, 12)}); re-approval required.`;
    } else if (!money(approval.maxBudgetCents) || approval.maxBudgetCents < reservedCents) {
      approvalStatus = 'approval-budget-exceeded';
      blockReason = 'approval-budget-exceeded';
      blockExplanation = `Reserved spend (${reservedCents} cents) exceeds approved budget cap (${String(approval.maxBudgetCents)} cents).`;
    } else if (!manifestCheck.ok) {
      approvalStatus = 'manifest-approval-required';
      blockReason = 'manifest-approval-required';
      blockExplanation = `Manifest approval missing for: ${manifestCheck.missing.join(', ')}.`;
    } else {
      effectiveApproved = true;
      approvalStatus = approval.providerConfirmation ? 'approved-with-provider-confirmation' : 'approved-plan-bound';
    }
  } else if (approved === true) {
    if (!manifestCheck.ok) {
      approvalStatus = 'manifest-approval-required';
      blockReason = 'manifest-approval-required';
      blockExplanation = `Manifest approval missing for: ${manifestCheck.missing.join(', ')}.`;
    } else {
      effectiveApproved = true;
      approvalStatus = 'approved-legacy-boolean';
    }
  }

  const routes = staged.map((entry) => {
    const clean = { ...entry };
    if (clean.route !== 'ai-video-candidate') return clean;
    if (effectiveApproved) {
      return {
        ...clean,
        route: 'ai-video',
        reason: clean.manualOverride ? 'manual-ai-video-override' : 'eligible-for-existing-ledger-and-provider-confirmation',
      };
    }
    return {
      ...clean,
      route: 'blocked',
      reason: blockReason,
      explanation: blockExplanation,
    };
  });

  const counts = { reuse: 0, motion: 0, 'ai-video': 0, blocked: 0 };
  for (const r of routes) counts[/** @type {keyof typeof counts} */ (r.route)] += 1;

  return {
    planHash,
    budgetCents,
    reservedCents,
    remainingBudgetCents: budgetCents - reservedCents,
    totalEstimatedCents,
    overBudgetCents,
    approved: effectiveApproved,
    approvalStatus,
    summary: {
      totalShots: routes.length,
      counts,
      paidShots: counts['ai-video'],
      blockedShots: counts.blocked,
      zeroPaidApiReady: counts['ai-video'] === 0 && counts.blocked === 0 && reservedCents === 0,
    },
    routes,
  };
}
