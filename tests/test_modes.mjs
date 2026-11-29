// Node smoke tests for the taste-directed mode layer. Run: node tests/test_modes.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRun, writeJson, readJson } from '../skill/recliner/lib/store.mjs';
import { submitBrief } from '../skill/recliner/lib/effort.mjs';
import { resolveModeContext, loadModeCatalog, loadObjectiveCatalog } from '../skill/recliner/lib/modes.mjs';
import { creativeContractLine, keyframePrompt, scenePrompt, motionPrompt } from '../skill/recliner/bin/commands/generate-clips.mjs';
import { scoreRun, rankResults } from '../skill/recliner/lib/scoring.mjs';
import { recordTasteRun, readTasteMemory, staticTasteCatalog } from '../skill/recliner/lib/taste-memory.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'recliner-modes-test-'));
process.env.RECLINER_RUNS = tmp;

try {
  const modes = loadModeCatalog();
  const objectives = loadObjectiveCatalog();
  assert.deepEqual(modes.map((m) => m.id).sort(), ['brandcraft', 'world_collision']);
  assert.ok(objectives.length >= 6, 'audience objective catalog is populated');
  for (const mode of modes) {
    assert.ok(mode.hardConstraints?.length, `${mode.id} has hard constraints`);
    assert.ok(mode.gates?.length, `${mode.id} has validation gates`);
    assert.ok(mode.repairs?.length, `${mode.id} has repair strategies`);
  }

  const taxonomy = staticTasteCatalog();
  assert.ok(taxonomy.failureModes.failureModes.length >= 10, 'failure-mode taxonomy is valid and populated');
  assert.ok(taxonomy.creativePatterns.patterns.length >= 5, 'creative pattern library is valid and populated');
  assert.ok(taxonomy.failureModes.failureModes.every((f) => f.id && f.detection && f.repair), 'failure modes have ids, detection and repairs');

  const share = resolveModeContext({ promote: 'A weird meme-worthy gadget', objective: 'make people share it' }, { audienceObjective: 'auto', creativeMode: 'auto' });
  assert.equal(share.audienceObjective.id, 'share');
  assert.equal(share.creativeMode.id, 'world_collision');
  assert.ok(share.directives.modeGates.some((g) => g.id === 'world_collision.product_causal'));

  const craft = resolveModeContext({ promote: 'Hand-crafted premium leather trunk', objective: 'create luxury desire through material craft' }, { audienceObjective: 'auto', creativeMode: 'auto' });
  assert.equal(craft.audienceObjective.id, 'premium_desire');
  assert.equal(craft.creativeMode.id, 'brandcraft');
  assert.ok(craft.directives.modeGates.some((g) => g.id === 'brandcraft.product_fidelity'));

  const explicit = resolveModeContext({ promote: 'Luxury leather trunk', objective: 'brand awareness' }, { audienceObjective: 'share', creativeMode: 'world_collision', assuranceMode: 'audit' });
  assert.equal(explicit.audienceObjective.id, 'share');
  assert.equal(explicit.creativeMode.id, 'world_collision');
  assert.equal(explicit.assuranceMode.id, 'audit');
  assert.equal(explicit.selection.creativeMode.source, 'explicit');
  assert.equal(explicit.assuranceMode.effectivePassScore, 78);

  const runId = 'test-mode-run';
  createRun(runId, {});
  const submitted = submitBrief(runId, {
    brief: { promote: 'Luxury trunk', objective: 'make people remember the brand through craft', platform: 'TikTok', aspectRatio: '9:16' },
    config: { effort: 1, creativeMode: 'brandcraft', audienceObjective: 'remember_brand' },
  }, 'page');
  assert.equal(submitted.modeContext.creativeMode, 'brandcraft');
  const ctx = readJson(runId, 'mode_context.json');
  assert.equal(ctx.audienceObjective.id, 'remember_brand');
  assert.equal(ctx.creativeMode.id, 'brandcraft');
  const traces = readJson(runId, 'traces.json');
  const modeDecision = traces.steps.find((s) => s.name === 'resolve-mode-context');
  assert.ok(modeDecision, 'mode resolution is traced');
  assert.equal(modeDecision.causal_shape, 'evidence → decision → consequence');
  assert.ok(Array.isArray(modeDecision.evidence) && modeDecision.evidence.length);

  const brandPlan = { creativeMode: 'brandcraft', audienceObjective: 'premium_desire', style: 'controlled studio' };
  const collisionPlan = { creativeMode: 'world_collision', audienceObjective: 'share', style: 'deadpan broadcast' };
  assert.notEqual(creativeContractLine(brandPlan), creativeContractLine(collisionPlan));
  const scene = { prompt: 'A trunk sits on a table', keyframePrompt: 'macro still of a trunk', description: 'trunk scene' };
  assert.match(keyframePrompt(brandPlan, scene), /Brandcraft/);
  assert.match(keyframePrompt(collisionPlan, scene), /World Collision/);
  assert.match(scenePrompt(collisionPlan, scene), /surprising peak moment/);
  assert.match(motionPrompt(brandPlan, scene), /material specificity/);

  writeJson(runId, 'goals.json', {
    intent: { product: 'Luxury trunk' },
    goals: [{
      id: 'goal-1', title: 'Craft proof', description: 'Material construction proof', durationSeconds: 10, aspectRatio: '9:16',
      scenes: [{ id: 'goal-1-s1', index: 1, durationSeconds: 5, prompt: 'hands inspect leather', keyframePrompt: 'hands inspect leather', description: 'hands inspect leather' }],
    }],
  });
  writeJson(runId, 'scores.json', { scorer: 'haiku', scores: [{ goalId: 'goal-1', confidence: 0.91, reason: 'test' }] });
  const scored = await scoreRun(runId, { scorer: 'haiku' });
  assert.equal(scored.selectedGoalId, 'goal-1');
  const plan = readJson(runId, 'plan.json');
  assert.equal(plan.creativeMode, 'brandcraft');
  assert.equal(plan.audienceObjective, 'remember_brand');
  assert.equal(plan.modeContext.creativeMode.id, 'brandcraft');
  const scoreTrace = readJson(runId, 'traces.json').steps.find((s) => s.name === 'score-goals');
  assert.equal(scoreTrace.causal_shape, 'evidence → decision → consequence');
  assert.match(scoreTrace.consequence, /objective\/mode contract/);

  writeJson(runId, 'result.json', {
    selectedId: 'comp-1',
    results: [{ id: 'comp-1', attempt: 1, file: 'compositions/1/final.mp4', validation: null, technicalValidation: { status: 'pass', blockerCount: 0 } }],
  });
  fs.mkdirSync(path.join(tmp, runId, 'compositions', '1'), { recursive: true });
  writeJson(runId, 'compositions/1/validation.json', { id: 'comp-1', attempt: 1, score: 72, passed: true, reason: 'test', breakdown: { objectiveModeFit: 80 }, gateResults: [{ id: 'brandcraft.hero_beat', passed: true, evidence: 'test evidence' }], slopHits: [{ item: 'weak or delayed hook', frame: 'f1', note: 'test hit' }], repairs: [] });
  rankResults(runId);
  const mergedResult = readJson(runId, 'result.json');
  assert.equal(mergedResult.results[0].validation.gateResults[0].id, 'brandcraft.hero_beat');
  const taste = recordTasteRun(runId);
  assert.equal(taste.entry.creativeMode, 'brandcraft');
  assert.ok(taste.entry.failureTags.includes('weak_or_delayed_hook'));
  assert.ok(readTasteMemory().entries.some((e) => e.runId === runId));

  console.log('mode tests ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
  delete process.env.RECLINER_RUNS;
}
