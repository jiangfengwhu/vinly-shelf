import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Export BGM mp3 is not committed (text-only push tooling). On dev,
      // auto-download it server-side the first time the exporter asks for
      // it, so `git pull && npm run dev` just works — no manual fetch step.
      {
        name: 'ensure-export-bgm',
        apply: 'serve',
        configureServer(server) {
          const bgmPath = path.resolve(__dirname, 'public/audio/bgm-backed-vibes-clean.mp3');
          const bgmSrc =
            'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Backed%20Vibes%20Clean.mp3';
          server.middlewares.use('/audio/bgm-backed-vibes-clean.mp3', async (_req, res, next) => {
            try {
              if (!fs.existsSync(bgmPath) || fs.statSync(bgmPath).size < 100000) {
                console.log('[bgm] downloading export BGM track...');
                const resp = await fetch(bgmSrc);
                if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                const buf = Buffer.from(await resp.arrayBuffer());
                fs.mkdirSync(path.dirname(bgmPath), {recursive: true});
                fs.writeFileSync(bgmPath, buf);
                console.log(`[bgm] saved ${(buf.length / 1024 / 1024).toFixed(1)} MB to public/audio/`);
              }
              res.setHeader('Content-Type', 'audio/mpeg');
              fs.createReadStream(bgmPath).pipe(res);
            } catch (err) {
              console.error('[bgm] auto-download failed:', err);
              next();
            }
          });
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
