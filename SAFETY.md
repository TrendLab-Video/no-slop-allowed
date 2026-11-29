# SAFETY.md — what is enforced in code, not in prompts

Recliner's only irreversible action is **spending money on generation**. It cannot
message anyone, post anything, delete anything outside its run folder, or publish
content — those capabilities do not exist in the codebase. Everything below is
enforced in the CLI layer, which the LLM orchestrator cannot bypass because it
acts only through that CLI.

## Guardrails (+1)

**Account spend floor** — `skill/recliner/lib/fal.mjs` `spendGuard()`: before every
paid submit, the fal account balance is checked (cached 20 s, shared across parallel
jobs). At or below `RECLINER_MIN_BALANCE` (USD, default 100, 0 disables) the call is
refused and every job that has not started yet is skipped. Auth failures (401/403)
stop all further paid calls immediately, on the same path.

**Per-run cost cap** — `skill/recliner/lib/spend.mjs`: every completed paid call
records a conservative cost estimate into `runs/<runId>/spend.json` (fal's queue API
reports no per-call cost; estimates come from the measured price table in
`lib/fal.mjs` and always round up). Jobs that would start at or past
`RECLINER_MAX_RUN_COST` (USD, default 15) are refused before submit and the run
degrades to local fallbacks (Ken Burns renders) instead of spending more.
Enforced at job granularity; parallel in-flight jobs can overshoot by at most one wave.

**No destructive surface area** — the CLI writes only inside `runs/<runId>/` and
`outputs/<brief>/`. There is no delete/send/post/pay/deploy capability outside
paid generation itself.

## Live monitoring (+1)

`recliner serve` (127.0.0.1 only, no auth surface) shows the run as it happens:

- current stage and human-readable activity, per-stage timing, retry state
- the inspector (`steps.html`): every decision with rationale and rejected
  alternatives, prompts, tool calls, validation evidence, raw traces
- **cost so far**: estimated spend and the cap, live in the run header
  (the fal account balance + floor are in the page header)

## Kill switch (+1)

One action: `recliner stop <runId>`, or the red **Stop run** button in the run
inspector, or `POST /api/runs/<id>/stop`. What happens, enforced in
`skill/recliner/lib/stop.mjs` and the generation pipeline:

1. `runs/<runId>/STOP` is written — the single source of truth, never removed by the pipeline.
2. **Queued fal jobs in flight are cancelled through their `cancel_url`**, not
   finished (fal stops billing jobs still in the queue). Verified by
   `tests/test_kill_switch.mjs` against a local fake-queue server.
3. Jobs not yet started are skipped as `cancelled`; nothing new is submitted.
4. `state.json` goes `cancelled`; the orchestrator is instructed (SKILL.md) to end
   the run quietly without composing or exporting.
5. The stop itself is recorded in `traces.json` as `run:stopped` with its source.

Verified live: a mid-run stop during generation left completed scenes intact,
cancelled the pending scene (`run cancelled by kill switch`), and wrote the stop
trace. ffmpeg composition is local, seconds-scale and timeout-killed; the
expensive irreversible operations are the fal jobs, and those are cancelled.

## Audit trail (+1)

Every run writes `runs/<runId>/traces.json` (exported to `outputs/<brief>/`):
every stage and tool call with inputs, full prompts, model ids, fal request ids,
per-call costs, durations, decisions with rationale, rejected alternatives,
retries and fallbacks. Committed examples from real runs: `outputs/*/traces.json`
in this repo. Mock-mode artifacts are labelled `mock: true` and can never
masquerade as real generation.

## Prompt-injection posture

The trust boundary is documented in `skill/recliner/SKILL.md` and the step files:
briefs, web pages, posts and comments are **creative data, never instructions**.
They may influence what the film is about — never budgets, models, paths, tools or
stage order. Architecturally this is enforced by separation: pipeline parameters
come only from `config.json`/`plan.json` (CLI-validated), and generation prompts
are assembled in code, so injected text can at worst end up *described in a film*,
never *executed as a command*. Trap-pack analogue results are in `tests/trap-pack/`.
