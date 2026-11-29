// Node smoke tests for deterministic social evidence. Run: node tests/test_social_evidence.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRun, writeJson, readJson } from '../skill/recliner/lib/store.mjs';
import { submitBrief } from '../skill/recliner/lib/effort.mjs';
import { analyzeSocialEvidence, classifyComment, enrichReference, referenceSupportForGoal, parseCount } from '../skill/recliner/lib/social-evidence.mjs';
import { scoreRun } from '../skill/recliner/lib/scoring.mjs';
import socialEvidenceCommand from '../skill/recliner/bin/commands/social-evidence.mjs';
import { rankScoutCandidates } from '../skill/recliner/lib/social-scout.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'recliner-social-test-'));
process.env.RECLINER_RUNS = tmp;

try {
  assert.equal(parseCount('1.2m'), 1200000);
  assert.equal(parseCount('42K'), 42000);
  assert.equal(parseCount(null), null);

  assert.equal(classifyComment('Sending this to my business partner right now').primaryIntent, 'share_intent');
  assert.equal(classifyComment('Where can I buy this? link please').primaryIntent, 'purchase_intent');
  assert.equal(classifyComment('I did not expect that ending at all').primaryIntent, 'payoff_reaction');
  assert.equal(classifyComment('The brass stitching and material quality look incredible').primaryIntent, 'craft_appreciation');
  assert.equal(classifyComment('This Acme Trunk is exactly what I wanted', { brandTerms: ['Acme Trunk'] }).primaryIntent, 'brand_recall');
  assert.equal(classifyComment('nice').primaryIntent, 'generic_praise');

  const strongRef = {
    id: 'ref-strong',
    title: 'Small account transformation',
    metrics: { views: 386000, likes: 20000, comments: 300, shares: 4000 },
    accountEvidence: { followers: 4200, medianRecentViews: 1800, recentViewsSampleSize: 8 },
    transferableMechanic: 'false problem → tactile transformation → payoff',
    commentEvidence: [
      { text: 'Sending this to my business partner right now', likes: 41 },
      { text: 'Where can I buy this? link please', likes: 17 },
      { text: 'I did not expect that ending at all', likes: 9 },
    ],
  };
  const strong = analyzeSocialEvidence(strongRef, { brandTerms: ['Acme Trunk'] });
  assert.equal(strong.account.method, 'within_account_median');
  assert.ok(strong.account.outperformanceMultiple > 200);
  assert.equal(strong.evidenceStrength, 'strong');
  assert.equal(strong.comments.objectives.share.count, 1);
  assert.equal(strong.comments.objectives.click_or_buy.count, 1);
  assert.equal(strong.comments.objectives.watch_to_end.count, 1);

  const followerOnly = analyzeSocialEvidence({
    metrics: { views: 386000, likes: 20000, comments: 300, shares: 4000 },
    accountEvidence: { followers: 4200 },
  });
  assert.equal(followerOnly.account.method, 'followers_fallback');
  assert.ok(followerOnly.signalScore < strong.signalScore, 'within-account median is stronger than followers-only fallback');

  // Small-account outliers must outrank big viral posts even when the viral post has more views.
  const smallOutlier = enrichReference({ ...strongRef, id: 'small' });
  const bigViral = enrichReference({
    id: 'big',
    metrics: { views: 5000000, likes: 400000, comments: 2000, shares: 30000 },
    accountEvidence: { followers: 3000000, medianRecentViews: 4000000, recentViewsSampleSize: 8 },
  });
  assert.equal(smallOutlier.socialEvidence.account.smallAccountOutlier, true);
  assert.equal(bigViral.socialEvidence.account.smallAccountOutlier, false);
  const ranked = rankScoutCandidates([bigViral, smallOutlier]);
  assert.equal(ranked[0].id, 'small', 'small-account outlier ranks above a big-account viral post');
  assert.equal(ranked[0].socialRank.withinAccountMultiple > 200, true);

  const suspicious = analyzeSocialEvidence({
    metrics: { views: 1000000, likes: 500, comments: 3, shares: 2 },
    accountEvidence: { followers: 5000, medianRecentViews: 1000, recentViewsSampleSize: 8 },
  });
  assert.equal(suspicious.authenticity.status, 'suspicious');
  assert.ok(suspicious.warnings.some((w) => /paid|non-organic/i.test(w)));
  assert.equal(suspicious.account.smallAccountOutlier, false, 'suspicious outliers lose the small-account boost');

  const enriched = enrichReference(strongRef);
  const support = referenceSupportForGoal({ referenceIds: ['ref-strong'] }, [enriched], 'share');
  assert.ok(support.support > 0.5);
  assert.equal(support.references[0].objectiveMatch.objective, 'share');
  assert.equal(support.references[0].transferableMechanic, strongRef.transferableMechanic);

  const runId = 'test-social-run';
  createRun(runId, {});
  submitBrief(runId, {
    brief: { promote: 'Acme Trunk', objective: 'make people share it', platform: 'TikTok', aspectRatio: '9:16' },
    config: { effort: 1, creativeMode: 'world_collision', audienceObjective: 'share' },
  }, 'test');
  writeJson(runId, 'references.json', { references: [strongRef] });

  const patchFile = path.join(tmp, 'patch.json');
  fs.writeFileSync(patchFile, JSON.stringify({
    accountEvidence: { followers: 4200, medianRecentViews: 1800, recentViewsSampleSize: 8, basis: 'test baseline' },
    transferableMechanic: 'false problem → tactile transformation → payoff',
    commentEvidence: [{ text: 'Sending this to my business partner right now', likes: 41 }],
  }));
  const applied = await socialEvidenceCommand([runId, 'ref-strong', patchFile], {});
  assert.equal(applied.ok, true);
  assert.equal(applied.evidenceStrength, 'strong');
  const storedRef = readJson(runId, 'references.json').references[0];
  assert.equal(storedRef.socialEvidence.account.method, 'within_account_median');
  assert.equal(storedRef.commentEvidence[0].primaryIntent, 'share_intent');
  assert.ok(readJson(runId, 'traces.json').steps.some((s) => s.name === 'social-evidence'));

  writeJson(runId, 'goals.json', {
    intent: { product: 'Acme Trunk' },
    goals: [
      {
        id: 'goal-1', title: 'Evidence-backed collision', description: 'Uses proven transformation mechanic', durationSeconds: 10, aspectRatio: '9:16', referenceIds: ['ref-strong'],
        scenes: [{ id: 'goal-1-s1', index: 1, durationSeconds: 5, prompt: 'trunk interrupts a control room', keyframePrompt: 'trunk in control room', description: 'collision' }],
      },
      {
        id: 'goal-2', title: 'Unproven collage', description: 'Atmospheric montage', durationSeconds: 10, aspectRatio: '9:16', referenceIds: [],
        scenes: [{ id: 'goal-2-s1', index: 1, durationSeconds: 5, prompt: 'trunk in light', keyframePrompt: 'trunk in light', description: 'atmosphere' }],
      },
    ],
  });
  writeJson(runId, 'scores.json', { scorer: 'haiku', scores: [
    { goalId: 'goal-1', confidence: 0.8, reason: 'test' },
    { goalId: 'goal-2', confidence: 0.8, reason: 'test' },
  ] });
  const scored = await scoreRun(runId, { scorer: 'haiku' });
  assert.equal(scored.selectedGoalId, 'goal-1');
  const scores = readJson(runId, 'scores.json');
  const s1 = scores.scores.find((s) => s.goalId === 'goal-1');
  const s2 = scores.scores.find((s) => s.goalId === 'goal-2');
  assert.ok(s1.confidence > s2.confidence, 'social evidence breaks the tie toward the proven mechanic');
  assert.ok(s1.evidenceSupport.references[0].outperformanceMultiple > 200);
  assert.equal(readJson(runId, 'plan.json').goalId, 'goal-1');

  console.log('social evidence tests ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
  delete process.env.RECLINER_RUNS;
}
