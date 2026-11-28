// Bounded yt-dlp access for public social evidence. These helpers are intentionally small and
// hard-timeout; unsupported or login-walled platforms remain manual evidence rather than fake data.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);

export function youtubeVideoId(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

function channelBaseUrl(accountUrl) {
  if (!accountUrl) return null;
  const clean = String(accountUrl).replace(/\/+$/, '').replace(/\/(videos|shorts)$/, '');
  return /youtube\.com|youtu\.be/.test(clean) ? clean : null;
}

export function channelVideosUrl(accountUrl) {
  const base = channelBaseUrl(accountUrl);
  return base ? `${base}/videos` : null;
}

export const medianOf = (xs) => {
  const vals = xs.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!vals.length) return null;
  const mid = Math.floor(vals.length / 2);
  return vals.length % 2 ? vals[mid] : Math.round((vals[mid - 1] + vals[mid]) / 2);
};

export async function ytDlpJson(args, { timeout = 20000, maxBuffer = 8 * 1024 * 1024 } = {}) {
  const { stdout } = await execFileP('yt-dlp', ['--no-warnings', '--quiet', ...args], { timeout, maxBuffer, encoding: 'utf8' });
  return JSON.parse(stdout);
}

export async function fetchVideoSocial(url, platform = null, { comments = false, maxComments = 25 } = {}) {
  const args = ['--no-playlist', '--skip-download'];
  if (comments) args.push('--write-comments');
  if (comments && (/youtube\.com|youtu\.be/.test(url) || platform === 'youtube')) {
    args.push('--extractor-args', `youtube:max_comments=${maxComments},all,all,0;comment_sort=top`);
  }
  args.push('--dump-single-json', url);
  const j = await ytDlpJson(args, { timeout: 25000, maxBuffer: 16 * 1024 * 1024 });
  const n = (v) => (Number.isFinite(v) ? v : null);
  return {
    metrics: { views: n(j.view_count), likes: n(j.like_count), comments: n(j.comment_count), shares: n(j.repost_count) },
    accountEvidence: {
      handle: j.uploader || j.channel || null,
      accountUrl: j.channel_url || j.uploader_url || null,
      followers: n(j.channel_follower_count),
    },
    postInfo: {
      title: j.title || null,
      uploader: j.uploader || j.channel || null,
      channelUrl: j.channel_url || j.uploader_url || null,
      channelFollowers: n(j.channel_follower_count),
      uploadDate: j.upload_date ? `${j.upload_date.slice(0, 4)}-${j.upload_date.slice(4, 6)}-${j.upload_date.slice(6, 8)}` : null,
      webpageUrl: j.webpage_url || url,
      originalDurationSeconds: n(j.duration),
    },
    commentEvidence: (j.comments || []).slice(0, maxComments).map((c) => ({
      text: c.text || '',
      likes: n(c.like_count),
      author: c.author || null,
    })).filter((c) => c.text),
  };
}

export async function fetchAccountBaseline(accountUrl, postUrl, { sampleSize = 10, preferShorts = false } = {}) {
  const base = channelBaseUrl(accountUrl);
  if (!base) throw new Error('No YouTube channel URL available for account baseline');
  const currentId = youtubeVideoId(postUrl);
  const tabs = preferShorts ? ['shorts', 'videos'] : ['videos', 'shorts'];
  let lastError = null;
  for (const tab of tabs) {
    const channelUrl = `${base}/${tab}`;
    try {
      const j = await ytDlpJson(['--flat-playlist', '--playlist-end', String(sampleSize + 2), '--dump-single-json', channelUrl], { timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
      const entries = (j.entries || []).filter((e) => e && e.id !== currentId).slice(0, sampleSize);
      if (!entries.length && tab !== tabs[tabs.length - 1]) continue;
      const rows = entries.map((e) => ({ id: e.id || null, title: e.title || null, views: Number.isFinite(e.view_count) ? e.view_count : null, url: e.url || e.webpage_url || null }));
      const recentViews = rows.map((r) => r.views).filter((n) => n != null);
      return {
        medianRecentViews: medianOf(recentViews),
        recentViewsSampleSize: recentViews.length || null,
        recentViews,
        basis: `yt-dlp channel ${tab} recent-post sample (${channelUrl})`,
        sampledVideos: rows,
      };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('No recent videos found for account baseline');
}

export async function searchYouTubePosts(query, { max = 8, maxDurationSeconds = 90 } = {}) {
  const n = Math.max(1, Math.min(20, Number(max) || 8));
  const j = await ytDlpJson(['--flat-playlist', '--dump-single-json', `ytsearch${n}:${query}`], { timeout: 20000, maxBuffer: 8 * 1024 * 1024 });
  return (j.entries || []).filter(Boolean).map((e, index) => ({
    searchRank: index + 1,
    id: e.id || null,
    title: e.title || null,
    url: e.url || (e.id ? `https://www.youtube.com/watch?v=${e.id}` : null),
    platform: 'youtube',
    durationSeconds: Number.isFinite(e.duration) ? e.duration : null,
    metrics: { views: Number.isFinite(e.view_count) ? e.view_count : null, likes: null, comments: null, shares: null },
    accountEvidence: {
      handle: e.uploader || e.channel || null,
      accountUrl: e.channel_url || null,
      followers: Number.isFinite(e.channel_follower_count) ? e.channel_follower_count : null,
    },
  })).filter((e) => e.url && (!e.durationSeconds || e.durationSeconds <= maxDurationSeconds));
}
