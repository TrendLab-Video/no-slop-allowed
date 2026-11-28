// social-evidence: attach auditable small-account and comment evidence to one reference, then
// compute the deterministic socialEvidence block used by goals/scoring. Manual platform evidence is
// accepted because TikTok/Instagram often expose counts only in-session; unknowns remain null.
import fs from 'node:fs';
import { readJson, runPath } from '../../lib/store.mjs';
import { updateJson, appendTraceLocked } from '../../lib/lock.mjs';
import { enrichReference, parseCount } from '../../lib/social-evidence.mjs';
import { fetchVideoSocial, fetchAccountBaseline } from '../../lib/social-platform.mjs';

export const describe = 'social-evidence <runId> <referenceId> [-|patch.json] [--file f] [--fetch-comments] [--fetch-account] [--followers n] [--median-recent-views n] [--recent-sample-size n] [--comments-file f] [--transferable-mechanic text] [--brand-terms a,b]: attach/recompute social proof for a reference';

function targetFile(runId, refId, flagFile) {
  if (flagFile) return flagFile;
  const files = fs.existsSync(runPath(runId)) ? fs.readdirSync(runPath(runId)).filter((f) => /^references(\.[\w-]+)?\.json$/.test(f)) : [];
  return files.find((f) => (readJson(runId, f, {}).references || []).some((r) => r.id === refId)) || 'references.json';
}

const numberFlag = (flags, ...names) => {
  for (const name of names) {
    const n = parseCount(flags[name]);
    if (n != null) return n;
  }
  return null;
};

function readPatch(args, flags) {
  let text = '';
  if (args[0] === '-') text = fs.readFileSync(0, 'utf8');
  else if (args[0]) text = fs.readFileSync(args[0], 'utf8');
  else if (typeof flags.patch === 'string') text = fs.readFileSync(flags.patch, 'utf8');
  if (!text.trim()) return {};
  const json = JSON.parse(text);
  return json && typeof json === 'object' ? json : {};
}

function readCommentsFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  try {
    const json = JSON.parse(text);
    return Array.isArray(json) ? json : json.comments || json.commentEvidence || [];
  } catch {
    return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  }
}

function mergeDefined(target, patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (v !== undefined && v !== null) target[k] = v;
  }
  return target;
}

function brandTerms(flags, brief) {
  if (typeof flags['brand-terms'] === 'string') return flags['brand-terms'].split(',').map((s) => s.trim()).filter(Boolean);
  const words = String(brief.promote || '').split(/[^A-Za-z0-9]+/).filter((w) => w.length > 3 && !/^(with|from|brand|product|video|launch)$/i.test(w));
  return [brief.promote, ...words].filter(Boolean).slice(0, 8);
}

export default async function ([runId, refId, patchArg], flags) {
  if (!runId || !refId) throw new Error('Usage: social-evidence <runId> <referenceId> [-|patch.json] [--fetch-comments] [--fetch-account]');
  if (!readJson(runId, 'state.json')) throw new Error(`No run ${runId}`);
  const file = targetFile(runId, refId, typeof flags.file === 'string' ? flags.file : null);
  const brief = readJson(runId, 'brief.json', {});
  const patch = readPatch(patchArg ? [patchArg] : [], flags);
  const t0 = Date.now();
  let fetchResult = null;
  let fetchError = null;

  const before = (readJson(runId, file, {}).references || []).find((r) => r.id === refId);
  if (!before) throw new Error(`No reference ${refId} in ${file}`);

  let accountResult = null;
  if (flags['fetch-comments'] || flags['fetch-account']) {
    try {
      fetchResult = await fetchVideoSocial(before.url, before.platform, { comments: !!flags['fetch-comments'] });
      if (flags['fetch-account']) accountResult = await fetchAccountBaseline(fetchResult.accountEvidence?.accountUrl || before.accountEvidence?.accountUrl, before.url, { preferShorts: (before.structure?.durationSeconds || before.postInfo?.originalDurationSeconds || 999) <= 90 });
    } catch (err) {
      fetchError = err.message;
    }
  }

  let manualComments = [];
  if (Array.isArray(patch.commentEvidence)) manualComments = patch.commentEvidence;
  else if (Array.isArray(patch.comments)) manualComments = patch.comments;
  if (typeof flags['comments-file'] === 'string') manualComments = [...manualComments, ...readCommentsFile(flags['comments-file'])];

  const updated = updateJson(runId, file, { references: [] }, (doc) => {
    const ref = (doc.references || []).find((r) => r.id === refId);
    if (!ref) throw new Error(`No reference ${refId} in ${file}`);
    ref.metrics = { views: null, likes: null, comments: null, shares: null, ...(ref.metrics || {}) };
    mergeDefined(ref.metrics, fetchResult?.metrics || {});
    mergeDefined(ref.metrics, patch.metrics || {});
    ref.accountEvidence = { ...(ref.accountEvidence || {}) };
    mergeDefined(ref.accountEvidence, fetchResult?.accountEvidence || {});
    mergeDefined(ref.accountEvidence, accountResult || {});
    mergeDefined(ref.accountEvidence, patch.accountEvidence || {});
    for (const [flag, key] of [
      ['followers', 'followers'],
      ['median-recent-views', 'medianRecentViews'],
      ['median_recent_views', 'medianRecentViews'],
      ['recent-sample-size', 'recentViewsSampleSize'],
      ['recent_sample_size', 'recentViewsSampleSize'],
    ]) {
      const n = numberFlag(flags, flag);
      if (n != null) ref.accountEvidence[key] = n;
    }
    if (Array.isArray(patch.accountEvidence?.recentViews)) ref.accountEvidence.recentViews = patch.accountEvidence.recentViews;
    if (patch.accountEvidence?.basis) ref.accountEvidence.basis = patch.accountEvidence.basis;
    if (patch.transferableMechanic || flags['transferable-mechanic']) ref.transferableMechanic = patch.transferableMechanic || flags['transferable-mechanic'];
    if (fetchResult?.postInfo) ref.postInfo = { ...(ref.postInfo || {}), ...fetchResult.postInfo };
    const comments = manualComments.length ? manualComments : fetchResult?.commentEvidence;
    if (comments?.length) ref.commentEvidence = comments;
    const enriched = enrichReference(ref, { brandTerms: brandTerms(flags, brief) });
    Object.assign(ref, enriched);
    return doc;
  });

  const after = (updated.references || []).find((r) => r.id === refId);
  const social = after.socialEvidence || {};
  const out = {
    ok: true,
    file,
    referenceId: refId,
    signalScore: social.signalScore,
    evidenceStrength: social.evidenceStrength,
    accountMethod: social.account?.method,
    outperformanceMultiple: social.account?.outperformanceMultiple ?? null,
    commentSampleSize: social.comments?.sampleSize || 0,
    dominantIntents: social.comments?.dominantIntents || [],
    warnings: social.warnings || [],
    fetchedComments: fetchResult?.commentEvidence?.length || 0,
    fetchedAccountBaseline: accountResult?.recentViewsSampleSize || 0,
    fetchError,
  };
  appendTraceLocked(runId, {
    name: 'social-evidence',
    stage: 'references',
    inputs: { referenceId: refId, fetchComments: !!flags['fetch-comments'], file },
    tool_calls: fetchResult || fetchError ? [{ tool: 'yt-dlp', arguments: { url: before.url, comments: 25 }, result: fetchError ? { error: fetchError } : { comments: fetchResult.commentEvidence.length, followers: fetchResult.accountEvidence.followers, accountBaseline: accountResult?.recentViewsSampleSize || 0 } }] : [],
    outputs: out,
    duration_ms: Date.now() - t0,
    extra: {
      causal_shape: 'evidence → decision → consequence',
      evidence: social.summary || [],
      decision: `social proof for ${refId} marked ${social.evidenceStrength || 'unknown'} (${social.signalScore ?? 'n/a'})`,
      consequence: 'goals and scoring can now use within-account outperformance and objective-specific comment intent without treating unknown metrics as zero',
      fallback: fetchError ? `comment fetch unavailable: ${fetchError}` : null,
    },
  });
  return out;
}
