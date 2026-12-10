import { component } from './motion.mjs';

const money = n => Number.isSafeInteger(n) && n >= 0;
// A planning-only router. Costs are integer USD cents supplied by the caller;
// no estimate is invented, no provider is called, and no ledger is mutated.
export function planRoutes(shots, { budgetCents = 0, approved = false } = {}) {
  if (!Array.isArray(shots) || !money(budgetCents) || typeof approved !== 'boolean') throw new TypeError('Invalid route plan or budget');
  const seen = new Set();
  let reservedCents = 0;
  const routes = shots.map(shot => {
    if (!shot || typeof shot.shot_id !== 'string' || !/^sh\d{2}$/.test(shot.shot_id) || seen.has(shot.shot_id)) {
      throw new Error('Expected unique shot_id values');
    }
    seen.add(shot.shot_id);
    const result = { shot_id: shot.shot_id, estimatedCents: 0 };
    const asset = shot.asset;
    if (asset?.status === 'valid' && typeof asset.asset_id === 'string' && asset.asset_id && asset.kind !== 'audio' && ['video','image'].includes(asset.kind)) {
      return { ...result, route:'reuse', asset_id:asset.asset_id };
    }
    if (shot.componentId != null) {
      const motion = component(shot.componentId);
      return { ...result, route:'motion', componentId:motion.id, version:motion.version };
    }
    if (shot.requiresGenerative !== true) return { ...result, route:'blocked', reason:'select-existing-asset-or-motion' };
    if (!money(shot.estimatedCents)) return { ...result, route:'blocked', reason:'estimate-required', estimatedCents:null };
    const cost = shot.estimatedCents;
    const priced = { ...result, estimatedCents:cost };
    if (cost > budgetCents - reservedCents) return { ...priced, route:'blocked', reason:'budget-exceeded' };
    reservedCents += cost;
    return approved
      ? { ...priced, route:'ai-video', reason:'eligible-for-existing-ledger-and-provider-confirmation' }
      : { ...priced, route:'blocked', reason:'approval-required' };
  });
  return { budgetCents, reservedCents, approved, routes };
}
