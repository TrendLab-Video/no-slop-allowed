// Creative modes and audience objectives. The catalog files are data, not prompts pasted into code:
// every run resolves one concrete mode_context.json from them, and the step files treat it as a hard constraint.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson } from './store.mjs';
import { appendDecision } from './decisions.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const skillRoot = () => path.resolve(here, '..');
export const modesRoot = () => path.join(skillRoot(), 'modes');
export const tasteRoot = () => path.join(skillRoot(), 'taste');

function readJsonFile(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function loadObjectiveCatalog() {
  return readJsonFile(path.join(tasteRoot(), 'objectives.json'), { objectives: [] }).objectives || [];
}

export function loadModeCatalog() {
  let dirs = [];
  try { dirs = fs.readdirSync(modesRoot(), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch {}
  return dirs.map((id) => readJsonFile(path.join(modesRoot(), id, 'mode.json'), null)).filter(Boolean);
}

export const ASSURANCE_MODES = [
  { id: 'draft', label: 'Draft', description: 'Fastest path; minimum gates, still records fallbacks.' },
  { id: 'standard', label: 'Standard', description: 'Normal technical, objective and mode gates.' },
  { id: 'strict', label: 'Strict product truth', description: 'Product fidelity, provenance and objective gates are weighted more heavily.' },
  { id: 'audit', label: 'Audit / provenance', description: 'Standard gates plus richer causal evidence and provenance reporting.' },
];

const norm = (v) => String(v || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const textOf = (brief = {}) => [brief.promote, brief.objective, brief.notes, brief.videoType, brief.domain, brief.raw].filter(Boolean).join('\n').toLowerCase();

const OBJECTIVE_HINTS = {
  share: ['share', 'shared', 'viral', 'repost', 'send to', 'meme', 'pass it on', 'spread'],
  click_or_buy: ['buy', 'purchase', 'shop', 'order', 'click', 'sign up', 'signup', 'book', 'visit', 'conversion', 'sell', 'cta', 'download'],
  watch_to_end: ['watch to the end', 'completion', 'retention', 'story', 'narrative', 'film', 'journey'],
  like: ['like', 'loved', 'delight', 'entertain', 'charm', 'community', 'fun'],
  premium_desire: ['premium', 'luxury', 'aspirational', 'desire', 'covet', 'high-end', 'craft', 'crafted'],
  remember_brand: ['awareness', 'remember', 'recall', 'brand', 'recognise', 'recognize'],
};

const MODE_HINTS = {
  world_collision: ['collision', 'funny', 'comedy', 'meme', 'weird', 'absurd', 'unexpected', 'movie', 'scene', 'cinematic world', 'heist', 'documentary parody', 'sports broadcast', 'courtroom', 'space', 'viral', 'share'],
  brandcraft: ['craft', 'material', 'premium', 'luxury', 'fashion', 'beauty', 'hardware', 'object', 'packaging', 'product', 'design', 'food', 'drink', 'construction', 'provenance', 'trunk', 'device'],
};

function scoreHints(text, hints) {
  const out = {};
  for (const [id, words] of Object.entries(hints)) out[id] = words.reduce((n, w) => n + (text.includes(w) ? (w.length > 7 ? 2 : 1) : 0), 0);
  return out;
}

function bestHint(scores, fallback) {
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  return sorted.length && sorted[0][1] > 0 ? { id: sorted[0][0], reason: `brief language matched "${sorted[0][0].replace(/_/g, ' ')}"` } : { id: fallback, reason: `no strong brief signal; defaulted to ${fallback.replace(/_/g, ' ')}` };
}

export function inferAudienceObjective(brief = {}) {
  const scores = scoreHints(textOf(brief), OBJECTIVE_HINTS);
  // Shares are a stronger signal than generic brand language; premium desire beats remember_brand only
  // when the brief actually uses aspirational/craft language.
  if ((scores.share || 0) > 0) return { id: 'share', reason: 'brief explicitly asks for sharing or viral spread' };
  if ((scores.click_or_buy || 0) > 0) return { id: 'click_or_buy', reason: 'brief asks for a click, purchase, booking, visit or other action' };
  if ((scores.watch_to_end || 0) > 1) return { id: 'watch_to_end', reason: 'brief emphasises story, completion or retention' };
  if ((scores.premium_desire || 0) > 1) return { id: 'premium_desire', reason: 'brief emphasises premium desire, craft or aspiration' };
  if ((scores.like || 0) > 1) return { id: 'like', reason: 'brief emphasises entertainment or positive reaction' };
  return { id: 'remember_brand', reason: 'no stronger behavioural signal; defaulting to brand memory' };
}

export function inferCreativeMode(brief = {}, objectiveId = 'remember_brand') {
  const scores = scoreHints(textOf(brief), MODE_HINTS);
  if ((scores.world_collision || 0) > 1 || objectiveId === 'share') return { id: 'world_collision', reason: 'brief or objective rewards incongruity, comedy or social sharing' };
  if ((scores.brandcraft || 0) > 0 || objectiveId === 'premium_desire' || objectiveId === 'remember_brand') return { id: 'brandcraft', reason: 'brief is product/brand-led, so product truth and craft are the safest differentiators' };
  return { id: 'brandcraft', reason: 'no strong mode signal; defaulting to brandcraft' };
}


export function assurancePassScore(basePassScore = 70, assuranceId = 'standard') {
  const base = Number.isFinite(Number(basePassScore)) ? Number(basePassScore) : 70;
  const delta = { draft: -10, standard: 0, strict: 5, audit: 8 }[assuranceId] ?? 0;
  return Math.max(30, Math.min(95, base + delta));
}

const pick = (list, id) => list.find((x) => x.id === id) || null;

function explicitOrInferred(raw, validIds, infer, label) {
  const value = norm(raw);
  if (value && value !== 'auto') {
    if (validIds.has(value)) return { id: value, source: 'explicit', reason: `${label} selected by the user or run configuration` };
    const inferred = infer();
    return { ...inferred, source: 'inferred', reason: `unknown configured ${label} "${raw}"; ${inferred.reason}` };
  }
  const inferred = infer();
  return { ...inferred, source: 'inferred', reason: inferred.reason };
}

export function resolveModeContext(brief = {}, config = {}, { now = new Date().toISOString() } = {}) {
  const objectives = loadObjectiveCatalog();
  const modes = loadModeCatalog();
  const objectiveIds = new Set(objectives.map((o) => o.id));
  const modeIds = new Set(modes.map((m) => m.id));

  const objSel = explicitOrInferred(config.audienceObjective, objectiveIds, () => inferAudienceObjective(brief), 'audience objective');
  const modeSel = explicitOrInferred(config.creativeMode, modeIds, () => inferCreativeMode(brief, objSel.id), 'creative mode');
  const assuranceConfigured = norm(config.assuranceMode || '').replace(/_/g, '-');
  const assuranceValid = ASSURANCE_MODES.some((a) => a.id === assuranceConfigured);
  const assuranceId = assuranceValid ? assuranceConfigured : 'standard';
  const assuranceSource = assuranceConfigured ? (assuranceValid ? 'explicit' : 'default') : 'default';

  const audienceObjective = pick(objectives, objSel.id) || { id: objSel.id, label: objSel.id, gates: [], creativePriorities: [], structuralRules: {} };
  const creativeMode = pick(modes, modeSel.id) || { id: modeSel.id, label: modeSel.id, gates: [], hardConstraints: [], planningInstructions: {} };
  const assuranceMode = {
    ...ASSURANCE_MODES.find((a) => a.id === assuranceId),
    effectivePassScore: assurancePassScore(config.passScore, assuranceId),
  };

  return {
    artifact_type: 'mode_context',
    version: '0.1.0',
    created_at: now,
    selection: {
      audienceObjective: objSel,
      creativeMode: modeSel,
      assuranceMode: { id: assuranceMode.id, source: assuranceSource, reason: assuranceConfigured && !assuranceValid ? `unknown assurance mode "${config.assuranceMode}"; defaulted to standard` : assuranceMode.description },
    },
    audienceObjective,
    creativeMode,
    assuranceMode,
    directives: {
      objectiveGates: audienceObjective.gates || [],
      objectiveQuestions: audienceObjective.judgingQuestions || [],
      structuralRules: audienceObjective.structuralRules || {},
      modeConstraints: creativeMode.hardConstraints || [],
      modeGates: creativeMode.gates || [],
      planningInstructions: creativeMode.planningInstructions || {},
      repairStrategies: creativeMode.repairs || [],
    },
  };
}

export function compactModeContext(ctx) {
  if (!ctx) return null;
  return {
    audienceObjective: ctx.audienceObjective?.id || null,
    creativeMode: ctx.creativeMode?.id || null,
    assuranceMode: ctx.assuranceMode?.id || null,
    selection: ctx.selection || null,
  };
}

export function writeModeContext(runId, brief, config, overrides = {}) {
  const merged = { ...(config || {}), ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined && v !== null && v !== '')) };
  const ctx = resolveModeContext(brief, merged);
  writeJson(runId, 'mode_context.json', ctx);
  const compact = compactModeContext(ctx);
  appendDecision(runId, {
    name: 'resolve-mode-context',
    stage: 'brief',
    inputs: { configured: { audienceObjective: merged?.audienceObjective || 'auto', creativeMode: merged?.creativeMode || 'auto', assuranceMode: merged?.assuranceMode || 'standard' } },
    evidence: [
      `brief promote/objective: ${[brief?.promote, brief?.objective].filter(Boolean).join(' — ').slice(0, 240)}`,
      `audience objective selection: ${ctx.selection.audienceObjective.reason}`,
      `creative mode selection: ${ctx.selection.creativeMode.reason}`,
    ],
    decision: `run uses ${compact.audienceObjective} × ${compact.creativeMode} × ${compact.assuranceMode}`,
    consequence: 'goal writing, scoring, keyframe/clip/final validation and repair steering must apply this objective and mode as hard constraints',
    rationale: 'one explicit creative contract per run makes output differences intentional rather than prompt decoration',
    outputs: { modeContext: compact, file: 'mode_context.json' },
  });
  return ctx;
}

export const readModeContext = (runId) => readJson(runId, 'mode_context.json', null);
