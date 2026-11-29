# AGENT.md — Recliner, for Agentware 2026

**Track:** Open Track
**Pitch:** an autonomous creative-production agent. One brief in — a validated,
ready-to-post short-form promo video out, with no human input after the trigger.

## What it does

Recliner is an agent skill plus a deterministic CLI. Given a one-paragraph brief
("new content for `<product>`", or a markdown brief file), it runs a nine-stage
production pipeline unattended:

| # | Stage | What the agent does itself |
|---|-------|----------------------------|
| 0 | Brief | Parses the brief, infers audience objective × creative mode contract |
| 1 | References | Researches current high-performing short-form videos live on the web: within-account outlier detection, weighted engagement, comment-intent analysis |
| 2 | Goals | Writes ~5 genuinely distinct creative directions, each with thesis, real-world grounding and a timed production script |
| 3 | Scoring | Judges every goal against the brief contract with an LLM jury; the winner becomes `plan.json` |
| 4 | Clips | Generates keyframes conditioned on real product photos, then image-to-video per scene, in parallel, on paid frontier models — with hard spend limits |
| 5 | Clip validation | Vision sub-agents score every clip against its scene intent; failures route deterministically to reseed / re-steer / re-pick |
| 6 | Composition | Edit, end cards that inherit the film's look, music bed, voiceover, loudness normalization (Blender or ffmpeg) |
| 7 | Final validation | Deterministic technical QA (ffprobe/ffmpeg probes) plus anti-slop review; targeted repair loop, then ranking |
| 8 | Output | `final.mp4`, `traces.json`, `creative_rationale.json`, `validation_report.json` exported per brief |

The trigger is one command; everything after it is unattended. Interactive mode
adds exactly one human input — filling in the Brief page — and headless mode
(`recliner briefs/x.md`) has none.

## Architecture

```
agent host (Claude Code or any LLM agent with shell access)
  └─ reads skill/recliner/SKILL.md, orchestrates nine stages
       └─ per stage: a step file (skill/recliner/steps/*.md) handed to a sub-agent
            └─ deterministic work: skill/recliner/bin/recliner.mjs (zero-dependency Node CLI)
                 ├─ lib/fal.mjs     paid generation client: spend floor, cost estimates, cancellation
                 ├─ lib/spend.mjs   per-run cost cap, enforced in code
                 ├─ lib/stop.mjs    kill switch, enforced in code
                 ├─ validation/     deterministic technical QA (Python, stdlib only)
                 └─ web/            live monitoring UI on 127.0.0.1
```

Deliberate separation: **the LLM layer decides, the CLI layer acts.** Every paid or
irreversible action goes through the CLI, where guardrails are enforced in code —
not in prompts. Generation prompts cannot influence tool parameters, budgets or
output paths because they never pass through the LLM layer at all: they are
assembled in `generate-clips.mjs` from validated plan fields.

## Tools and permissions

| Tool | Used for | Permission scope |
|------|----------|------------------|
| fal.ai queue API | video/image/music/TTS generation | spend-capped; floor + per-run cap enforced in code |
| Web search/fetch | reference research | read-only |
| ffmpeg / ffprobe / Blender | composition, technical QA | local, run-folder scoped |
| yt-dlp (optional) | reference frames | read-only |
| File system | all artifacts | `runs/<runId>/` and `outputs/<brief>/` only |

The agent cannot send messages, post content, email anyone, or publish anything.
No such capability exists in the codebase. Its only irreversible action is
**spending money on generation**, which is hard-capped in code.

## Models

- Video: fal.ai Vidu Q3 Turbo (effort 1–2), ByteDance Seedance v1 Pro Fast (3),
  LTX-2.3 Fast (4), Kling v3 Pro (5) — measured cost/latency table in `lib/fal.mjs`
- Keyframes: flux-schnell; nano-banana/edit when real product photos exist
- Music: stable-audio-2.5 (effort 1–3), ElevenLabs Music v2.5 (4–5); TTS: ElevenLabs turbo-v2.5
- LLM jury/scoring/validation: the agent host's own models (Claude Haiku-class
  sub-agents in the reference implementation); optional Jev/TypeSafe scorer when `JEV_API_KEY` is set
- Embeddings (optional, world-frame ranking): OpenAI; BM25 fallback is offline

## Running it

See README.md — mock mode runs the full machinery with zero keys and zero cost;
real mode needs one paid key (`FAL_KEY`) plus an agent host.

## Provenance

All project code was written 2026-11-28 → 2026-11-30, inside the Agentware build
window (the repo was forked from a documentation-only hackathon template — briefs
and a submission form, no code — after the window had already started). The skill
bundles verbatim MIT-licensed copies of fal's published agent skills in
`skill/recliner/fal-skills/` as reference reading for the agent; they are
documentation inputs, not project code. Team: Harry & Papa (team recliner).
