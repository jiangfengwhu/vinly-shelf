#!/usr/bin/env node
/**
 * Fast 1080p 30fps MP4 exporter for Vinyl Shelf (optimized for low-spec PCs).
 *
 * Why it is 10-20x faster than full-scene frame screenshots:
 *   1. Renders only ~246 3D WebGL frames for the opening camera push-in plus
 *      ONE exact 72-frame (2.40s) 360-degree spinning-turntable loop (~318 WebGL
 *      frames total instead of 5,850!).
 *   2. Composites the looping turntable + live 1920x1080 OrbitList karaoke subtitles
 *      in 2D Canvas (<10ms/frame) and streams raw JPEG bytes over loopback TCP
 *      directly into ffmpeg (zero PNG screenshots, zero base64 IPC).
 *   3. Auto-detects hardware H.264 encoders (VideoToolbox / NVENC / QSV / AMF)
 *      with libx264 veryfast fallback, and ALWAYS mixes both narration + BGM
 *      in ffmpeg with normalize=0 and a soft limiter.
 *
 * Usage:
 *   npm run export:1080p
 *   npm run export:1080p -- --book=rich-dad-poor-dad --bgm=0.42 --out=exports/out.mp4
 *   npm run export:1080p -- --duration=12 --out=/tmp/preview.mp4
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const BOOKS_META = {
  'atomic-habits': {
    audio: 'public/audio/atomic-habits.mp3',
    cuesJson: 'src/data/atomicCues.json',
  },
  'xiaozhen-youmin': {
    audio: 'public/audio/xiaozhen-youmin.mp3',
    cuesJson: 'src/data/youminCues.json',
  },
  sapiens: {
    audio: 'public/audio/sapiens.mp3',
    cuesJson: 'src/data/sapiensCues.json',
  },
  'courage-to-be-disliked': {
    audio: 'public/audio/courage-to-be-disliked-v2.mp3',
    cuesJson: 'src/data/courageCues-v2.json',
  },
  'rich-dad-poor-dad': {
    audio: 'public/audio/rich-dad-poor-dad.wav',
    cuesJson: 'src/data/richDadCues.json',
  },
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

function parseArgs(argv) {
  const opts = {
    book: 'atomic-habits',
    fps: 30,
    bgm: 1.0,
    out: '',
    duration: 0,
    full3d: false,
    software: false,
    rebuild: false,
    renderScale: 0,
    jpegQuality: 0.97,
    aspect: '16:9',
    width: 1920,
    height: 1080,
  };
  for (const arg of argv.slice(2)) {
    if (arg === '--full-3d') opts.full3d = true;
    else if (arg === '--software') opts.software = true;
    else if (arg === '--rebuild') opts.rebuild = true;
    else if (arg.startsWith('--book=')) opts.book = arg.slice(7);
    else if (arg.startsWith('--fps=')) opts.fps = Math.max(1, Math.min(60, Number(arg.slice(6)) || 30));
    else if (arg.startsWith('--bgm=')) opts.bgm = Math.max(0, Math.min(3, Number(arg.slice(6))));
    else if (arg.startsWith('--out=')) opts.out = arg.slice(6);
    else if (arg.startsWith('--duration=')) opts.duration = Math.max(0, Number(arg.slice(11)) || 0);
    else if (arg.startsWith('--3d-scale=')) opts.renderScale = Math.max(0.5, Math.min(1, Number(arg.slice(11)) || 0));
    else if (arg.startsWith('--quality=')) opts.jpegQuality = Math.max(0.7, Math.min(0.99, Number(arg.slice(10)) || 0.93));
    else if (arg.startsWith('--aspect=')) opts.aspect = arg.slice(9);
  }
  if (opts.aspect === '3:4' || opts.aspect === '3x4') {
    opts.width = 1440;
    opts.height = 1920;
    if (!opts.renderScale) opts.renderScale = 1.0;
  } else if (opts.aspect === '9:16' || opts.aspect === '9x16') {
    opts.width = 1080;
    opts.height = 1920;
  }
  if (!opts.out) {
    const tag = opts.width === 1920 && opts.height === 1080 ? '1080p' : `${opts.width}x${opts.height}`;
    opts.out = path.join(ROOT, 'exports', `${opts.book}-${tag}-${opts.fps}fps.mp4`);
  } else if (!path.isAbsolute(opts.out)) {
    opts.out = path.resolve(process.cwd(), opts.out);
  }
  return opts;
}

function checkFfmpegAvailable() {
  const res = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (res.status !== 0) {
    throw new Error(
      '未检测到 ffmpeg，请先安装 ffmpeg（macOS: brew install ffmpeg；Windows: winget install Gyan.FFmpeg；Linux: sudo apt install ffmpeg）'
    );
  }
}

function findChromeExecutable() {
  if (process.env.CHROME && fs.existsSync(process.env.CHROME)) {
    return process.env.CHROME;
  }

  const staticCandidates = [
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    // Linux
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    // Windows
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];

  for (const p of staticCandidates) {
    if (fs.existsSync(p)) return p;
  }

  // Search Playwright browser caches (Linux containers / macOS / Windows)
  const cacheRoots = [
    '/ms-playwright',
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright'),
  ];
  const binaryNames = new Set(['chrome', 'chromium', 'chrome-headless-shell', 'chrome.exe']);

  for (const root of cacheRoots) {
    if (!fs.existsSync(root)) continue;
    const queue = [{ dir: root, depth: 0 }];
    while (queue.length > 0) {
      const { dir, depth } = queue.shift();
      if (depth > 4) continue;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isFile() && binaryNames.has(entry.name)) {
          return full;
        }
        if (entry.isDirectory()) {
          queue.push({ dir: full, depth: depth + 1 });
        }
      }
    }
  }

  throw new Error(
    '未找到 Chrome / Chromium 浏览器。请安装 Google Chrome，或通过环境变量 CHROME=/path/to/chrome 指定路径。'
  );
}

function ensureBgmFile() {
  const calmNightPath = path.join(ROOT, 'public/audio/bgm-calm-night.mp3');
  if (fs.existsSync(calmNightPath) && fs.statSync(calmNightPath).size > 100_000) {
    return calmNightPath;
  }
  const targetPath = path.join(ROOT, 'public/audio/bgm-smooth-lovin.mp3');
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 100_000) {
    return targetPath;
  }

  const partsDir = path.join(ROOT, 'src/assets/bgm');
  if (!fs.existsSync(partsDir)) {
    throw new Error('找不到 BGM 分片目录 src/assets/bgm/');
  }
  const parts = fs
    .readdirSync(partsDir)
    .filter((f) => f.startsWith('bgm-smooth-lovin.b64.part-'))
    .sort();
  if (parts.length === 0) {
    throw new Error('src/assets/bgm/ 下缺少 bgm-smooth-lovin.b64.part-* 分片文件');
  }
  const b64 = parts.map((f) => fs.readFileSync(path.join(partsDir, f), 'utf8')).join('');
  const buf = Buffer.from(b64, 'base64');
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buf);
  console.log(`[bgm] 已自动还原 BGM 文件 (${(buf.length / 1024 / 1024).toFixed(2)} MB) -> ${targetPath}`);
  return targetPath;
}

function ensureDistBuilt(forceRebuild) {
  const distIndex = path.join(ROOT, 'dist', 'index.html');
  if (!forceRebuild && fs.existsSync(distIndex)) {
    return;
  }
  console.log('[build] 正在构建前端资源 (vite build)...');
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmCmd, ['run', 'build'], { cwd: ROOT, stdio: 'inherit' });
  if (res.status !== 0) {
    throw new Error('npm run build 构建失败，无法启动导出');
  }
}

function probeBestVideoEncoder() {
  const candidates = [];
  if (process.platform === 'darwin') {
    candidates.push({
      name: 'h264_videotoolbox',
      args: ['-c:v', 'h264_videotoolbox', '-b:v', '8M', '-maxrate', '10M', '-bufsize', '16M', '-pix_fmt', 'yuv420p'],
    });
  } else {
    candidates.push(
      {
        name: 'h264_nvenc',
        args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '20', '-pix_fmt', 'yuv420p'],
      },
      {
        name: 'h264_qsv',
        args: ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '20', '-pix_fmt', 'yuv420p'],
      },
      {
        name: 'h264_amf',
        args: ['-c:v', 'h264_amf', '-quality', 'speed', '-pix_fmt', 'yuv420p'],
      }
    );
  }

  for (const cand of candidates) {
    const test = spawnSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=256x256:r=30:d=0.1',
        ...cand.args,
        '-f',
        'null',
        '-',
      ],
      { stdio: 'ignore', timeout: 5000 }
    );
    if (test.status === 0) {
      return cand;
    }
  }

  return {
    name: 'libx264 (veryfast)',
    args: ['-c:v', 'libx264', '-preset', 'fast', '-crf', '16', '-pix_fmt', 'yuv420p', '-threads', '0'],
  };
}

function readDurationFromCues(cuesJsonRel) {
  const full = path.join(ROOT, cuesJsonRel);
  const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
  return Number(raw.totalDuration) || 60;
}

function writeToStream(stream, buf) {
  return new Promise((resolve, reject) => {
    if (stream.destroyed) {
      reject(new Error('ffmpeg stdin closed unexpectedly'));
      return;
    }
    const ok = stream.write(buf);
    if (ok) {
      resolve();
    } else {
      stream.once('drain', resolve);
    }
  });
}

async function main() {
  const opts = parseArgs(process.argv);
  const bookMeta = BOOKS_META[opts.book];
  if (!bookMeta) {
    throw new Error(`未知书目 "${opts.book}"，支持: ${Object.keys(BOOKS_META).join(', ')}`);
  }

  checkFfmpegAvailable();
  const chromePath = findChromeExecutable();
  const bgmPath = ensureBgmFile();
  const narrationPath = path.join(ROOT, bookMeta.audio);
  if (!fs.existsSync(narrationPath)) {
    throw new Error(`找不到配音文件: ${narrationPath}`);
  }

  ensureDistBuilt(opts.rebuild);

  const bookTotalSec = readDurationFromCues(bookMeta.cuesJson);
  const targetDuration = opts.duration > 0 ? Math.min(bookTotalSec, opts.duration) : bookTotalSec;
  const fadeOutStart = Math.max(0.5, targetDuration - 1.5);
  const encoder = probeBestVideoEncoder();

  fs.mkdirSync(path.dirname(opts.out), { recursive: true });

  console.log('====================================================');
  console.log(` 书目:     ${opts.book}`);
  console.log(` 分辨率:   ${opts.width}x${opts.height} (${opts.aspect}) @ ${opts.fps}fps (${targetDuration.toFixed(2)}s)`);
  console.log(` 编码器:   ${encoder.name}`);
  console.log(` 模式:     ${opts.full3d ? '全帧 3D 渲染' : '极速循环渲染 (318 帧 3D + 2D 实时字幕合成)'}`);
  console.log(` 音频混音: 旁白 100% + BGM ${Math.round(opts.bgm * 100)}% (Smooth Lovin 舒缓爵士钢琴 / 1.4s 淡入 / 1.5s 淡出)`);
  console.log(` 输出路径: ${opts.out}`);
  console.log('====================================================');

  // Build ffmpeg dual-track audio mix filter (normalize=0 preserves full loudness!)
  // Uses the exact same pre-mastered calm 75 BPM jazz piano track and 0.62 gain as webpage playback/export.
  const effectiveBgmGain = (0.62 * opts.bgm).toFixed(3);
  const audioFilter =
    opts.bgm > 0.001
      ? [
          `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.0[narr]`,
          `[2:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${effectiveBgmGain},afade=t=in:st=0:d=1.4,afade=t=out:st=${fadeOutStart.toFixed(2)}:d=1.5[bgm]`,
          `[narr][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95[aout]`,
        ].join(';')
      : `[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,alimiter=limit=0.95[aout]`;

  const ffmpegArgs = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'warning',
    '-thread_queue_size',
    '512',
    '-f',
    'image2pipe',
    '-vcodec',
    'mjpeg',
    '-framerate',
    String(opts.fps),
    '-i',
    'pipe:0',
    '-i',
    narrationPath,
    ...(opts.bgm > 0.001 ? ['-stream_loop', '-1', '-i', bgmPath] : []),
    '-filter_complex',
    audioFilter,
    '-map',
    '0:v:0',
    '-map',
    '[aout]',
    ...encoder.args,
    '-r',
    String(opts.fps),
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-t',
    targetDuration.toFixed(3),
    '-movflags',
    '+faststart',
    opts.out,
  ];

  const ffmpeg = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'inherit', 'inherit'] });
  let ffmpegExited = false;
  const ffmpegDone = new Promise((resolve, reject) => {
    ffmpeg.on('error', reject);
    ffmpeg.on('close', (code) => {
      ffmpegExited = true;
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg 退出异常 (code ${code})`));
    });
  });

  const tStart = Date.now();
  let receivedFrames = 0;
  let lastLogAt = 0;

  // Lightweight local server serving dist/ + receiving binary JPEG frames into ffmpeg stdin
  const distDir = path.join(ROOT, 'dist');
  const publicDir = path.join(ROOT, 'public');

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');

    if (req.method === 'POST' && reqUrl.pathname === '/__frame') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        try {
          if (ffmpegExited) {
            res.writeHead(500);
            res.end('ffmpeg exited');
            return;
          }
          const frameBuf = Buffer.concat(chunks);
          await writeToStream(ffmpeg.stdin, frameBuf);
          receivedFrames += 1;

          const total = Number(reqUrl.searchParams.get('total')) || 0;
          const now = Date.now();
          if (receivedFrames === 1 || receivedFrames === total || now - lastLogAt >= 1500) {
            lastLogAt = now;
            const elapsed = (now - tStart) / 1000;
            const speedFps = receivedFrames / Math.max(0.1, elapsed);
            const pct = total > 0 ? ((receivedFrames / total) * 100).toFixed(1) : '?';
            const eta = total > 0 ? Math.max(0, (total - receivedFrames) / Math.max(0.1, speedFps)) : 0;
            process.stdout.write(
              `\r[export] ${receivedFrames}/${total} (${pct}%) | ${speedFps.toFixed(1)} fps | 已用 ${elapsed.toFixed(1)}s | 预计剩余 ${eta.toFixed(0)}s   `
            );
          }

          res.writeHead(200);
          res.end('ok');
        } catch (err) {
          res.writeHead(500);
          res.end(String(err));
        }
      });
      return;
    }

    let pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname === '/') pathname = '/index.html';
    const relPath = pathname.replace(/^\/+/, '');
    let filePath = path.join(distDir, relPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(publicDir, relPath);
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/?fastExport=1&book=${encodeURIComponent(opts.book)}`;

  const useSoftwareGl = opts.software || (process.platform === 'linux' && !process.env.DISPLAY);
  const launchArgs = [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
    `--window-size=${opts.width},${opts.height}`,
    '--hide-scrollbars',
    ...(useSoftwareGl
      ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
      : ['--ignore-gpu-blocklist']),
  ];

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: 'new',
      protocolTimeout: 0,
      args: launchArgs,
    });
    const page = await browser.newPage();
    await page.setViewport({ width: opts.width, height: opts.height, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.error('\n[pageerror]', e.message));

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => typeof window.__runFastExport === 'function', {
      timeout: 30000,
    });
    await page.evaluate(async () => {
      try {
        await document.fonts.load('500 44px "LXGW WenKai Screen"');
        await document.fonts.ready;
      } catch {}
    });

    const summary = await page.evaluate(
      (cfg) => window.__runFastExport(cfg),
      {
        bookId: opts.book,
        fps: opts.fps,
        durationSec: targetDuration,
        full3d: opts.full3d,
        renderScale: opts.renderScale,
        jpegQuality: opts.jpegQuality,
        frameEndpoint: '/__frame',
        width: opts.width,
        height: opts.height,
      }
    );

    process.stdout.write('\n');
    console.log(
      `[render] 渲染完成: 共 ${summary.totalFrames} 帧 (3D 渲染 ${summary.rendered3dFrames} 帧 + ${summary.loopFrames} 帧无缝循环复用, 3D 缩放 ${Math.round(summary.renderScale * 100)}%, ${summary.isSoftwareGl ? 'Software GL' : 'GPU 硬件加速'})`
    );
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (!ffmpeg.stdin.destroyed) ffmpeg.stdin.end();
    server.close();
  }

  await ffmpegDone;

  const totalElapsed = (Date.now() - tStart) / 1000;
  const sizeMb = (fs.statSync(opts.out).size / 1024 / 1024).toFixed(2);
  console.log(`[done] 导出成功: ${opts.out} (${sizeMb} MB, 耗时 ${totalElapsed.toFixed(1)}s)`);
}

main().catch((err) => {
  console.error('\n[error]', err instanceof Error ? err.message : err);
  process.exit(1);
});
