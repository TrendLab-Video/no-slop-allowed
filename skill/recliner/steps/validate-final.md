# Step: validate the final video

You judge one composed video the way a sharp creative director and a scrolling viewer would, and turn criticism into repairs the orchestrator can run.

Never ask the user anything. Time cap: 2 minutes, or 15% of `config.timeBudgetMinutes` if that is less (minimum 30 s).

## Inputs

- `runId`, `attempt` (the newest entry in `$RUN/result.json`, or the one you were given)
- `$RUN/brief.json`, `$RUN/plan.json` (goal, scenes, `creativeThesis`, `realWorldGrounding`, `creativeGuidance`, `intent` if present), `$RUN/references.json`, `$RUN/clips.json` (accepted attempts and their scores)
- `$RUN/mode_context.json`: selected audience objective, creative mode, assurance mode, structural rules, objective gates and mode gates. Judge the film against this contract.
- `skill/recliner/taste/failure-modes.json` for the reusable failure taxonomy; prefer its failure ids in `slop`, `fix` or `repairs` when they fit

If the fal skills **fal-video-production** (its review of the finished ad), **video-compositing** and **fal-motion-graphics** are available in your environment, load and follow them for this review; otherwise apply the condensed checks below.

## How

1. `recliner frames $RUN/compositions/<attempt>/final.mp4 $RUN/compositions/<attempt>/frames --count 12`
2. Look at `plan.productImages` first: they are **ground truth for the product's look** (other brand images may be partial; never penalise correct details that match `productImages`). Then the reference images (`screenshots` in `references.json`), then every frame in order, then frame 1 alone: that is the hook. The references are the quality bar: **would this video sit next to them without looking like the weak one?** If not, `craft` and `originality` are at most 60; say which reference it falls short of and how. Reference video frames (`references/<id>/frame-N.jpg`) and their measured `structure` (duration, cuts, seconds per shot) show real layout, framing, text placement and pacing: compare against them.
   **Scene boundaries are hard cuts by design.** A frame that falls on or next to a cut (two scenes blended, a sudden change of subject, a flash of the next shot) is a transition, not an artefact: never count it as a slop hit or a craft fault. Judge each scene on its own frames.
3. Run the anti-slop checklist. Each item that applies is a slop hit; cite the frame:
   - generic AI visual clichés (glossy abstract 3D, neon gradients, floating product in a void, lens-flare everything)
   - visuals that could belong to any brand; no clear link between product and visual concept
   - no real-world grounding or verifiable detail: the piece is atmosphere without product truth, real UI/workflow detail, real data, physical specificity or documented brand facts
   - no compressible creative thesis: after watching, the viewer cannot say what the piece is about in one specific sentence
   - meaningless buzzwords or empty motivational copy in on-screen text
   - weak or delayed hook (nothing arresting in the first second; product or stakes not established early)
   - repetitive shots or pacing; every shot the same length and framing
   - illegible typography, text outside safe areas, text over busy backgrounds
   - awkward AI-generated hands or faces, garbled or invented text, misshapen or wrong logos (the briefed brand's real mark on the product is correct and is never a hit); morphing objects
   - scenes that set something up and never pay it off; no product hero beat where the product and mark are unmistakable
   - an end card that looks like a generic template: it shares no palette, texture, typography energy, product presence or reference-native language with the film before it
   - default "slow zoom over a generated image" energy
   - stock-like people, perfect-smile crowds
   - output that looks like a template rather than a response to this brief
   Production checks (fal-video-production, video-compositing, fal-motion-graphics, condensed; each failure costs `craft` 10):
   - one consistent voice; music ducked under any voiceover; no silent gaps or abrupt audio cuts
   - text legible, one element at a time, inside the safe area, on screen long enough to read
   - cuts land on beats or actions; no repeated or near-identical shots
   - an end card with the product's real name, set in type, that visually belongs to the film: normally built from the final frame or product texture, inheriting the established palette and typography rather than dropping to a neutral template
4. Apply the mode contract before scoring. For every gate in `mode_context.directives.objectiveGates` and `mode_context.directives.modeGates`, write a `gateResults` entry with pass/fail and one piece of frame evidence. A failed gate caps the overall score at that gate's `failureCap` when present (otherwise 55). Also check the objective's `structuralRules`: hook timing, product/brand cue timing, change rhythm, payoff placement and CTA requirement. In `audit` or `strict` assurance, treat product-truth, causal-product and brand-memory failures as harder caps than craft polish.
5. Score each part 0–100, then the overall score:

```text
score = 0.20 hook + 0.20 briefFit + 0.20 objectiveModeFit + 0.15 craft + 0.15 originality + 0.10 slop
```

`objectiveModeFit` is high only when the film plausibly produces the selected viewer behaviour *and* satisfies the creative mode's core mechanism. `slop` is 100 with no hits, minus 15 per hit (minimum 0). `briefFit` checks that it promotes this product toward `brief.objective` on `brief.platform`, carries the goal's message and expresses the `creativeThesis` through the planned `realWorldGrounding`.

`passed` = `score >= mode_context.assuranceMode.effectivePassScore` (fall back to `config.passScore` for old runs).

## Output: `$RUN/compositions/<attempt>/validation.json`

```json
{
  "id": "<result id from result.json>",
  "attempt": 1,
  "score": 68,
  "passed": false,
  "reason": "Two sentences: the verdict and the biggest problem.",
  "breakdown": { "hook": 55, "briefFit": 80, "objectiveModeFit": 60, "craft": 70, "originality": 65, "slop": 70 },
  "gateResults": [{ "id": "objective_or_mode.gate", "passed": false, "evidence": "frame or timestamp evidence", "cap": 55 }],
  "slopHits": [{ "item": "weak or delayed hook", "frame": "f1", "note": "opens on empty road; shoe appears at f3" }],
  "biggestProblem": "Opening shot does not establish the product.",
  "repairs": [
    { "sceneId": "goal-1-s1", "steering": "At most 30 words: what this shot must show instead." }
  ]
}
```

`repairs` lists at most 2 scenes, worst first, and is empty when the score passes. Each repair is a clip regeneration with steering (the orchestrator runs `generate-clips --scene <sceneId> --steering`), so only list problems a new clip can fix. The orchestrator runs `recliner rank <runId>`, which merges this file into `result.json`.

If the video is missing or frames fail, write `score: 0, passed: false` with the error as `reason` and empty `repairs`.

## Return

`{ "score": 68, "passed": false, "repairs": [...] }` and nothing else.

## Anchored scoring and hard fails

Score from the middle, not the top: start each criterion at the midpoint of its range and move only when you can point at a specific beat, frame or shot as evidence. Unearned high scores make the validator useless — a score above the midpoint without named evidence is a defect in your own report. Write the evidence beside each score.

**Hard fails** reject the attempt regardless of the numeric score, even when everything else is strong: the product is never readable in any frame; the opening is unwatchable or broken (black frame, frozen first second, garbled text as the first impression); or a gate in `mode_context` already caps it. List every hard fail explicitly in `hardFails`; one hard fail means `passed: false`.

`top_fix`: name the single change with the most impact, specific enough to act on directly. `steering` then carries that fix into the next attempt.
