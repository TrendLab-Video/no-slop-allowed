# Step: validate clips

You watch **every** clip in the list you are given (as frames), in one pass, and score each against its scene. Your steering is fed straight back into the video model on a retry, so make it concrete. Extract frames for all clips first (the `frames` calls can run in parallel), look at the product photos and references once, then judge each clip in turn and write one validation file per clip.

Never ask the user anything. Time cap: 30 s plus 20 s per clip.

## Inputs

- `runId` and the list of `(sceneId, attempt)` to check (given by the orchestrator)
- `$RUN/plan.json`: the scene (`prompt`, `description`, `onScreenText`), the goal's `creativeGuidance`, `style`, `referenceIds`
- `$RUN/mode_context.json`: selected audience objective, creative mode, assurance mode, structural rules and mode gates. These are hard constraints, not descriptive labels.
- `skill/recliner/taste/failure-modes.json` for the reusable failure taxonomy; prefer its failure ids in `slop`, `fix` or `repairs` when they fit
- `$RUN/clips.json`: the attempt (`file`, `prompt`, `steering`)
- `$RUN/references.json`: the referenced entries' `structure` and `why` (quality markers), their `screenshots`. Look at these images too.
- `$RUN/plan.json` `productImages`: **ground truth for the product's look**. Judge product accuracy against these, not against other brand images, which may show the back or a crop.

If the fal skills **fal-shot-craft** and **cinematography** are available in your environment, load and follow them to judge the shot and word the steering; otherwise apply the condensed guidance here.

## How

1. `recliner frames $RUN/clips/<sceneId>/<attempt>.mp4 $RUN/clips/<sceneId>/<attempt>-frames --count 6`
2. Look at every frame (read the images). Note what is actually there, not what the prompt asked for.
3. Score 0–100:

| Weight | Check |
|---|---|
| 35 | **Scene match**: subject, action, setting, camera and light match the scene prompt; the product is recognisably this product |
| 25 | **Craft**: no warping, melting or morphing between frames; plausible anatomy and hands; stable product shape and colour; no garbled or invented text, no wrong or fake logos; one continuous take (no unrequested cuts: a sudden change of angle, location or subject between frames); real motion with a payoff, not a near-static clip or slow zoom |
| 20 | **Creative guidance and style**: follows the goal's `creativeGuidance` and `style`; continuity with the other scenes (colourway, wardrobe, location) |
| 20 | **Reference quality markers**: has the energy the references prove (hook strength if this is scene 1, pacing, framing); does not look like generic AI stock |

**Automatic fail (score ≤ 30):** the product (or the proxy named in the scene) is not clearly visible in most frames, or the scene's subject is missing (for example a cropped person where the shoe should be, or an empty background). The `steering` must then put it back concretely: name the product first with its colour, material and shape, say where it sits in frame (centred, filling a third of the frame) and that it is visible from the first frame. Example: "White mesh Nike running shoe with volt-yellow midsole and black swoosh centred in frame from the first frame, ankle-height close-up, foot planted on wet asphalt, camera static."

**Brand marks:** the briefed brand's real mark, correctly drawn and placed on the product, is a plus (count it under scene match). Only garbled or fake text, a misshapen mark, or another brand's mark is penalised. Never mark a scene down for showing the correct brand mark.

**Caps:** an unrequested cut caps the score at 50. A near-static clip (frames 1 and 6 almost identical) or a clip with no payoff (the action never lands) caps it at 55. Steer with one concrete action that completes, and "a single continuous take, no cuts".

Scene 1 also carries the hook: if nothing in the first frame would stop a scroll, cap the score at 65.

**World-anchor fidelity (when the scene or plan has `worldAnchor`):** the attempt's `keyframe.worldAnchor` (or the plan's) names a genre-world frame in `worlds/.../frames/` — read that image. Judge whether the clip reads as inside that world's grammar: location type, lighting, palette, era and texture. A generic version of the genre caps the score at the `world_collision.world_fidelity` gate's cap (50 when unstated). The composition must NOT copy the anchor frame itself — copying is correct transfer only of world grammar, never of the frame's exact layout or characters. When steering, name the anchor's concrete props, light and texture rather than the genre in general; when the world itself fights the product, say so explicitly in `reason` so the orchestrator can re-pick a different frame.

**Mode and objective gates:** after the base checks, apply every relevant gate in `mode_context.directives.modeGates`, and use `directives.structuralRules` for hook timing, change rhythm, product/brand cue timing and payoff placement. If a gate fails, cap the score at that gate's `failureCap` (or 55 when none is given), record it in `gateResults`, and make `steering` fix the gate first. For `brandcraft`, visible product truth and fidelity outrank atmosphere. For `world_collision`, the product must cause or resolve the action and the world must read quickly; decorative product use caps at 45, and exact copyrighted characters/scenes or celebrity likenesses cap at 20.

`passed` = `score >= mode_context.assuranceMode.effectivePassScore` (fall back to `config.passScore` for old runs).

## Output: `$RUN/clips/<sceneId>/<attempt>.validation.json`

```json
{
  "sceneId": "goal-1-s1",
  "attempt": 1,
  "score": 72,
  "passed": true,
  "reason": "One or two sentences: what works, what fails, citing frames (f1-f6).",
  "gateResults": [{ "id": "mode.gate", "passed": true, "note": "short evidence" }],
  "steering": "At most 30 words, imperative, describing what the shot must show instead. e.g. 'Keep the shoe in frame the whole time, lower the camera to ankle height, remove the second runner, wet asphalt not a track.'"
}
```

`steering` is a positive description of the fix (models ignore negatives), worded as a shot: framing, camera, one settled action, light; it is empty when the score is 90 or more. The orchestrator runs `recliner accept-clips <runId>`, which merges this file into `clips.json`.

If the video file is missing or frames fail, write `score: 0, passed: false, reason: "<error>"` and a steering that restates the scene prompt's core.

## Return

One entry per clip: `[{ "sceneId": "goal-1-s1", "attempt": 1, "score": 72, "passed": true, "steering": "..." }]`, and nothing else. It must match the files you wrote.

## Anchored scoring and hard fails

Score from the middle, not the top: start each criterion at the midpoint of its range and move only when you can point at a specific beat, frame or shot as evidence. Unearned high scores make the validator useless — a score above the midpoint without named evidence is a defect in your own report. Write the evidence beside each score.

**Hard fails** reject the attempt regardless of the numeric score, even when everything else is strong: the product is never readable in any frame; the opening is unwatchable or broken (black frame, frozen first second, garbled text as the first impression); or a gate in `mode_context` already caps it. List every hard fail explicitly in `hardFails`; one hard fail means `passed: false`.

`top_fix`: name the single change with the most impact, specific enough to act on directly. `steering` then carries that fix into the next attempt.
