// Deterministic creative-constraint sampling. Models settle on the same few looks when asked to be
// creative; sampling the skeleton in code is what guarantees diversity across goals and across runs.
// Dimensions mirror styleTags in the goals contract, so style-memory exclusion falls out naturally.
import { mulberry32 } from './world-library.mjs';

export const PALETTES = {
  modality: ['product-macro', 'athlete-talent', 'human-slice', 'ui-workflow', 'world-scene', 'transformation', 'tutorial-demo', 'testimonial-voice', 'documentary-observation', 'inanimate-protagonist'],
  hookType: ['physical-action', 'visual-incongruity', 'bold-claim', 'mid-action-entry', 'reveal-tease', 'sound-first', 'scale-shock'],
  emotion: ['exhilaration', 'warmth', 'awe', 'amusement', 'pride', 'longing', 'curiosity', 'calm-confidence', 'mischief', 'tenderness'],
  narrativeShape: ['problem-transformation', 'journey-arrival', 'reveal-crescendo', 'slice-of-life', 'ritual-process', 'collision-resolution', 'escalation-payoff', 'quiet-observation', 'countdown', 'loop-return'],
  palette: [
    ['ivory', 'caramel', 'black'], ['sodium orange', 'pre-dawn blue', 'black'], ['acid green', 'concrete grey', 'white'],
    ['dusty rose', 'walnut brown', 'cream'], ['electric blue', 'charcoal', 'silver'], ['terracotta', 'sage', 'bone'],
    ['crimson', 'midnight', 'gold'], ['teal', 'sand', 'rust'], ['lavender', 'ink', 'copper'],
    ['mustard', 'navy', 'off-white'], ['forest green', 'blush', 'brass'], ['ice blue', 'slate', 'coral'],
  ],
  pacing: ['three hard-cut takes', 'single continuous take', 'slow push then accelerating cuts', 'staccato micro-cuts with one long hold', 'two long tactile takes', 'rhythmic cuts on the beat'],
  cameraLanguage: ['macro push-in to restrained orbit', 'low static to handheld follow', 'locked-off wide to intimate close', 'top-down controlled precision', 'drifting observational float', 'over-shoulder handheld intimacy'],
  musicGenre: ['sparse percussion', 'warm analog synth', 'dark garage pulse', 'ambient piano', 'acoustic folk textures', 'cinematic string pulse', 'lo-fi beat', 'silence forward with foley'],
};

const overlap = (a, b) => a.filter((w) => b.includes(w)).length;
const norm = (v) => String(v || '').toLowerCase().trim();

// Sample n distinct constraint skeletons, excluding combinations recent runs already used:
// no modality+hookType pair from the last 3 memory entries, no palette sharing 2+ colour words
// with them, and no repeated modality across the sample itself beyond one repeat per 5 goals.
export function sampleConstraints(n, memoryEntries = [], { seed = 1 } = {}) {
  const rng = mulberry32(seed);
  const recent = memoryEntries.slice(0, 3);
  const bannedPairs = new Set(recent.map((e) => `${norm(e.modality)}|${norm(e.hookType)}`));
  const bannedPalettes = recent.map((e) => (e.palette || []).map(norm));
  const picks = [], usedKeys = new Set(), modalityCount = {};
  let guard = 0;
  while (picks.length < n && guard++ < 500) {
    const pick = {};
    for (const [dim, values] of Object.entries(PALETTES)) {
      pick[dim] = values[Math.floor(rng() * values.length)];
    }
    const key = `${pick.modality}|${pick.hookType}|${pick.emotion}|${pick.narrativeShape}`;
    if (usedKeys.has(key)) continue;
    if (bannedPairs.has(`${norm(pick.modality)}|${norm(pick.hookType)}`)) continue;
    if (bannedPalettes.some((bp) => overlap(pick.palette.map(norm), bp) >= 2)) continue;
    if ((modalityCount[pick.modality] || 0) >= Math.max(1, Math.floor(n / 4))) continue;
    usedKeys.add(key);
    modalityCount[pick.modality] = (modalityCount[pick.modality] || 0) + 1;
    picks.push({ index: picks.length + 1, ...pick });
  }
  return picks;
}
