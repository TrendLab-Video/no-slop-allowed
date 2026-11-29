import fs from 'node:fs';
import { appendDecision } from '../../lib/decisions.mjs';
export const describe = 'decision <runId> <decision.json | ->: append an evidence → decision → consequence trace step';
export default async function ([runId, file]) {
  if (!runId) throw new Error('Usage: decision <runId> <decision.json | ->');
  const doc = JSON.parse(fs.readFileSync(!file || file === '-' ? 0 : file, 'utf8'));
  return appendDecision(runId, doc);
}
