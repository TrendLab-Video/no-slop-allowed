# Recliner

One agent skill that turns a brief into a finished, validated promo video — no questions asked after the brief.

Generating a video from a prompt takes thirty seconds. Knowing what to make, how to compose it and whether it actually engages the viewer is the unsolved problem. Recliner is a harness for creative judgment: it researches what provably works, commits to an explicit creative contract, generates on frontier models, and validates the result against its own intent before shipping it.

## What it does

Give it a brief ("new content for `<product>`") and it runs the full pipeline end to end:

1. **References** — finds current, high-performing short-form videos in the category, with structured evidence: within-account outlier detection (a small account's video vastly outperforming its own median is stronger evidence than raw views), weighted engagement (shares > comments > likes), and comment-intent classification mapped to audience objectives
2. **Goals** — writes ~5 genuinely distinct creative goals under an explicit **audience-objective × creative-mode contract** (e.g. *make people share it* × *world collision*), each with a one-sentence thesis, real-world grounding and a timed, production-ready script
3. **Scoring** — an LLM judge scores goals against the contract; evidence-backed transferable mechanics beat raw popularity
4. **Generation** — keyframes conditioned on real product photos plus, for world-collision runs, a **genre-world anchor frame** from a curated library of CC-licensed film frames, each with a hand-written "product slot" description
5. **Validation & repair** — every clip and keyframe is judged by a validator sub-agent; failures route deterministically: reseed for random noise, re-steer for systematic mismatch, re-pick a different world frame for fit failures
6. **Composition & final validation** — music, end cards that inherit the film's look, technical QA, export

Every run writes `runs/<runId>/` and exports `outputs/<brief>/` with `final.mp4`, `traces.json` (full structured log of prompts, tool calls and decisions) and `creative_rationale.json` (why this film, in one artifact). A local web UI (Brief page, gallery, run inspector, mode comparison) is included.

## Install and run

The skill is a self-contained folder — no dependencies to install, nothing hosted.

1. Get it: build with `scripts/package-skill.sh` (writes `dist/recliner-skill.zip`). In a clone of this repo it is already installed at `.claude/skills/recliner`
2. Unzip to `~/.claude/skills/recliner/` (every workspace) or `<project>/.claude/skills/recliner/` (one project)
3. In the workspace you run from, create `.env` with `FAL_KEY=...`. Optional: `TAVILY_API_KEY` or `PARALLEL_API_KEY` (research), `JEV_API_KEY` (scoring), `OPENAI_API_KEY` (embedding-ranked world frames), `RECLINER_MIN_BALANCE` (fal spend floor in dollars, default 100, 0 turns it off)
4. Check the machine: `node ~/.claude/skills/recliner/bin/recliner.mjs doctor`. Required: Node 22+ and ffmpeg. Recommended: Blender, yt-dlp, rsvg-convert, Python 3.11+
5. In a local agent session (for example Claude Code) opened in that workspace:
   - `/recliner new content for <topic>` opens the Brief page (local, `127.0.0.1` only)
   - `/recliner path/to/brief.md --effort 2` runs headless
   - `/recliner brief1.md brief2.md --effort 2` runs several briefs in parallel

## Documentation

- [docs/CONTRACTS.md](docs/CONTRACTS.md) — run files, CLI commands and stage ids; the shared interface every stage obeys
- [docs/IMPLEMENTATION-REPORT.md](docs/IMPLEMENTATION-REPORT.md) — how the system works in detail
- [docs/DECISIONS.md](docs/DECISIONS.md) — design decisions and their reasons
- [docs/skill-based-harness.md](docs/skill-based-harness.md) — the original architecture proposal
- [docs/validation-cost-strategy.md](docs/validation-cost-strategy.md) — validation cost and orchestration strategy
- [docs/REHEARSAL.md](docs/REHEARSAL.md) / [docs/REVIEW.md](docs/REVIEW.md) — evaluation evidence and review notes
- [docs/PLAN.md](docs/PLAN.md) — delivery outline
- [skill/recliner/SKILL.md](skill/recliner/SKILL.md) — the skill's own orchestration instructions
- [skill/recliner/worlds/](skill/recliner/worlds/) — the world keyframe library: CC-BY frames, license provenance and product-slot descriptions

## Development

Tests: `node tests/test_world_library.mjs`, `node tests/test_social_evidence.mjs`, `node tests/test_modes.mjs`, `python3 -m pytest tests/`.

The repository uses pre-commit to catch secrets and basic lint/format problems:

```bash
python3 -m pip install --user pre-commit
brew install gitleaks  # or install the gitleaks binary another way
pre-commit install
```

`.env` is gitignored; do not commit fal, Tavily or model-provider keys.

## Origin

Built at the **No Slop Allowed** hackathon (36 Labs × fal, November 2026) by team recliner. The hackathon submission write-up is in [SUBMISSION.md](SUBMISSION.md); hidden-brief outputs and traces are under `outputs/`.
