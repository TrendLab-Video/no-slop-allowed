// world-extract: pull frames out of a source video into a world library entry, with full
// provenance. Rights hygiene is enforced: every frame must carry license + attribution metadata,
// because the whole point of the library is generation anchors you are allowed to use.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { skillRoot } from '../../lib/modes.mjs';

export const describe = 'world-extract <worldId> <sourceUrlOrFile> --times 8,33,51 --license "CC-BY 3.0" --attribution "Blender Foundation" --source-title "Sintel" [--contact-sheet --from 60 --to 600 --every 30]: extract provenance-tracked world frames';

const have = (bin) => { try { execFileSync('which', [bin], { stdio: 'ignore' }); return true; } catch { return false; } };

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
}

function download(url, destDir) {
  if (!have('yt-dlp')) throw new Error('yt-dlp is not installed (needed for URL sources)');
  execFileSync('yt-dlp', [
    '--no-warnings', '-q', '-f', 'best[height<=480][ext=mp4]/best[height<=480]/worst',
    '-o', path.join(destDir, 'source.%(ext)s'), url,
  ], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 10 * 60 * 1000 });
  const found = fs.readdirSync(destDir).filter((f) => f.startsWith('source.'));
  if (!found.length) throw new Error('yt-dlp produced no file');
  return path.join(destDir, found[0]);
}

function durationSeconds(file) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
    return parseFloat(out.trim()) || null;
  } catch { return null; }
}

export default async function ([worldId, source], flags) {
  if (!worldId || !source) throw new Error('usage: world-extract <worldId> <source> --times 8,33,51 --license "..." --attribution "..." --source-title "..."');
  if (!have('ffmpeg')) throw new Error('ffmpeg is not installed');
  const license = typeof flags.license === 'string' ? flags.license : null;
  const attribution = typeof flags.attribution === 'string' ? flags.attribution : null;
  const sourceTitle = typeof flags['source-title'] === 'string' ? flags['source-title'] : null;
  if (!license || !attribution) {
    throw new Error('world frames require rights provenance: pass --license "CC-BY 3.0" --attribution "Blender Foundation" (use only sources you may use).');
  }
  const root = path.join(skillRoot(), 'worlds', worldId);
  const framesDir = path.join(root, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });
  const cacheDir = path.join(root, '.source-cache');
  fs.mkdirSync(cacheDir, { recursive: true });

  const videoFile = /^https?:\/\//.test(source) ? download(source, cacheDir) : source;
  if (!fs.existsSync(videoFile)) throw new Error(`source video not found: ${videoFile}`);
  const total = durationSeconds(videoFile);

  // Either a contact sheet for choosing moments, or real frame extraction at --times.
  if (flags['contact-sheet']) {
    const from = Number(flags.from) || 0;
    const to = Math.min(Number(flags.to) || total || 600, total || 600);
    const every = Number(flags.every) || 30;
    const count = Math.max(1, Math.floor((to - from) / every));
    const sheet = path.join(root, 'contact-sheet.jpg');
    ffmpeg([
      '-ss', String(from), '-i', videoFile,
      '-vf', `fps=1/${every},scale=320:-1,tile=5x${Math.min(8, Math.ceil(count / 5))}`,
      '-frames:v', '1', '-q:v', '3', sheet,
    ]);
    return {
      ok: true, mode: 'contact-sheet', file: path.relative(skillRoot(), sheet), tileSeconds: every, from, tiles: count,
      next: `look at the sheet, pick the strongest moments (tile N starts at ${from}s + N*${every}s), then rerun with --times`,
    };
  }

  const times = typeof flags.times === 'string'
    ? flags.times.split(',').map((t) => parseFloat(t.trim())).filter((t) => Number.isFinite(t))
    : [];
  if (!times.length) throw new Error('pass --times 8,33,51 (seconds) or --contact-sheet to scout first');

  const catalogFile = path.join(root, 'frames.json');
  const catalog = fs.existsSync(catalogFile) ? JSON.parse(fs.readFileSync(catalogFile, 'utf8')) : { frames: {} };
  const extracted = [];
  for (const t of times) {
    const existing = Object.keys(catalog.frames).map((k) => parseInt(k, 10)).filter(Number.isFinite);
    const fid = String((existing.length ? Math.max(...existing) : 0) + 1).padStart(3, '0');
    const out = `${fid}.jpg`;
    ffmpeg(['-ss', String(t), '-i', videoFile, '-frames:v', '1', '-q:v', '2', path.join(framesDir, out)]);
    catalog.frames[fid] = {
      file: out,
      description: 'pending: look at the frame and write shot, mood, era and product slot',
      shotType: null, mood: null, era: null, productSlot: null, characters: [],
      source: {
        url: /^https?:\/\//.test(source) ? source : null,
        file: /^https?:\/\//.test(source) ? null : path.basename(source),
        title: sourceTitle, timeSeconds: t, license, attribution,
      },
    };
    extracted.push({ frameId: fid, file: `worlds/${worldId}/frames/${out}`, timeSeconds: t });
  }
  catalog.license = { license, attribution, note: 'Every frame in this world inherits this license; do not mix sources with incompatible terms.' };
  catalog.source = { title: sourceTitle, url: /^https?:\/\//.test(source) ? source : null };
  fs.writeFileSync(catalogFile, JSON.stringify(catalog, null, 2));

  if (!fs.existsSync(path.join(root, 'world.json'))) {
    fs.writeFileSync(path.join(root, 'world.json'), JSON.stringify({
      id: worldId,
      label: worldId.replaceAll('-', ' '),
      genreGrammar: [],
      era: null,
      license: catalog.license,
      usageNotes: 'pending: describe the world grammar, era and mood after describing the frames',
    }, null, 2));
  }
  return {
    ok: true, mode: 'extract', world: worldId, extracted,
    next: 'describe each frame (read the images): write description, shotType, mood, era, productSlot and characters into frames.json, and fill world.json genreGrammar. Frames stay out of the library until described.',
  };
}
