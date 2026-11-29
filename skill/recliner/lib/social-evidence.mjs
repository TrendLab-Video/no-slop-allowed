// Social performance evidence for references. The point is not "viral means good"; it is
// small-account outperformance plus specific audience behaviour, with unknowns kept explicit.
// Everything here is deterministic so the agent's web research can be audited and replayed.

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const round = (n, digits = 3) => Number.isFinite(n) ? +n.toFixed(digits) : null;

export function parseCount(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = String(v).trim().replace(/,/g, '').match(/^([\d.]+)\s*([kmb])?$/i);
  if (!m) return null;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1;
  return Math.round(Number(m[1]) * mult);
}

export function normaliseMetrics(metrics = {}) {
  const out = {};
  for (const k of ['views', 'likes', 'comments', 'shares', 'reposts', 'saves']) out[k] = parseCount(metrics[k]);
  return out;
}

const median = (xs) => {
  const vals = xs.map(parseCount).filter((n) => n != null).sort((a, b) => a - b);
  if (!vals.length) return null;
  const mid = Math.floor(vals.length / 2);
  return vals.length % 2 ? vals[mid] : Math.round((vals[mid - 1] + vals[mid]) / 2);
};

export function normaliseAccountEvidence(account = {}, postInfo = {}) {
  const recent = Array.isArray(account.recentViews) ? account.recentViews.map(parseCount).filter((n) => n != null) : [];
  const medianRecentViews = parseCount(account.medianRecentViews) ?? median(recent);
  return {
    handle: account.handle || postInfo.uploader || postInfo.channel || null,
    accountUrl: account.accountUrl || postInfo.channelUrl || null,
    followers: parseCount(account.followers) ?? parseCount(postInfo.channelFollowers),
    medianRecentViews,
    recentViewsSampleSize: parseCount(account.recentViewsSampleSize) ?? (recent.length || null),
    recentViews: recent.length ? recent : undefined,
    basis: account.basis || (medianRecentViews ? 'agent-collected account baseline' : null),
  };
}

const WORD = (s) => String(s || '').toLowerCase();
const has = (text, re) => re.test(text);
const wordCount = (text) => (String(text).trim().match(/\S+/g) || []).length;

// Small controlled taxonomy. Multiple labels can apply; primaryIntent follows the first useful
// high-signal label. Brand recall needs explicit brand/product terms so it is not guessed.
export function classifyComment(input, { brandTerms = [] } = {}) {
  const raw = typeof input === 'string' ? input : input?.text || input?.comment || '';
  const text0 = String(raw).replace(/\s+/g, ' ').trim();
  const text = WORD(text0);
  const terms = brandTerms.map((t) => WORD(t).trim()).filter((t) => t.length > 2);
  const labels = [];
  const add = (label) => { if (!labels.includes(label)) labels.push(label); };

  if (!text0 || /^(check my|dm me|promo|crypto|forex|follow back|free followers)\b/.test(text) || /^[\p{Extended_Pictographic}\p{Emoji_Component}\s]+$/u.test(text0)) add('spam_or_low_information');
  if (/\b(send(ing)? this|share[sd]?\b|shared this|tag(ged|ging)?\b|group chat|show (this )?to|stitch|duet|remix)\b/.test(text) || /@[\w.]{2,}/.test(text)) add('share_intent');
  if (/\bwhere (can|do|did).*(buy|get|order)|\bhow much\b|\bprice\b|\bcost\b|\blink\b|\bshop\b|\border(ed)?\b|\bavailable\b|\bsold out\b|\bdiscount\b/.test(text)) add('purchase_intent');
  if (terms.some((t) => text.includes(t))) add('brand_recall');
  if (/\b(ending|end of the video|payoff|plot twist|didn.?t expect|did not expect|wait for it|final reveal|reveal|watched (it )?(to|till|until) the end|last second)\b/.test(text)) add('payoff_reaction');
  if (/\b(craft|material|stitching?|leather|wood|metal|brass|detail|quality|design|colour grading|color grading|cinematography|lighting|texture|construction)\b/.test(text)) add('craft_appreciation');
  if (/\b(relatable|so me|feel seen|same here|every time|too real|accurate|that.?s me|this is me)\b/.test(text)) add('relatability');
  if (/\b(confused|don.?t understand|do not understand|missing something|what does this mean|why is|what is happening)\b/.test(text)) add('confusion');
  if (/\b(ad again|another ad|keep seeing this|sponsored|tired of seeing|enough (of )?this ad|why am i seeing)\b/.test(text)) add('ad_fatigue');
  if (/^(nice|cool|love (it|this)|amazing|great|beautiful|fire|awesome|perfect|wow)[\s!.❤️🔥]*$/i.test(text0) || wordCount(text0) <= 2) add('generic_praise');

  const priority = ['share_intent', 'purchase_intent', 'brand_recall', 'payoff_reaction', 'craft_appreciation', 'relatability', 'confusion', 'ad_fatigue', 'generic_praise', 'spam_or_low_information'];
  const primaryIntent = priority.find((p) => labels.includes(p)) || (text0 ? 'unclassified' : 'spam_or_low_information');
  const meaningful = text0.length >= 8 && !['generic_praise', 'spam_or_low_information', 'unclassified'].includes(primaryIntent);
  const usefulness = meaningful ? 'high' : primaryIntent === 'confusion' || primaryIntent === 'ad_fatigue' ? 'medium' : 'low';
  return {
    text: text0,
    likes: typeof input === 'object' ? parseCount(input.likes ?? input.like_count) : null,
    author: typeof input === 'object' ? input.author || null : null,
    labels,
    primaryIntent,
    meaningful,
    usefulness,
  };
}

const OBJECTIVE_FOR = {
  share_intent: 'share',
  purchase_intent: 'click_or_buy',
  brand_recall: 'remember_brand',
  payoff_reaction: 'watch_to_end',
  craft_appreciation: 'premium_desire',
  relatability: 'like',
};

export function classifyComments(comments = [], opts = {}) {
  const rows = (Array.isArray(comments) ? comments : []).map((c) => classifyComment(c, opts)).filter((c) => c.text).slice(0, 50);
  const meaningful = rows.filter((c) => c.meaningful || c.usefulness === 'medium');
  const objectives = {};
  for (const objective of ['share', 'click_or_buy', 'remember_brand', 'watch_to_end', 'premium_desire', 'like']) {
    const matches = meaningful.filter((c) => OBJECTIVE_FOR[c.primaryIntent] === objective || c.labels.some((l) => OBJECTIVE_FOR[l] === objective));
    objectives[objective] = {
      count: matches.length,
      share: meaningful.length ? round(matches.length / meaningful.length) : null,
      quotes: matches.sort((a, b) => (b.likes || 0) - (a.likes || 0)).slice(0, 3).map((c) => ({ text: c.text.slice(0, 180), likes: c.likes, intent: c.primaryIntent })),
    };
  }
  const counts = {};
  for (const c of rows) counts[c.primaryIntent] = (counts[c.primaryIntent] || 0) + 1;
  return {
    sampleSize: rows.length,
    meaningfulCount: meaningful.length,
    meaningfulShare: rows.length ? round(meaningful.length / rows.length) : null,
    lowInformationShare: rows.length ? round(rows.filter((c) => ['generic_praise', 'spam_or_low_information'].includes(c.primaryIntent)).length / rows.length) : null,
    negativeShare: rows.length ? round(rows.filter((c) => ['confusion', 'ad_fatigue'].includes(c.primaryIntent)).length / rows.length) : null,
    dominantIntents: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([intent, count]) => ({ intent, count })),
    objectives,
    classified: rows.slice(0, 25),
  };
}

function rate(n, views) {
  return views > 0 && n != null ? n / views : null;
}

function accountOutlier(metrics, account) {
  const views = metrics.views;
  if (!views) return { method: 'unavailable', outperformanceMultiple: null, strength: 'insufficient', interpretation: 'No view count available.' };
  if (account.medianRecentViews > 0) {
    const multiple = views / account.medianRecentViews;
    return {
      method: 'within_account_median',
      baselineViews: account.medianRecentViews,
      sampleSize: account.recentViewsSampleSize || null,
      outperformanceMultiple: round(multiple, 2),
      strength: multiple >= 3 && (account.recentViewsSampleSize || 0) >= 5 ? 'strong' : multiple >= 1.5 ? 'moderate' : 'weak',
      interpretation: multiple >= 1.5 ? `${round(multiple, 1)}× the account median — evidence the post itself outperformed its usual distribution.` : 'Not a within-account outlier.',
    };
  }
  if (account.followers > 0) {
    const multiple = views / account.followers;
    return {
      method: 'followers_fallback',
      baselineViews: null,
      sampleSize: null,
      outperformanceMultiple: round(multiple, 2),
      strength: multiple >= 10 ? 'moderate' : multiple >= 3 ? 'weak' : 'insufficient',
      interpretation: multiple >= 3 ? `${round(multiple, 1)}× more views than followers — useful, but weaker than an account median baseline.` : 'Reach is not unusually high relative to followers.',
    };
  }
  return { method: 'unavailable', outperformanceMultiple: null, strength: 'insufficient', interpretation: 'No account median or follower count available.' };
}

function authenticity(metrics, rates, account, comments) {
  const signals = [];
  let status = 'unknown';
  let factor = 0.85;
  const outlier = account.outperformanceMultiple || 0;
  if (outlier >= 10 && rates.likesPerView != null && rates.likesPerView < 0.004) {
    signals.push('Very high reach with very low likes can indicate paid or non-organic distribution.');
    status = 'suspicious';
    factor = 0.45;
  }
  const commentsPerLike = metrics.likes > 0 && metrics.comments != null ? metrics.comments / metrics.likes : null;
  if ((commentsPerLike != null && commentsPerLike > 0.18) || (comments.lowInformationShare != null && comments.lowInformationShare > 0.65 && metrics.comments > 0)) {
    signals.push('Comment pattern may be keyword/engagement bait rather than substantive audience response.');
    status = status === 'suspicious' ? 'suspicious' : 'mixed';
    factor = Math.min(factor, 0.65);
  }
  if (comments.negativeShare != null && comments.negativeShare > 0.3) {
    signals.push('A substantial share of useful comments are confusion or ad-fatigue signals.');
    status = status === 'suspicious' ? 'suspicious' : 'mixed';
    factor = Math.min(factor, 0.7);
  }
  if (!signals.length && metrics.views != null && metrics.likes != null) {
    status = 'plausible';
    factor = 1;
  }
  return { status, factor, signals };
}

export function analyzeSocialEvidence(ref = {}, { brandTerms = [] } = {}) {
  const metrics = normaliseMetrics(ref.metrics || {});
  const accountInput = normaliseAccountEvidence(ref.accountEvidence || {}, ref.postInfo || {});
  const account = { ...accountInput, ...accountOutlier(metrics, accountInput) };
  account.smallAccount = account.followers != null ? account.followers <= 100000 : account.medianRecentViews != null ? account.medianRecentViews <= 10000 : null;
  account.smallAccountOutlier = false; // finalised after authenticity: suspicious outliers get no boost
  const spreadCount = (metrics.shares || 0) + (metrics.reposts || 0);
  const rates = {
    likesPerView: round(rate(metrics.likes, metrics.views), 6),
    commentsPerView: round(rate(metrics.comments, metrics.views), 6),
    spreadPerView: round(rate(spreadCount, metrics.views), 6),
    savesPerView: round(rate(metrics.saves, metrics.views), 6),
  };
  const comments = classifyComments(ref.commentEvidence || ref.comments || [], { brandTerms });
  const auth = authenticity(metrics, rates, account, comments);
  account.smallAccountOutlier = account.smallAccount === true && (account.outperformanceMultiple || 0) >= 3 && auth.status !== 'suspicious';

  const metricKeys = ['views', 'likes', 'comments', 'shares'];
  const metricCoverage = metricKeys.filter((k) => metrics[k] != null).length / metricKeys.length;
  const accountCoverage = account.method === 'within_account_median' ? 1 : account.method === 'followers_fallback' ? 0.65 : 0;
  const coverage = round(0.7 * metricCoverage + 0.3 * accountCoverage);

  const outlierNorm = account.outperformanceMultiple
    ? clamp01(Math.log10(Math.max(1, account.outperformanceMultiple)) / Math.log10(30)) * (account.method === 'within_account_median' ? 1 : 0.8)
    : 0;
  const parts = {
    spread: { weight: 4, value: rates.spreadPerView, normalised: rates.spreadPerView != null ? round(clamp01(rates.spreadPerView / 0.015)) : 0 },
    outlier: { weight: 3.5, value: account.outperformanceMultiple, normalised: round(outlierNorm) },
    comments: { weight: 2, value: rates.commentsPerView, normalised: rates.commentsPerView != null ? round(clamp01(rates.commentsPerView / 0.004)) : 0 },
    likes: { weight: 1, value: rates.likesPerView, normalised: rates.likesPerView != null ? round(clamp01(rates.likesPerView / 0.04)) : 0 },
  };
  const totalWeight = Object.values(parts).reduce((n, p) => n + p.weight, 0);
  const weighted = Object.values(parts).reduce((n, p) => n + p.weight * (p.normalised || 0), 0) / totalWeight;
  const coverageFactor = 0.55 + 0.45 * coverage;
  const signalScore = round(clamp01(weighted * coverageFactor * auth.factor));
  const evidenceStrength = signalScore >= 0.65 && coverage >= 0.65 ? 'strong' : signalScore >= 0.38 && coverage >= 0.4 ? 'moderate' : signalScore >= 0.18 ? 'weak' : 'insufficient';

  const warnings = [...auth.signals];
  if (account.method === 'followers_fallback') warnings.push('Follower-count ratio is a fallback; collect recent-post medians when possible.');
  if (!comments.sampleSize) warnings.push('No comment sample classified; engagement intent is unknown.');

  return {
    version: 1,
    capturedAt: new Date().toISOString(),
    metrics,
    coverage: { ratio: coverage, availableMetrics: metricKeys.filter((k) => metrics[k] != null), missingMetrics: metricKeys.filter((k) => metrics[k] == null), unknownsStayUnknown: true },
    rates,
    account,
    comments,
    authenticity: { status: auth.status, signals: auth.signals },
    signalParts: parts,
    signalScore,
    evidenceStrength,
    transferableMechanic: ref.transferableMechanic || null,
    warnings,
    summary: [
      account.interpretation,
      metrics.views != null ? `Engagement rates: likes ${rates.likesPerView ?? 'unknown'}, comments ${rates.commentsPerView ?? 'unknown'}, shares/reposts ${rates.spreadPerView ?? 'unknown'} per view.` : 'View count unknown; social proof is incomplete.',
      comments.sampleSize ? `Comment sample: ${comments.meaningfulCount}/${comments.sampleSize} useful; dominant intents ${comments.dominantIntents.map((d) => `${d.intent} (${d.count})`).join(', ') || 'none'}.` : null,
    ].filter(Boolean),
  };
}

export function enrichReference(ref = {}, opts = {}) {
  const socialEvidence = analyzeSocialEvidence(ref, opts);
  const out = { ...ref };
  out.metrics = socialEvidence.metrics;
  if (ref.commentEvidence || ref.comments) out.commentEvidence = socialEvidence.comments.classified;
  out.socialEvidence = { ...socialEvidence };
  delete out.socialEvidence.comments.classified;
  return out;
}

export function compactSocialEvidence(ref = {}, objectiveId = null, opts = {}) {
  const social = ref.socialEvidence || analyzeSocialEvidence(ref, opts);
  const objective = objectiveId ? social.comments?.objectives?.[objectiveId] : null;
  return {
    id: ref.id,
    title: ref.title || null,
    signalScore: social.signalScore,
    evidenceStrength: social.evidenceStrength,
    accountMethod: social.account?.method || 'unavailable',
    outperformanceMultiple: social.account?.outperformanceMultiple ?? null,
    smallAccount: social.account?.smallAccount ?? null,
    smallAccountOutlier: social.account?.smallAccountOutlier ?? false,
    coverage: social.coverage?.ratio ?? null,
    dominantIntents: social.comments?.dominantIntents || [],
    objectiveMatch: objective ? { objective: objectiveId, count: objective.count, share: objective.share, quotes: objective.quotes?.slice(0, 2) || [] } : null,
    transferableMechanic: social.transferableMechanic || ref.transferableMechanic || null,
    warnings: social.warnings || [],
    summary: social.summary || [],
  };
}

// Bounded evidence support for scoring. This is deliberately small in the final score: it should
// reward proven audience behaviour without letting viral-but-wrong references dominate brief fit.
export function referenceSupportForGoal(goal = {}, references = [], objectiveId = null, opts = {}) {
  const ids = new Set(goal.referenceIds || []);
  const used = references.filter((r) => ids.has(r.id) && r.kind !== 'brand');
  if (!used.length) return null;
  const rows = used.map((r) => {
    const compact = compactSocialEvidence(r, objectiveId, opts);
    const objectiveShare = compact.objectiveMatch?.share;
    const objectiveAlignment = objectiveShare != null ? Math.min(1, objectiveShare * 2) : 0.35;
    const support = clamp01(0.75 * (compact.signalScore || 0) + 0.25 * objectiveAlignment);
    const weight = { strong: 1, moderate: 0.75, weak: 0.45, insufficient: 0.2 }[compact.evidenceStrength] || 0.2;
    return { ...compact, support: round(support), weight };
  }).filter((r) => r.signalScore != null && ((r.coverage || 0) > 0 || r.dominantIntents.length > 0));
  if (!rows.length) return null;
  const weightSum = rows.reduce((n, r) => n + r.weight, 0) || 1;
  return {
    support: round(rows.reduce((n, r) => n + r.support * r.weight, 0) / weightSum),
    references: rows.map(({ weight, support, ...r }) => ({ ...r, support })),
    note: 'small bounded support from social evidence; brief/objective/mode fit remains primary',
  };
}
