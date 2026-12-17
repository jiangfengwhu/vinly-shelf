// Downloads the export BGM track into public/audio/ (run once after pull):
//   node scripts/fetch-bgm.mjs
// Track: "Backed Vibes (clean)" by Kevin MacLeod (incompetech.com),
// CC BY 4.0 — attribution line for post descriptions is in README.
// The mp3 is not committed because the push tooling here is text-only;
// the exporter falls back to a synth pad if this file is missing.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC =
  'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Backed%20Vibes%20Clean.mp3';
const dest = fileURLToPath(new URL('../public/audio/bgm-backed-vibes-clean.mp3', import.meta.url));

try {
  await access(dest);
  console.log('BGM already present:', dest);
  process.exit(0);
} catch {
  // not present, download below
}

const resp = await fetch(SRC);
if (!resp.ok) {
  console.error(`Download failed: HTTP ${resp.status} ${SRC}`);
  process.exit(1);
}
const buf = Buffer.from(await resp.arrayBuffer());
await mkdir(dirname(dest), { recursive: true });
await writeFile(dest, buf);
console.log(`BGM saved: ${dest} (${(buf.length / 1024 / 1024).toFixed(1)} MB)`);
