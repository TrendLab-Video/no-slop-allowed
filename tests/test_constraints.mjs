// Run: node tests/test_constraints.mjs
import assert from 'node:assert/strict';
import { sampleConstraints, PALETTES } from '../skill/recliner/lib/creative-constraints.mjs';

const a = sampleConstraints(5, [], { seed: 7 });
assert.equal(a.length, 5, 'returns n samples');
assert.deepEqual(sampleConstraints(5, [], { seed: 7 }), a, 'same seed reproduces');
assert.notDeepEqual(sampleConstraints(5, [], { seed: 8 }), a, 'different seed varies');
const keys = a.map((p) => `${p.modality}|${p.hookType}|${p.emotion}|${p.narrativeShape}`);
assert.equal(new Set(keys).size, keys.length, 'no duplicate skeletons within a sample');
for (const p of a) {
  for (const dim of Object.keys(PALETTES)) assert.ok(p[dim], `sample carries ${dim}`);
}
// memory exclusions hold
const mem = [{ modality: 'product-macro', hookType: 'physical-action', palette: ['ivory', 'caramel', 'black'] }];
for (let seed = 1; seed <= 20; seed++) {
  const s = sampleConstraints(5, mem, { seed });
  assert.ok(!s.some((p) => p.modality === 'product-macro' && p.hookType === 'physical-action'), `seed ${seed}: banned pair excluded`);
  assert.ok(!s.some((p) => p.palette.filter((w) => ['ivory', 'caramel', 'black'].includes(w)).length >= 2), `seed ${seed}: banned palette excluded`);
}
console.log('constraint sampling tests ok');
