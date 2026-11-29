// Per-run spend tracking and the cost cap, enforced in code.
// fal does not report cost per queue call, so every paid call records a conservative estimate
// (lib/fal.mjs estimateCost) into runs/<runId>/spend.json. Jobs that would start at or past
// RECLINER_MAX_RUN_COST (USD, default 15, 0 disables) are refused before submit. Parallel jobs
// can overshoot by at most one in-flight wave: the cap is enforced at job granularity, not mid-flight.
import { readJson, writeJson, runPath } from './store.mjs';
import { updateJson } from './lock.mjs';
import { loadEnv } from './env.mjs';

export function maxRunCost() {
  loadEnv();
  const v = parseFloat(process.env.RECLINER_MAX_RUN_COST ?? '15');
  return Number.isFinite(v) && v > 0 ? v : 0;
}

export function spendState(runId) {
  return readJson(runId, 'spend.json', { estimatedUsd: 0, calls: 0, capUsd: maxRunCost(), byEndpoint: {}, updatedAt: null });
}

// Record one completed fal call. cost (exact) wins over costEstimated; either may be null.
export function recordSpend(runId, rec) {
  if (!rec || !rec.endpoint) return spendState(runId);
  const amount = rec.cost ?? rec.costEstimated ?? 0;
  updateJson(runId, 'spend.json', { estimatedUsd: 0, calls: 0, capUsd: maxRunCost(), byEndpoint: {}, updatedAt: null }, (doc) => {
    doc.estimatedUsd = Math.round((doc.estimatedUsd + amount) * 10000) / 10000;
    doc.calls = (doc.calls || 0) + 1;
    doc.byEndpoint[rec.endpoint] = Math.round(((doc.byEndpoint[rec.endpoint] || 0) + amount) * 10000) / 10000;
    doc.capUsd = maxRunCost();
    doc.updatedAt = new Date().toISOString();
  });
  return spendState(runId);
}

export function capHit(runId) {
  const cap = maxRunCost();
  if (!cap) return false;
  return spendState(runId).estimatedUsd >= cap;
}

export const capMessage = (runId) => `run cost cap reached: $${spendState(runId).estimatedUsd.toFixed(2)} estimated spend at or above the $${maxRunCost().toFixed(2)} cap (RECLINER_MAX_RUN_COST)`;
