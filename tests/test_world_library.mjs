// Node tests for the world keyframe library and tiered repair routing. Run: node tests/test_world_library.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadWorldLibrary, bm25Rank, offerFrames, mulberry32, briefQuery, selectWorldFrames } from '../skill/recliner/lib/world-library.mjs';
import { routeRepair, pickNextFrame, failureIdsOf } from '../skill/recliner/lib/repair-routing.mjs';
import { keyframePrompt, resolveWorldAnchor } from '../skill/recliner/bin/commands/generate-clips.mjs';
import { createRun, writeJson } from '../skill/recliner/lib/store.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'recliner-world-test-'));
process.env.RECLINER_RUNS = tmp;

try {
  // ------------------------------------------------ library loading
  const lib = loadWorldLibrary();
  assert.ok(lib.frames.length >= 20, 'seeded library has frames');
  assert.ok(lib.worlds.length >= 3, 'at least three genre worlds');
  for (const f of lib.frames) {
    assert.ok(f.description && !/^pending/i.test(f.description), `${f.id} described`);
    assert.ok(f.productSlot, `${f.id} has a product slot`);
    assert.ok(f.license?.license, `${f.id} carries license provenance`);
    assert.ok(f.license?.attribution, `${f.id} carries attribution`);
    assert.ok(fs.existsSync(f.absoluteFile), `${f.id} frame file exists`);
    assert.ok(!/\b(sintel|proog|emo|big buck|scales)\b/i.test(f.productSlot), `${f.id} product slot is IP-agnostic`);
  }

  // ------------------------------------------------ BM25 ranking sanity
  const tech = bm25Rank(lib.frames, 'saas software device technology machine demonstration');
  assert.equal(tech[0].frame.world, 'elephants-dream-surreal', 'tech brief ranks machine world first');
  const outdoor = bm25Rank(lib.frames, 'playful outdoor comedy nature animals');
  assert.equal(outdoor[0].frame.world, 'big-buck-bunny-cartoon', 'playful outdoor brief ranks cartoon world first');
  const artifact = bm25Rank(lib.frames, 'luxury artifact precious golden reverence ritual');
  assert.equal(artifact[0].frame.world, 'sintel-fantasy', 'artifact brief ranks fantasy world first');

  // ------------------------------------------------ seeded offer determinism + caps
  const a = offerFrames(tech, { seed: 42, n: 8 });
  const b = offerFrames(tech, { seed: 42, n: 8 });
  const c = offerFrames(tech, { seed: 43, n: 8 });
  assert.deepEqual(a.map((f) => f.id), b.map((f) => f.id), 'same seed reproduces the same offer');
  assert.notDeepEqual(a.map((f) => f.id), c.map((f) => f.id), 'different seeds vary the offer');
  for (const offer of [a, c]) {
    const perWorld = {};
    for (const f of offer) perWorld[f.world] = (perWorld[f.world] || 0) + 1;
    assert.ok(Math.max(...Object.values(perWorld)) <= 4, 'per-world cap holds');
  }
  { const rng = mulberry32(7); assert.ok(rng() !== rng(), 'prng is a stream'); assert.equal(mulberry32(7)(), mulberry32(7)(), 'same seed same stream'); }

  // ------------------------------------------------ full selection fallback (no OPENAI key in tests)
  delete process.env.OPENAI_API_KEY;
  const sel = await selectWorldFrames({ promote: 'oat milk latte', objective: 'make people share it' }, { creativeMode: { id: 'world_collision' }, audienceObjective: { id: 'share' } }, { seed: 9, n: 6 });
  assert.equal(sel.method, 'bm25');
  assert.equal(sel.offer.length, 6);
  assert.ok(briefQuery({ promote: 'x' }, { creativeMode: { id: 'world_collision' } }).includes('genre world'));

  // ------------------------------------------------ failure id extraction
  assert.deepEqual(failureIdsOf({ slop: 'anatomy_or_object_slop' }), ['anatomy_or_object_slop']);
  assert.ok(failureIdsOf({ gateResults: [{ id: 'world_collision.ip_safe', passed: false }] }).includes('world_collision.ip_safe'));

  // ------------------------------------------------ repair routing
  // random noise first: seed resample
  let r = routeRepair({ score: 40, slop: 'anatomy_or_object_slop' }, { history: [] });
  assert.equal(r.route, 'regen-seed');
  // same noise persisting escalates to steering
  r = routeRepair({ score: 40, slop: 'anatomy_or_object_slop' }, { history: [{ attempt: 1, validation: { slop: 'anatomy_or_object_slop' } }] });
  assert.equal(r.route, 'regen-prompt');
  assert.ok(r.escalate);
  // systematic mismatch steers immediately
  r = routeRepair({ score: 25, slop: 'product_missing_or_late', steering: 'centre the shoe' }, { history: [] });
  assert.equal(r.route, 'regen-prompt');
  assert.equal(r.steering, 'centre the shoe');
  // ip-safe gate failure re-picks immediately
  r = routeRepair({ score: 20, gateResults: [{ id: 'world_collision.ip_safe', passed: false }] }, { history: [] });
  assert.equal(r.route, 're-pick');
  // world legibility failure persisting through steering escalates to re-pick
  r = routeRepair(
    { score: 45, gateResults: [{ id: 'world_collision.world_legible', passed: false }] },
    { history: [{ attempt: 1, validation: { gateResults: [{ id: 'world_collision.world_legible', passed: false }] } }] },
  );
  assert.equal(r.route, 're-pick');

  // re-pick prefers a different world and never repeats failed frames
  const offer = [
    { id: 'sintel-fantasy/001', world: 'sintel-fantasy', file: 'worlds/sintel-fantasy/frames/001.jpg' },
    { id: 'sintel-fantasy/002', world: 'sintel-fantasy', file: 'worlds/sintel-fantasy/frames/002.jpg' },
    { id: 'big-buck-bunny-cartoon/001', world: 'big-buck-bunny-cartoon', file: 'worlds/big-buck-bunny-cartoon/frames/001.jpg' },
  ];
  const next = pickNextFrame(offer, { excludeIds: ['sintel-fantasy/001'], preferDifferentWorldThan: 'sintel-fantasy' });
  assert.equal(next.id, 'big-buck-bunny-cartoon/001');
  assert.equal(pickNextFrame(offer, { excludeIds: offer.map((f) => f.id) }), null);

  // ------------------------------------------------ generation prompt integration
  const anchor = { id: 'sintel-fantasy/011', file: 'worlds/sintel-fantasy/frames/011.jpg', description: 'medallion close', mood: 'artifact reverence', productSlot: 'the product as the artifact itself' };
  const prompt = keyframePrompt(
    { style: 'warm cinematic', creativeMode: 'world_collision', audienceObjective: 'share' },
    { keyframePrompt: 'a trunk on a table' }, null, { withProduct: true, worldAnchor: anchor, productCount: 2 },
  );
  assert.ok(prompt.includes('LAST reference image'), 'world anchor positions the reference ordering');
  assert.ok(prompt.includes('original shot inside that world'), 'requires an original composition, not a copy');
  assert.ok(prompt.includes('artifact itself'), 'product slot language reaches the prompt');
  assert.ok(!prompt.includes('copy of the reference frame') === false, 'copy prohibition present');

  // resolveWorldAnchor copies the frame into the run under a per-frame name
  const runId = 'world-test-run';
  createRun(runId, {});
  writeJson(runId, 'brief.json', {});
  const resolved = resolveWorldAnchor(runId, { worldAnchor: anchor }, null);
  assert.ok(resolved, 'anchor resolves from skill library');
  assert.ok(fs.existsSync(path.join(tmp, runId, resolved.file)), 'frame copied into run');
  assert.ok(resolved.file.includes('011') || resolved.file.includes('sintel'), 'per-frame destination name');
  const resolvedScene = resolveWorldAnchor(runId, { worldAnchor: null }, { worldAnchor: { ...anchor, id: 'big-buck-bunny-cartoon/001', file: 'worlds/big-buck-bunny-cartoon/frames/001.jpg' } });
  assert.notEqual(resolvedScene.file, resolved.file, 'scene-level anchors do not overwrite each other');

  console.log('world library tests ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
  delete process.env.RECLINER_RUNS;
}
