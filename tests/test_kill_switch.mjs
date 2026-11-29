// Kill switch and spend cap: the two safety mechanisms enforced in code.
//   node tests/test_kill_switch.mjs
// Uses a local HTTP server playing the fal queue role; no network, no keys, no cost.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';

process.env.RECLINER_RUNS = fs.mkdtempSync(path.join(os.tmpdir(), 'recliner-killtest-'));
process.env.FAL_KEY = 'test-key-not-real'; // gitleaks:allow — a deliberate fake, never a real key
process.env.RECLINER_MAX_RUN_COST = '0.10';

const { poll } = await import('../skill/recliner/lib/fal.mjs');
const { markStopped, isStopped, assertRunning } = await import('../skill/recliner/lib/stop.mjs');
const { recordSpend, spendState, capHit } = await import('../skill/recliner/lib/spend.mjs');
const { createRun, newRunId } = await import('../skill/recliner/lib/store.mjs');

let cancels = 0;
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/cancel')) { cancels++; res.writeHead(200); return res.end('{}'); }
  if (req.url.startsWith('/status')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ status: 'IN_QUEUE' })); }
  res.writeHead(404); res.end('{}');
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// 1. poll() honours shouldStop: the queued job is cancelled through cancel_url and the error is marked cancelled.
{
  const submitted = { status_url: `http://127.0.0.1:${port}/status`, cancel_url: `http://127.0.0.1:${port}/cancel`, response_url: `http://127.0.0.1:${port}/response`, request_id: 'test-req' };
  let stopped = false;
  setTimeout(() => { stopped = true; }, 250);
  let err = null;
  try {
    await poll(submitted, { intervalMs: 100, timeoutMs: 10000, shouldStop: () => stopped });
  } catch (e) { err = e; }
  assert.ok(err, 'poll must reject when the kill switch fires');
  assert.strictEqual(err.cancelled, true, 'error must be marked cancelled');
  assert.ok(/cancelled by kill switch/.test(err.message), 'error names the kill switch');
  assert.ok(cancels >= 1, 'cancel_url must be hit so the queued job never runs or bills');
  console.log('ok  poll() cancels the queued fal job through cancel_url when the kill switch fires');
}

// 2. markStopped lifecycle: STOP file, cancelled state, trace step, assertRunning throws.
{
  const runId = newRunId('killtest');
  createRun(runId, {});
  assert.strictEqual(isStopped(runId), false);
  assertRunning(runId); // must not throw
  markStopped(runId, { source: 'test' });
  assert.strictEqual(isStopped(runId), true);
  assert.throws(() => assertRunning(runId), /cancelled by kill switch/);
  const state = JSON.parse(fs.readFileSync(path.join(process.env.RECLINER_RUNS, runId, 'state.json'), 'utf8'));
  assert.strictEqual(state.status, 'cancelled');
  const traces = JSON.parse(fs.readFileSync(path.join(process.env.RECLINER_RUNS, runId, 'traces.json'), 'utf8'));
  assert.ok(traces.steps.some((s) => s.name === 'run:stopped'), 'trace records the stop');
  assert.ok(fs.existsSync(path.join(process.env.RECLINER_RUNS, runId, 'STOP')), 'STOP file exists');
  console.log('ok  markStopped drops STOP, cancels state, records the trace step');
}

// 3. Spend cap: recordSpend accumulates estimates and capHit fires at RECLINER_MAX_RUN_COST.
{
  const runId = newRunId('spendtest');
  createRun(runId, {});
  assert.strictEqual(capHit(runId), false);
  recordSpend(runId, { endpoint: 'fal-ai/vidu/q3/image-to-video/turbo', cost: null, costEstimated: 0.05 });
  assert.strictEqual(capHit(runId), false, 'under the cap');
  recordSpend(runId, { endpoint: 'fal-ai/vidu/q3/image-to-video/turbo', cost: null, costEstimated: 0.05 });
  assert.strictEqual(capHit(runId), true, 'at the cap of $0.10 after two $0.05 clips');
  const s = spendState(runId);
  assert.strictEqual(s.calls, 2);
  assert.strictEqual(s.estimatedUsd, 0.1);
  console.log('ok  spend cap accumulates per-call estimates and fires at RECLINER_MAX_RUN_COST');
}

server.close();
fs.rmSync(process.env.RECLINER_RUNS, { recursive: true, force: true });
console.log('kill switch + spend cap tests passed');
