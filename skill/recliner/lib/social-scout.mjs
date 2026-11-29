// Automated public-video scouting. Currently YouTube is the reliable automated path; TikTok and
// Instagram evidence can still be patched into references manually by the research agent.
import { searchYouTubePosts, fetchVideoSocial, fetchAccountBaseline } from './social-platform.mjs';
import { enrichReference } from './social-evidence.mjs';

const defined = (target, patch) => {
  for (const [k, v] of Object.entries(patch || {})) if (v !== undefined && v !== null) target[k] = v;
  return target;
};

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

async function enrichCandidate(candidate, { comments = false, brandTerms = [] } = {}) {
  const errors = [];
  let meta = null;
  try {
    meta = await fetchVideoSocial(candidate.url, 'youtube', { comments, maxComments: 25 });
  } catch (err) {
    errors.push(`metadata: ${err.message}`);
  }
  const accountUrl = meta?.accountEvidence?.accountUrl || candidate.accountEvidence?.accountUrl;
  let baseline = null;
  try {
    if (accountUrl) baseline = await fetchAccountBaseline(accountUrl, candidate.url, { preferShorts: (candidate.durationSeconds || 999) <= 90 });
  } catch (err) {
    errors.push(`account baseline: ${err.message}`);
  }
  const ref = {
    ...candidate,
    metrics: { ...(candidate.metrics || {}) },
    accountEvidence: { ...(candidate.accountEvidence || {}) },
    evidenceErrors: errors,
  };
  if (meta) {
    defined(ref.metrics, meta.metrics);
    defined(ref.accountEvidence, meta.accountEvidence);
    ref.postInfo = meta.postInfo;
    if (meta.commentEvidence?.length) ref.commentEvidence = meta.commentEvidence;
    if (!ref.title && meta.postInfo?.title) ref.title = meta.postInfo.title;
  }
  if (baseline) Object.assign(ref.accountEvidence, baseline);
  return enrichReference(ref, { brandTerms });
}

export function rankScoutCandidates(rows) {
  return rows.map((ref) => ({
    ...ref,
    socialRank: {
      signalScore: ref.socialEvidence?.signalScore ?? 0,
      evidenceStrength: ref.socialEvidence?.evidenceStrength || 'insufficient',
      smallAccount: ref.socialEvidence?.account?.smallAccount ?? null,
      smallAccountOutlier: ref.socialEvidence?.account?.smallAccountOutlier ?? false,
      withinAccountMultiple: ref.socialEvidence?.account?.method === 'within_account_median' ? ref.socialEvidence.account.outperformanceMultiple : null,
      followerMultiple: ref.socialEvidence?.account?.method === 'followers_fallback' ? ref.socialEvidence.account.outperformanceMultiple : null,
    },
  })).sort((a, b) =>
    Number(b.socialRank.smallAccountOutlier) - Number(a.socialRank.smallAccountOutlier)
    || (b.socialRank.signalScore - a.socialRank.signalScore)
    || ((b.metrics.views || 0) - (a.metrics.views || 0))
  );
}

export async function scoutYouTube(query, { max = 8, maxDurationSeconds = 90, concurrency = 4, commentsTop = 2, brandTerms = [] } = {}) {
  const t0 = Date.now();
  const found = await searchYouTubePosts(query, { max, maxDurationSeconds });
  const rows = await mapLimit(found, concurrency, async (candidate, index) => enrichCandidate(candidate, { comments: index < commentsTop, brandTerms }));
  const candidates = rankScoutCandidates(rows);
  return {
    provider: 'yt-dlp/youtube-search',
    query,
    limitations: [
      'Automated scan currently covers public YouTube only; TikTok/Instagram usually require signed-in or licensed access.',
      'Within-account medians use the most recent public channel videos and are approximate.',
      'High performance is evidence for audience response, not proof of fit for the brief; format and brand fit remain separate judgments.',
    ],
    searched: found.length,
    candidates,
    durationMs: Date.now() - t0,
  };
}
