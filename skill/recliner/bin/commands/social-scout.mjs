// social-scout: scan public YouTube posts for small-account outliers, then compute the same
// socialEvidence contract used by references, scoring and taste memory.
import { readJson, writeJson } from '../../lib/store.mjs';
import { appendTraceLocked } from '../../lib/lock.mjs';
import { scoutYouTube } from '../../lib/social-scout.mjs';

export const describe = 'social-scout <runId> "<query>" [--max 8] [--comments-top 2] [--max-duration 90] [--brand-terms a,b]: scan public YouTube for small-account social outliers and write social-scout.json';

export default async function ([runId, ...words], flags) {
  const query = words.join(' ').trim();
  if (!runId || !query) throw new Error('Usage: social-scout <runId> "<query>" [--max 8] [--comments-top 2]');
  if (!readJson(runId, 'state.json')) throw new Error(`No run ${runId}`);
  const brief = readJson(runId, 'brief.json', {});
  const brandTerms = typeof flags['brand-terms'] === 'string'
    ? flags['brand-terms'].split(',').map((s) => s.trim()).filter(Boolean)
    : [brief.promote].filter(Boolean);
  const t0 = Date.now();
  try {
    const out = await scoutYouTube(query, {
      max: Number(flags.max) || 8,
      maxDurationSeconds: Number(flags['max-duration']) || 90,
      commentsTop: flags['comments-top'] === undefined ? 2 : (Number(flags['comments-top']) || 0),
      brandTerms,
    });
    const slim = {
      ...out,
      candidates: out.candidates.map((c) => ({
        id: c.id,
        title: c.title,
        url: c.url,
        platform: c.platform,
        durationSeconds: c.durationSeconds,
        searchRank: c.searchRank,
        metrics: c.metrics,
        accountEvidence: c.accountEvidence,
        commentEvidence: c.commentEvidence || [],
        socialEvidence: c.socialEvidence,
        evidenceErrors: c.evidenceErrors || [],
      })),
    };
    writeJson(runId, 'social-scout.json', slim);
    appendTraceLocked(runId, {
      name: 'social-scout',
      stage: 'references',
      model: 'yt-dlp',
      inputs: { query, max: Number(flags.max) || 8, commentsTop: flags['comments-top'] === undefined ? 2 : (Number(flags['comments-top']) || 0) },
      tool_calls: [{ tool: 'yt-dlp', arguments: { query }, result: { searched: out.searched, candidates: out.candidates.length } }],
      outputs: {
        candidates: out.candidates.map((c) => ({ title: c.title, url: c.url, signalScore: c.socialRank.signalScore, evidenceStrength: c.socialRank.evidenceStrength, smallAccountOutlier: c.socialRank.smallAccountOutlier, outperformanceMultiple: c.socialRank.withinAccountMultiple ?? c.socialRank.followerMultiple })),
        file: 'social-scout.json',
        limitations: out.limitations,
      },
      duration_ms: Date.now() - t0,
      extra: {
        causal_shape: 'evidence → decision → consequence',
        evidence: out.candidates.slice(0, 3).flatMap((c) => c.socialEvidence?.summary || []).slice(0, 5),
        decision: `ranked ${out.candidates.length} public YouTube candidates by small-account outperformance and engagement quality`,
        consequence: 'the references agent can choose socially proven posts with explicit account baselines instead of relying on raw viral counts',
      },
    });
    return {
      ok: true,
      file: 'social-scout.json',
      searched: out.searched,
      candidates: slim.candidates.slice(0, 8).map((c) => ({
        title: c.title,
        url: c.url,
        durationSeconds: c.durationSeconds,
        views: c.metrics?.views ?? null,
        accountMedianViews: c.accountEvidence?.medianRecentViews ?? null,
        followers: c.accountEvidence?.followers ?? null,
        outperformanceMultiple: c.socialEvidence?.account?.outperformanceMultiple ?? null,
        smallAccountOutlier: c.socialEvidence?.account?.smallAccountOutlier ?? false,
        signalScore: c.socialEvidence?.signalScore ?? null,
        evidenceStrength: c.socialEvidence?.evidenceStrength || 'insufficient',
        warnings: c.socialEvidence?.warnings || [],
      })),
      limitations: out.limitations,
    };
  } catch (err) {
    appendTraceLocked(runId, { name: 'social-scout', stage: 'references', model: 'yt-dlp', inputs: { query }, outputs: { error: err.message }, duration_ms: Date.now() - t0, extra: { fallback: 'use web search plus manual social-evidence patches' } });
    throw new Error(`${err.message} (fall back to web search plus manual social-evidence patches)`);
  }
}
