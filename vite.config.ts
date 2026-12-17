import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

// "Backed Vibes (clean)" by Kevin MacLeod (incompetech.com), CC BY 4.0.
// Stored as base64 parts; concatenated decode must hash to the original mp3.
function decodeBgmParts(): Buffer {
  const dir = path.resolve(__dirname, 'src/assets/bgm');
  const parts = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('bgm-backed-vibes-clean.b64.part-'))
    .sort();
  if (parts.length === 0) throw new Error('BGM base64 parts missing in src/assets/bgm/');
  const b64 = parts.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
  return Buffer.from(b64, 'base64');
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Export BGM track ships inside the repo as base64 text parts
      // (src/assets/bgm/*.b64.part-*) because the push tooling is UTF-8
      // only and corrupts raw binaries. Decode in memory and serve at
      // /audio/bgm-backed-vibes-clean.mp3 — no download step, works
      // offline. On build, write the decoded mp3 into dist/audio/.
      {
        name: 'in-repo-export-bgm',
        configureServer(server) {
          let cached: Buffer | null = null;
          server.middlewares.use('/audio/bgm-backed-vibes-clean.mp3', (_req, res, next) => {
            try {
              if (!cached) cached = decodeBgmParts();
              res.setHeader('Content-Type', 'audio/mpeg');
              res.setHeader('Content-Length', String(cached.length));
              res.end(cached);
            } catch (err) {
              console.error('[bgm] in-repo decode failed:', err);
              next();
            }
          });
        },
        configurePreviewServer(server) {
          let cached: Buffer | null = null;
          server.middlewares.use('/audio/bgm-backed-vibes-clean.mp3', (_req, res, next) => {
            try {
              if (!cached) cached = decodeBgmParts();
              res.setHeader('Content-Type', 'audio/mpeg');
              res.setHeader('Content-Length', String(cached.length));
              res.end(cached);
            } catch (err) {
              console.error('[bgm] in-repo preview decode failed:', err);
              next();
            }
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distAudio = path.resolve(__dirname, 'dist/audio');
          fs.mkdirSync(distAudio, {recursive: true});
          fs.writeFileSync(
            path.join(distAudio, 'bgm-backed-vibes-clean.mp3'),
            decodeBgmParts(),
          );
        },
      },

      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
