// Causal decision traces. Use this for decisions that change the creative output, so the exported
// trace reads evidence → decision → consequence rather than a list of disconnected tool calls.
import { appendTraceLocked } from './lock.mjs';

const arr = (v) => Array.isArray(v) ? v : v ? [v] : [];

export function appendDecision(runId, {
  name = 'decision',
  stage = null,
  model = null,
  evidence = [],
  decision,
  consequence,
  rationale = '',
  alternativesRejected = [],
  before = null,
  after = null,
  inputs = {},
  outputs = {},
  toolCalls = [],
  durationMs = null,
} = {}) {
  if (!decision) throw new Error('appendDecision requires decision');
  if (!consequence) throw new Error('appendDecision requires consequence');
  if (!arr(evidence).length) throw new Error('appendDecision requires at least one evidence item');
  appendTraceLocked(runId, {
    name,
    stage,
    model,
    inputs,
    tool_calls: toolCalls,
    outputs,
    duration_ms: durationMs,
    extra: {
      causal_shape: 'evidence → decision → consequence',
      evidence: arr(evidence),
      decision,
      consequence,
      rationale,
      alternatives_rejected: arr(alternativesRejected),
      before,
      after,
    },
  });
  return { decision, consequence };
}
