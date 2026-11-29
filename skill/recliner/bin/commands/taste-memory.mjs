import { recordTasteRun, recentTaste, staticTasteCatalog, tasteMemoryFile } from '../../lib/taste-memory.mjs';
export const describe = 'taste-memory <runId> | --recent [n] | --taxonomy: record a run outcome or inspect persistent taste memory';
export default async function ([runId], flags) {
  if (flags.taxonomy) return staticTasteCatalog();
  if (flags.recent) return { file: tasteMemoryFile(), entries: recentTaste(Number(flags.recent) || 8) };
  if (!runId) throw new Error('Usage: taste-memory <runId> | taste-memory --recent [n] | --taxonomy');
  return recordTasteRun(runId);
}
