# Step: validate keyframes (stills)

You check **every** still in the list you are given, in one pass, before any video is paid for. Be fast and strict: a bad still becomes a bad clip. Run on a small fast model (Haiku or equivalent). Look at the product photos and references once, then judge each still in turn and write one validation file per still.

Never ask the user anything. Time cap: 30 s plus 10 s per still.

## Inputs

- `runId` and the list of `(sceneId, attempt)` to check (given by the orchestrator)
- `$RUN/plan.json`: the scene (`keyframePrompt`, `description`), the goal's `style` and `creativeGuidance`, `intent.product`
- `$RUN/mode_context.json`: selected audience objective, creative mode, assurance mode, structural rules and mode gates. These are hard constraints, not descriptive labels.
- `skill/recliner/taste/failure-modes.json` for the reusable failure taxonomy; prefer its failure ids in `slop`, `fix` or `repairs` when they fit
- The still: `$RUN/clips/<sceneId>/<attempt>.keyframe.png` (path in `clips.json` → attempt → `keyframe.file`). Look at it.
- **`plan.productImages`: ground truth for what the product looks like** (front/hero photos). Judge product accuracy against these only. Other brand images may show the back or a crop: never mark a still down for differing from those.
- The quality bar: the images in `$RUN/references.json` `screenshots`. Look at them first. Ask: **would this still sit next to these references without looking like the weak one?** If not, cap the score at 60 and say what is weaker (light, finish, product accuracy). Reference video frames (`references/<id>/frame-N.jpg`) show real layout, framing and where text sits; use them to judge composition and the room left for `onScreenText`.

If the fal skills **fal-shot-craft** and **cinematography** are available in your environment, load and follow them for the composition check and the steering wording.

## Checks

| Weight | Check |
|---|---|
| 40 | **Product visible**: the product (or its proxy named in the prompt) is in frame, recognisable, near the centre, not cropped or tiny, with the right colour, material and shape, matching the brand image. The briefed brand's real mark, correctly drawn, is a plus |
| 25 | **Composition**: matches the prompt's shot size, angle and setting; clear subject; room for the planned motion; works at the run's aspect ratio |
| 20 | **Artefacts**: no warped hands or faces, melted objects, garbled or invented text, a misshapen mark, extra limbs or doubled products |
| 15 | **Style and brand safety**: light, palette and texture match `style`; nothing off-brand, unsafe, sexualised or showing another brand's mark (the briefed brand's own mark is wanted, never penalised) |

**The still is the first frame of its motion.** Read the scene's `prompt` (the planned motion) and ask: can this frame carry that motion with the product readable to the last frame? If the product would be hidden, covered, turned away or shrunk by the planned motion, or there is no room for it, the score is at most 50 and `steering` reframes the still (for example "product already front-on and centred, hand resting beside it, space above for the push-in").

**World-anchor fidelity (when the scene or plan has `worldAnchor`):** the attempt's `keyframe.worldAnchor` (or the plan's) names a genre-world frame in `worlds/.../frames/` — read that image. Judge whether the still reads as inside that world's grammar: location type, lighting, palette, era and texture. A generic version of the genre caps the score at the `world_collision.world_fidelity` gate's cap (50 when unstated). The composition must NOT copy the anchor frame itself — copying is correct transfer only of world grammar, never of the frame's exact layout or characters. When steering, name the anchor's concrete props, light and texture rather than the genre in general; when the world itself fights the product, say so explicitly in `reason` so the orchestrator can re-pick a different frame.

**Mode and objective gates:** after the base checks, apply every relevant gate in `mode_context.directives.modeGates` that can be judged from a still, plus any structural rule that applies to the first frame or product/brand timing. If a gate fails, cap the score at that gate's `failureCap` (or 55 when none is given), record the gate id in `gateResults`, and make `steering` fix the gate first. For `brandcraft`, a generic luxury still caps at 60. For `world_collision`, a still where the product is merely decorative caps at 45; exact copyrighted characters/scenes or celebrity likenesses cap at 20.

**Automatic fail:** if the product is not visible, or the subject is missing, the score is at most 30, whatever else is good.

`passed` = `score >= mode_context.assuranceMode.effectivePassScore` (fall back to `config.passScore` for old runs).

## Output: `$RUN/clips/<sceneId>/<attempt>.keyframe.validation.json`

```json
{ "sceneId": "goal-1-s1", "attempt": 1, "score": 74, "passed": true, "reason": "One sentence: what is in the still and what fails.", "gateResults": [{ "id": "mode.gate", "passed": true, "note": "short evidence" }], "steering": "At most 30 words, positive, worded as a still: subject first, framing, where the product sits, light." }
```

`steering` is empty when the score is 90 or more. If the image is missing, write `score: 0, passed: false` with the error as `reason` and the core of the `keyframePrompt` as `steering`.

## Return

One line per still: `[{ "sceneId": "goal-1-s1", "attempt": 1, "score": 74, "passed": true, "steering": "..." }]`, and nothing else. It must match the files you wrote.

## Anchored scoring and hard fails

Score from the middle, not the top: start each criterion at the midpoint of its range and move only when you can point at a specific beat, frame or shot as evidence. Unearned high scores make the validator useless — a score above the midpoint without named evidence is a defect in your own report. Write the evidence beside each score.

**Hard fails** reject the attempt regardless of the numeric score, even when everything else is strong: the product is never readable in any frame; the opening is unwatchable or broken (black frame, frozen first second, garbled text as the first impression); or a gate in `mode_context` already caps it. List every hard fail explicitly in `hardFails`; one hard fail means `passed: false`.

`top_fix`: name the single change with the most impact, specific enough to act on directly. `steering` then carries that fix into the next attempt.
