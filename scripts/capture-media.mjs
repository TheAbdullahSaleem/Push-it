// Generates CrazyGames submission media from the production build:
//   media/cover-landscape-1920x1080.png   (16:9)
//   media/cover-portrait-800x1200.png     (2:3)
//   media/cover-square-800x800.png        (1:1)
//   media/preview-landscape-1920x1080.webm  (~20 s gameplay, no UI, no sound)
//   media/preview-portrait-1080x1620.webm   (~20 s gameplay, no UI, no sound)
//
// Usage: npm run build && npm run media
// Videos are WebM (VP8). If the portal asks for MP4, convert with e.g.
//   ffmpeg -i media/preview-landscape-1920x1080.webm -c:v libx264 -pix_fmt yuv420p -an media/preview-landscape.mp4

import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync, renameSync, existsSync, rmSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'media');
const tmpVideo = path.join(outDir, '.tmp-video');
mkdirSync(outDir, { recursive: true });
if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('dist/ not found - run `npm run build` first');
  process.exit(1);
}

const PORT = 4322;
const BASE = `http://localhost:${PORT}/`;
const only = process.argv[2]; // optional: "covers" or "videos"

async function launch() {
  for (const channel of ['msedge', 'chrome']) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch (_) {
      /* next */
    }
  }
  if (process.env.CHROME_PATH) return chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  throw new Error('No Edge/Chrome found. Install one or set CHROME_PATH.');
}

const server = await preview({ root, preview: { port: PORT, strictPort: true }, logLevel: 'warn' });
const browser = await launch();

try {
  if (only !== 'videos') {
    const covers = [
      ['landscape', 1920, 1080, 'cover-landscape-1920x1080.png'],
      ['portrait', 800, 1200, 'cover-portrait-800x1200.png'],
      ['square', 800, 800, 'cover-square-800x800.png'],
    ];
    for (const [mode, width, height, file] of covers) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      await page.goto(`${BASE}?cover=${mode}`);
      await page.waitForFunction(() => window.__mediaReady === true, null, { timeout: 30000 });
      await page.waitForTimeout(700 + 160); // just after a scheduled impact burst
      await page.screenshot({ path: path.join(outDir, file) });
      console.log(`cover: media/${file}`);
      await page.close();
    }
  }

  if (only !== 'covers') {
    const videos = [
      ['preview-landscape-1920x1080.webm', 1920, 1080],
      ['preview-portrait-1080x1620.webm', 1080, 1620],
    ];
    for (const [file, width, height] of videos) {
      rmSync(tmpVideo, { recursive: true, force: true });
      const ctx = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: 1,
        recordVideo: { dir: tmpVideo, size: { width, height } },
      });
      const page = await ctx.newPage();
      await page.goto(`${BASE}?clean=1`);
      await page.waitForFunction(() => window.__pushit && window.__pushit.snapshot().state === 'menu', null, { timeout: 30000 });
      await page.waitForTimeout(21000);
      await ctx.close(); // flushes the video
      const rec = readdirSync(tmpVideo).find((f) => f.endsWith('.webm'));
      renameSync(path.join(tmpVideo, rec), path.join(outDir, file));
      rmSync(tmpVideo, { recursive: true, force: true });
      console.log(`video: media/${file}`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
