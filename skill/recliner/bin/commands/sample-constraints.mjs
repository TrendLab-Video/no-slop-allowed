// recliner sample-constraints <runId> [--n 5] [--seed 1] — deterministic creative skeletons for the
// goal writer, excluding what recent runs already used. Writes constraint-samples.json.
import { readJson, writeJson, runsDir } from '../../lib/store.mjs';
import { sampleConstraints, PALETTES } from '../../lib/creative-constraints.mjs';
import fs from 'node:fs';
import path from 'node:path';

export default async function ([runId], flags) {
  const memoryPath = path.join(runsDir(), 'style-memory.json');
  const memory = fs.existsSync(memoryPath) ? JSON.parse(fs.readFileSync(memoryPath, 'utf8')).entries || [] : [];
  const n = Number(flags.n) || readJson(runId, 'config.json')?.goalsCount || 5;
  const seed = Number(flags.seed) || 1;
  const samples = sampleConstraints(n, memory, { seed });
  const out = { seed, memoryExclusions: memory.slice(0, 3).map((e) => `${e.modality}+${e.hookType}`), samples };
  writeJson(runId, 'constraint-samples.json', out);
  return { ok: true, file: 'constraint-samples.json', ...out };
}
