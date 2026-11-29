import { isStopped, markStopped } from '../../lib/stop.mjs';
import { runDir } from '../../lib/store.mjs';
import fs from 'node:fs';

export const describe = 'stop <runId> [--check]: the kill switch. One action stops a run: queued fal jobs are cancelled, work not yet started is skipped, state goes cancelled, the trace records it. --check only reports whether the run is stopped (exit 1 if it is not)';

export default async function (args, flags) {
  const runId = args[0];
  if (!runId) throw new Error('usage: recliner stop <runId> [--check]');
  if (!fs.existsSync(runDir(runId))) throw new Error(`no run ${runId}`);
  if (flags.check) {
    const stopped = isStopped(runId);
    if (!stopped) process.exitCode = 1;
    return { runId, stopped };
  }
  if (isStopped(runId)) return { runId, stopped: true, note: 'already stopped' };
  return markStopped(runId, { source: 'cli' });
}
