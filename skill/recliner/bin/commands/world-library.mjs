// world-library: inspect the world keyframe library and produce seeded, ranked frame offers.
import { readJson, writeJson } from '../../lib/store.mjs';
import { appendTraceLocked } from '../../lib/lock.mjs';
import { loadWorldLibrary, selectWorldFrames, briefQuery } from '../../lib/world-library.mjs';

export const describe = 'world-library [runId] [--list] [--offer] [--seed n] [--n 12]: inspect world frames or write a ranked world-offer.json for the run';

export default async function ([runId], flags) {
  const { worlds, frames } = loadWorldLibrary();

  if (flags.list || !runId) {
    const byWorld = {};
    for (const f of frames) (byWorld[f.world] ||= []).push(f.id);
    return {
      worlds: worlds.map((w) => ({ id: w, frames: byWorld[w]?.length || 0, license: frames.find((f) => f.world === w)?.license?.license || null })),
      totalFrames: frames.length,
      empty: !frames.length ? 'library is empty: seed it with world-extract' : undefined,
    };
  }

  if (!readJson(runId, 'state.json')) throw new Error(`No run ${runId}`);
  const brief = readJson(runId, 'brief.json', {});
  const modeContext = readJson(runId, 'mode_context.json', null);
  const seed = Number(flags.seed) || Math.abs([...runId].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)) % 100000;
  const t0 = Date.now();
  const out = await selectWorldFrames(brief, modeContext, {
    seed, n: Number(flags.n) || 12,
    pool: Number(flags.pool) || 24,
    perWorld: Number(flags['per-world']) || 4,
    method: typeof flags.method === 'string' ? flags.method : undefined,
  });
  writeJson(runId, 'world-offer.json', { seed, ...out });
  appendTraceLocked(runId, {
    name: 'world-library', stage: 'goals',
    inputs: { seed, n: Number(flags.n) || 12, query: out.query },
    outputs: { method: out.method, librarySize: out.librarySize, offered: out.offer.map((f) => ({ id: f.id, match: f.match })) },
    duration_ms: Date.now() - t0,
    extra: {
      evidence: `library of ${out.librarySize} provenance-tracked frames across ${(out.worlds || []).length} worlds, ranked by ${out.method}`,
      decision: `offer ${out.offer.length} frames (seed ${seed}) for the goals writer`,
      consequence: 'world-collision goals anchor on curated genre frames with product slots instead of inventing worlds from nothing',
    },
  });
  return {
    ok: true, file: 'world-offer.json', method: out.method, librarySize: out.librarySize,
    offer: out.offer.map((f) => ({
      id: f.id, file: f.file, match: f.match, shotType: f.shotType, mood: f.mood,
      productSlot: f.productSlot, description: f.description.slice(0, 160),
    })),
    warning: out.warning,
  };
}
