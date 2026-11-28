// World keyframe library: curated genre-world frames with product-slot descriptions, plus
// deterministic ranking and seeded weighted sampling for run-to-run variety.
//
// Design lineage: the frame-as-anchor approach (a real cinematic frame anchors composition, light
// and era so the generation model continues rather than invents), adapted for rights cleanliness:
// frames must carry license provenance, and generation uses them as conditioning references for
// original compositions rather than literally continuing copyrighted footage.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { skillRoot } from './modes.mjs';

export const worldsRoot = () => path.join(skillRoot(), 'worlds');
const readJsonFile = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };

// ---------------------------------------------------------------- library loading

// One flattened, usable frame record per frames.json entry. Frames without descriptions are
// excluded: an undescribed frame cannot be ranked, selected or prompted with, so it is not
// really in the library yet.
export function loadWorldLibrary(root = worldsRoot()) {
  const frames = [];
  let dirs = [];
  try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return { worlds: [], frames }; }
  for (const dir of dirs) {
    const worldDir = path.join(root, dir.name);
    const world = readJsonFile(path.join(worldDir, 'world.json'), null);
    const catalog = readJsonFile(path.join(worldDir, 'frames.json'), null);
    if (!world || !catalog) continue;
    for (const [fid, meta] of Object.entries(catalog.frames || {})) {
      if (!meta.description || /^pending/i.test(meta.description) || meta.usable === false) continue;
      const file = path.join('worlds', dir.name, 'frames', meta.file || `${fid}.jpg`).replaceAll(path.sep, '/');
      frames.push({
        id: `${dir.name}/${fid}`,
        frameId: fid,
        world: dir.name,
        worldLabel: world.label || dir.name,
        file,
        absoluteFile: path.join(skillRoot(), file),
        shotType: meta.shotType || null,
        description: meta.description,
        mood: meta.mood || null,
        era: meta.era || world.era || null,
        productSlot: meta.productSlot || null,
        characters: meta.characters || [],
        genreGrammar: world.genreGrammar || [],
        worldNotes: world.usageNotes || null,
        source: meta.source || catalog.source || null,
        license: world.license || catalog.license || null,
      });
    }
  }
  const worlds = [...new Set(frames.map((f) => f.world))];
  return { worlds, frames };
}

// ---------------------------------------------------------------- lexical ranking (BM25)

const STOP = new Set(('a an the and or of in on at to for with without by from into over under is are was were be been ' +
  'it its this that these those there here as if then than so such not no do does did can could will would should ' +
  'he she they we you i his her their our your my me him them us one two new old').split(' '));

export function tokenize(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/).filter((t) => t.length > 1 && !STOP.has(t));
}

// Small genre synonym expansion so a brief saying "heist" still matches "control room" vocabulary loosely.
const SYNONYMS = {
  heist: ['robbery', 'caper', 'steal', 'crew', 'vault'],
  epic: ['grand', 'sweeping', 'vast', 'monumental'],
  funny: ['comic', 'comedy', 'slapstick', 'absurd', 'playful'],
  scifi: ['sci', 'science', 'fiction', 'future', 'futuristic', 'robot', 'space', 'technology'],
  fantasy: ['magic', 'quest', 'mythic', 'dragon', 'medieval'],
  documentary: ['documentary', 'observational', 'interview', 'archive'],
  retro: ['vintage', 'period', 'classic', 'old'],
  chaos: ['chaotic', 'panic', 'frantic', 'disaster'],
  adventure: ['journey', 'expedition', 'quest', 'travel'],
};

function expandTokens(tokens) {
  const out = [...tokens];
  for (const t of tokens) if (SYNONYMS[t]) out.push(...SYNONYMS[t]);
  return out;
}

function docTokens(frame) {
  return expandTokens(tokenize([
    frame.description, frame.mood, frame.era, frame.productSlot,
    (frame.characters || []).join(' '), (frame.genreGrammar || []).join(' '), frame.worldLabel,
  ].filter(Boolean).join(' ')));
}

// BM25 over the frame corpus: exact, deterministic, no keys or network. On a corpus of dozens to a
// few hundred frames it is competitive with embeddings for genre/vibe matching, and it is testable.
export function bm25Rank(frames, query) {
  const docs = frames.map(docTokens);
  const avgDl = docs.reduce((a, d) => a + d.length, 0) / Math.max(1, docs.length);
  const df = {};
  for (const d of docs) for (const t of new Set(d)) df[t] = (df[t] || 0) + 1;
  const qTerms = expandTokens(tokenize(query));
  const k1 = 1.4, b = 0.75, N = frames.length;
  return frames.map((frame, i) => {
    let score = 0;
    const d = docs[i];
    for (const t of qTerms) {
      const f = d.filter((x) => x === t).length;
      if (!f) continue;
      const idf = Math.log(1 + (N - (df[t] || 0) + 0.5) / ((df[t] || 0) + 0.5));
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.length / avgDl));
    }
    return { frame, score: +score.toFixed(4) };
  }).sort((x, y) => y.score - x.score);
}

// ---------------------------------------------------------------- optional embeddings

// OpenAI text-embedding-3-small, cached in worlds/.embeddings.json keyed by description hash.
// Only used when OPENAI_API_KEY is set; any failure falls back to BM25 silently so a run never
// blocks on ranking.
const EMBED_CACHE = () => path.join(worldsRoot(), '.embeddings.json');
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

async function embedTexts(texts) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY is not set');
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: 'text-embedding-3-small', input: texts }),
  });
  if (!res.ok) throw new Error(`embeddings ${res.status}: ${(await res.text()).slice(0, 120)}`);
  const data = await res.json();
  return data.data.map((d) => d.embedding);
}

export async function embeddingRank(frames, query) {
  const cache = readJsonFile(EMBED_CACHE(), { vectors: {} });
  const keyOf = (t) => sha(t);
  const frameText = (f) => [f.description, f.mood, f.era, f.productSlot, (f.genreGrammar || []).join(' ')].filter(Boolean).join(' ');
  const texts = frames.map(frameText);
  const missing = texts.filter((t) => !cache.vectors[keyOf(t)]);
  if (!cache.vectors[keyOf(query)]) missing.push(query);
  const unique = [...new Set(missing)];
  if (unique.length) {
    const fresh = await embedTexts(unique);
    unique.forEach((t, i) => { cache.vectors[keyOf(t)] = fresh[i]; });
    try { fs.writeFileSync(EMBED_CACHE(), JSON.stringify(cache)); } catch {}
  }
  const q = cache.vectors[keyOf(query)];
  const cos = (a, b) => { let d = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return d / (Math.sqrt(na) * Math.sqrt(nb) || 1); };
  return frames.map((frame, i) => ({ frame, score: +cos(q, cache.vectors[keyOf(texts[i])]).toFixed(4) }))
    .sort((x, y) => y.score - x.score);
}

export async function rankFrames(frames, query, { method } = {}) {
  if (method !== 'bm25' && process.env.OPENAI_API_KEY) {
    try { return { method: 'embedding', ranked: await embeddingRank(frames, query) }; } catch {}
  }
  return { method: 'bm25', ranked: bm25Rank(frames, query) };
}

// ---------------------------------------------------------------- seeded weighted sampling

// mulberry32: tiny deterministic PRNG so --seed reproduces an offer exactly.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Efraimidis-Spirakis weighted sampling without replacement over the top `pool` frames,
// weight decreasing with rank; then capped per world so one film cannot dominate an offer.
// The returned offer is shuffled so list order never biases the planner.
export function offerFrames(ranked, { seed = 1, n = 12, pool = 24, perWorld = 4 } = {}) {
  const rng = mulberry32(seed);
  const per = {};
  const eligible = [];
  for (const { frame, score } of ranked) {
    if ((per[frame.world] || 0) >= perWorld) continue;
    per[frame.world] = (per[frame.world] || 0) + 1;
    eligible.push({ frame, score, rank: eligible.length });
    if (eligible.length >= pool) break;
  }
  const keyed = eligible.map((e) => {
    const weight = Math.max(0.05, (pool - e.rank) / pool) + Math.max(0, e.score) * 0.15;
    return { ...e, key: Math.pow(rng(), 1 / weight) };
  }).sort((a, b) => b.key - a.key);
  const offer = keyed.slice(0, n).map(({ frame, score }) => ({ ...frame, match: score }));
  for (let i = offer.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [offer[i], offer[j]] = [offer[j], offer[i]]; }
  return offer;
}

// The query a frame offer is ranked against: brief language plus mode vocabulary.
export function briefQuery(brief = {}, modeContext = null) {
  const mode = modeContext?.creativeMode?.id;
  const objective = modeContext?.audienceObjective?.id;
  return [
    brief.promote, brief.objective, brief.notes, brief.domain, brief.videoType, brief.raw,
    mode === 'world_collision' ? 'genre world cinematic comedy incongruity narrative scene characters' : '',
    objective === 'share' ? 'surprising funny memorable escalation payoff' : '',
  ].filter(Boolean).join('\n');
}

// Full selection: load library, rank, offer. Pure except for the optional embedding fetch.
export async function selectWorldFrames(brief, modeContext, { seed = 1, n = 12, pool = 24, perWorld = 4, method } = {}) {
  const { frames } = loadWorldLibrary();
  if (!frames.length) return { method: 'none', offer: [], librarySize: 0, warning: 'world library is empty; run world-extract to add frames' };
  const query = briefQuery(brief, modeContext);
  const { method: used, ranked } = await rankFrames(frames, query, { method });
  const offer = offerFrames(ranked, { seed, n, pool, perWorld });
  return { method: used, query: query.slice(0, 300), offer, librarySize: frames.length, worlds: [...new Set(frames.map((f) => f.world))] };
}
