// Persistent taste memory across runs. Style memory records what was chosen; taste memory records
// what happened, which failure modes appeared, and what future runs should avoid or reuse.
import fs from 'node:fs';
import path from 'node:path';
import { runsDir, readJson } from './store.mjs';
import { withLock } from './lock.mjs';
import { tasteRoot } from './modes.mjs';
import { compactSocialEvidence } from './social-evidence.mjs';

export const tasteMemoryFile = () => path.join(runsDir(), 'taste-memory.json');
const MAX = 100;

const readJsonFile = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
};

export function readTasteMemory() {
  return readJsonFile(tasteMemoryFile(), { entries: [] });
}

export function staticTasteCatalog() {
  return {
    objectives: readJsonFile(path.join(tasteRoot(), 'objectives.json'), { objectives: [] }),
    failureModes: readJsonFile(path.join(tasteRoot(), 'failure-modes.json'), { failureModes: [] }),
    creativePatterns: readJsonFile(path.join(tasteRoot(), 'creative-patterns.json'), { patterns: [] }),
  };
}

const slugOf = (runId, brief) => {
  const src = brief?.file || brief?.promote || runId.replace(/^\d{8}-\d{6}-/, '');
  return String(path.basename(String(src))).toLowerCase().replace(/\.md$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
};
const failureId = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 80);

// Deterministic post-run distillation. It deliberately does not invent lessons: it records what the
// validators observed and leaves interpretation to the next run's planner.
export function recordTasteRun(runId) {
  const plan = readJson(runId, 'plan.json', null);
  if (!plan) throw new Error(`No plan.json in run ${runId}. Run score first.`);
  const brief = readJson(runId, 'brief.json', {});
  const result = readJson(runId, 'result.json', {});
  const modeContext = readJson(runId, 'mode_context.json', plan.modeContext || null);
  const references = readJson(runId, 'references.json', { references: [] }).references || [];
  const referenceIds = new Set(plan.referenceIds || []);
  const objectiveId = plan.audienceObjective || modeContext?.audienceObjective?.id || null;
  const referenceEvidence = references
    .filter((r) => referenceIds.has(r.id) && r.kind !== 'brand')
    .map((r) => compactSocialEvidence(r, objectiveId));
  const selected = (result.results || []).find((r) => r.id === result.selectedId) || (result.results || [])[0] || {};
  const validation = selected.validation || {};
  const technical = selected.technicalValidation || {};
  const slopHits = Array.isArray(validation.slopHits) ? validation.slopHits : [];
  const failureTags = [...new Set(slopHits.map((h) => failureId(h.item || h)))].filter(Boolean);
  if ((technical.blockerCount || 0) > 0) failureTags.push('technical_blocker');
  const lessons = [];
  if (validation.biggestProblem) lessons.push({ scope: 'creative', lesson: validation.biggestProblem });
  for (const h of slopHits.slice(0, 5)) lessons.push({ scope: 'slop', lesson: `${h.item || 'slop hit'}${h.frame ? ` at ${h.frame}` : ''}${h.note ? `: ${h.note}` : ''}` });
  if ((technical.blockerCount || 0) > 0) lessons.push({ scope: 'technical', lesson: `${technical.blockerCount} technical blocker(s) in exported composition` });

  const entry = {
    runId,
    briefSlug: slugOf(runId, brief),
    goalId: plan.goalId,
    title: plan.title,
    creativeThesis: plan.creativeThesis || null,
    audienceObjective: plan.audienceObjective || modeContext?.audienceObjective?.id || null,
    creativeMode: plan.creativeMode || modeContext?.creativeMode?.id || null,
    assuranceMode: plan.assuranceMode || modeContext?.assuranceMode?.id || null,
    styleTags: plan.styleTags || {},
    referenceEvidence,
    outcome: {
      score: validation.score ?? null,
      passed: validation.passed ?? null,
      technicalStatus: technical.status || null,
      blockerCount: technical.blockerCount ?? null,
    },
    failureTags,
    lessons,
    at: new Date().toISOString(),
  };

  const file = tasteMemoryFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return withLock(file, () => {
    const mem = readTasteMemory();
    mem.entries = [...(mem.entries || []).filter((e) => e.runId !== runId), entry].slice(-MAX);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(mem, null, 2));
    fs.renameSync(tmp, file);
    return { entry, total: mem.entries.length, file };
  });
}

export const recentTaste = (n = 8) => (readTasteMemory().entries || []).slice(-n);
