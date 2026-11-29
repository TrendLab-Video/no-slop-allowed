// Kill switch. One action — `recliner stop <runId>`, POST /api/runs/<id>/stop, or the Stop button
// in the run inspector — drops runs/<runId>/STOP. Long-running commands check for it:
//   - jobs not yet started are skipped as cancelled, never submitted
//   - fal queue jobs in flight are cancelled through their cancel_url (fal stops billing queued jobs)
//   - the orchestrator is instructed (SKILL.md) to abandon the run between stages
// The STOP file is the single source of truth; it is never removed by the pipeline.
import fs from 'node:fs';
import { runPath, readJson, writeJson } from './store.mjs';
import { appendTraceLocked } from './lock.mjs';

export const stopFile = (runId) => runPath(runId, 'STOP');
export const isStopped = (runId) => fs.existsSync(stopFile(runId));

// True once, throwing a cancellable error shape commands can recognise.
export function assertRunning(runId) {
  if (isStopped(runId)) {
    const err = new Error('run cancelled by kill switch');
    err.cancelled = true;
    throw err;
  }
}

// Mark the run stopped: STOP file, a cancelled state, and one trace step. Idempotent.
export function markStopped(runId, { source = 'cli' } = {}) {
  fs.mkdirSync(runPath(runId), { recursive: true });
  if (!fs.existsSync(stopFile(runId))) fs.writeFileSync(stopFile(runId), JSON.stringify({ at: new Date().toISOString(), source }));
  const state = readJson(runId, 'state.json');
  if (state && state.status !== 'done') {
    state.status = 'cancelled';
    state.updatedAt = new Date().toISOString();
    for (const s of state.stages || []) {
      if (['running', 'retrying', 'pending'].includes(s.status)) { s.status = 'skipped'; s.note = 'cancelled by kill switch'; s.finishedAt = s.finishedAt || state.updatedAt; }
    }
    writeJson(runId, 'state.json', state);
  }
  try {
    appendTraceLocked(runId, {
      name: 'run:stopped', stage: null,
      inputs: { source },
      outputs: { status: 'cancelled', note: 'kill switch engaged; queued fal jobs are cancelled and pending work is skipped' },
    });
  } catch {}
  return { runId, stopped: true, at: new Date().toISOString() };
}
