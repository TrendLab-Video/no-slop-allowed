# Decisions

Short log of choices made during delivery. Newest last.

| Date | Decision | Why |
|---|---|---|
| 28 Nov | All work lands on `staging`; `main` only after team sign-off | Agreed with the team |
| 28 Nov | Skill is named `/recliner` | Matches the repo and team name |
| 28 Nov | Node 22, plain ES modules, no build step; Python only for Blender | Fastest to deliver and to run on a judge's machine |
| 28 Nov | A headless mode (`/recliner <brief file>`) sits beside the Brief page | Hackathon rule: a passed-in brief must run end to end without Q&A |
| 28 Nov | One run folder (`runs/<run-id>/`) is the only store; pages read its JSON directly | Shared storage, no second source of truth |
| 28 Nov | Compositor is an interface: ffmpeg first, Blender second | Blender is not installed on the build machine yet; the slice must not wait for it |
| 28 Nov | Scoring is an interface: Jev when a key is set, Haiku sub-agent otherwise | Brief item 9 |
| 28 Nov | Worker tasks run on Claude Opus 5.5 | Requested |

## Cross-team primitive review (post-hackathon, before clearing comparison repos)

Final mining pass over the four other teams' repos. Andreas (world keyframes, tiered repair) and Karan/Nicole (social evidence) are fully adopted. Sebastian's `whats-good`/`brand-extract` yielded these not-yet-adopted primitives, in priority order:

1. **Deterministic constraint sampling for creative diversity** (strongest find). Sebastian samples `{style, emotion, narrative_shape}` per concept in code from controlled palettes (35 styles x 15 emotions x 11 shapes), excluding combinations used in earlier runs — "models settle on the same few looks, and code-driven sampling is what keeps runs creatively diverse." Recliner currently *prompts* the LLM to avoid recent styles via style-memory; sampling constraints deterministically and handing them to the goal writer would guarantee diversity rather than hope for it. Adopt into the goals step: extend `style-memory.json` lookup into a sampler, palettes in the skill.
2. **Anchored critic scoring**. "Start at 3 and move only when you can point at a specific beat, frame or shot — unearned 4s and 5s make the critic useless." Cheap to adopt: add the anchor instruction plus per-criterion evidence requirement to validate-keyframe/clip/final steps, and `top_fix` — the single highest-impact change — alongside `steering`.
3. **Hard fails separate from weighted scores**. One hard fail rejects regardless of score. Recliner's mode gates are close; the remaining gap is a small hard-fail list for craft (unwatchable hook, product never readable) evaluated independently of the numeric score.
4. **Brand design tokens** (brand-extract). Extract `brand.json` — colours, typography, voice, distinctive assets — at reference time, not just product photos. Feed palette/typography into end-card composition and keyframe prompts so brand fidelity extends beyond the product's shape.
5. **Sound planned with the picture**. Sebastian's concepts carry a `sound_plan` (music character, key foley, silence moments) written at ideation time. Recliner writes `musicPrompt` late; moving sound intent into goals.md scene schema would make composition inherit deliberate audio design.

Not worth adopting: Tom's social-asset crawling (provenance useful, but superseded by the social-evidence system); Nicole's manual scan workflow (superseded). Andreas's failure-mode taxonomy detail beyond what repair-routing already encodes.

Comparison repos cleared after this capture; no further reference value remains in them.
