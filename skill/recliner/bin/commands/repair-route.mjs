// repair-route: deterministic tiered routing of a validation failure to regen-seed, regen-prompt
// or re-pick, so retry strategy is a function of evidence rather than orchestrator mood.
import { repairRouteFor } from '../../lib/repair-routing.mjs';
import { appendTraceLocked } from '../../lib/lock.mjs';

export const describe = 'repair-route <runId> <sceneId> <attempt>: read the validation and attempt history, print the deterministic repair route (regen-seed | regen-prompt | re-pick) with evidence';

export default async function ([runId, sceneId, attempt]) {
  if (!runId || !sceneId || !attempt) throw new Error('usage: repair-route <runId> <sceneId> <attempt>');
  const t0 = Date.now();
  const out = repairRouteFor(runId, sceneId, Number(attempt));
  appendTraceLocked(runId, {
    name: 'repair-route', stage: 'clip_validation',
    inputs: { sceneId, attempt: Number(attempt) },
    outputs: { route: out.route, reason: out.reason, worldFrame: out.worldFrame?.id || null, repeatCount: out.repeatCount },
    duration_ms: Date.now() - t0,
    extra: {
      evidence: `validation score ${out.score ?? 'unknown'}, failures: ${(out.failureIds || []).join(', ') || 'none named'}`,
      decision: `route ${out.route}: ${out.reason}`,
      consequence: out.route === 'regen-seed' ? 'regenerate the same prompt with fresh sampling'
        : out.route === 'regen-prompt' ? 'regenerate with the validator steering'
        : `regenerate on world frame ${out.worldFrame?.id || '(none available)'}`,
    },
  });
  return out;
}
