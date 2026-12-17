import * as THREE from 'three';

function applyCrispFiltering(tex: THREE.CanvasTexture, maxAnisotropy: number, isSrgb = true): THREE.CanvasTexture {
  if (isSrgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a fine procedural micro-grain bump/roughness map so matte powder-coated metal,
 * archival cardboard, leatherette, and wood never look like flat uniform CG plastic.
 */
export function createMicroGrainTexture(
  contrast = 26,
  repeatX = 4,
  repeatY = 4
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < data.length; i += 4) {
    const v = 128 + (rand() - 0.5) * contrast * 2;
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a rich warm oiled American Walnut wood-grain texture & matching pore bump map
 * for the Braun PS 500 audiophile turntable lower cabinet plinth.
 */
export function createWalnutWoodTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext('2d')!;

  const baseGrad = cctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0, '#3e291b');
  baseGrad.addColorStop(0.5, '#4b3221');
  baseGrad.addColorStop(1, '#342216');
  cctx.fillStyle = baseGrad;
  cctx.fillRect(0, 0, w, h);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, w, h);

  let seed = 7391;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < h; y++) {
    const wave1 = Math.sin(y * 0.045) * 0.5 + 0.5;
    const wave2 = Math.sin(y * 0.14 + Math.cos(y * 0.025) * 2.2) * 0.5 + 0.5;
    const n = (rand() - 0.5) * 0.25;
    const tone = wave1 * 0.45 + wave2 * 0.45 + n;

    const r = Math.round(46 + tone * 38);
    const g = Math.round(30 + tone * 25);
    const b = Math.round(19 + tone * 15);
    cctx.fillStyle = `rgba(${r},${g},${b},0.65)`;
    cctx.fillRect(0, y, w, 1);

    const bv = Math.round(112 + tone * 34);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(0, y, w, 1);
  }

  for (let i = 0; i < 42; i++) {
    const y0 = rand() * h;
    const amp = 4 + rand() * 14;
    const freq = 0.004 + rand() * 0.008;
    const phase = rand() * Math.PI * 2;
    const dark = rand() > 0.35;
    cctx.strokeStyle = dark
      ? `rgba(24, 14, 8, ${0.14 + rand() * 0.18})`
      : `rgba(116, 80, 50, ${0.1 + rand() * 0.12})`;
    cctx.lineWidth = 1.2 + rand() * 2.4;
    cctx.beginPath();
    for (let x = 0; x <= w; x += 16) {
      const yy = y0 + Math.sin(x * freq + phase) * amp;
      if (x === 0) cctx.moveTo(x, yy);
      else cctx.lineTo(x, yy);
    }
    cctx.stroke();
  }

  for (let i = 0; i < 2400; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 8 + rand() * 28;
    cctx.fillStyle = `rgba(18, 10, 6, ${0.16 + rand() * 0.22})`;
    cctx.fillRect(x, y, len, 1);
    bctx.fillStyle = 'rgba(72, 72, 72, 0.55)';
    bctx.fillRect(x, y, len, 1);
  }

  const map = applyCrispFiltering(new THREE.CanvasTexture(colorCanvas), maxAnisotropy, true);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const bumpMap = applyCrispFiltering(new THREE.CanvasTexture(bumpCanvas), maxAnisotropy, false);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

/**
 * Generates a fine brushed-charcoal directional grain map for the architectural reading shelf.
 */
export function createBrushedShelfTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  cctx.fillStyle = '#252524';
  cctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y++) {
    const streak = (rand() - 0.5) * 14;
    const base = Math.round(37 + streak * 0.5);
    cctx.fillStyle = `rgb(${base},${base},${base - 1})`;
    cctx.fillRect(0, y, size, 1);

    const bVal = Math.round(128 + streak * 2.1);
    bctx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bctx.fillRect(0, y, size, 1);
  }

  for (let i = 0; i < 4000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const alpha = rand() * 0.055;
    cctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    cctx.fillRect(x, y, 2, 1);
  }

  const map = applyCrispFiltering(new THREE.CanvasTexture(colorCanvas), maxAnisotropy, true);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1);

  const bumpMap = applyCrispFiltering(new THREE.CanvasTexture(bumpCanvas), maxAnisotropy, false);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 1);

  return { map, bumpMap };
}

/**
 * Generates a museum-grade 2048x2048 Braun PS 500 brushed satin-aluminum top deck plate texture
 * WITH baked soft Ambient Occlusion shadow pools around platter overhang, gimbal base, knobs,
 * perimeter bezel, and razor-sharp Dieter Rams silkscreen legends + matching brushed bump map.
 */
export function createTurntableTopDeckTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const deckW = 0.396;
  const deckD = 0.328;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const toPxX = (lx: number) => ((lx / deckW) + 0.5) * size;
  const toPxY = (lz: number) => ((lz / deckD) + 0.5) * size;
  const scaleR = (rMeters: number) => (rMeters / deckW) * size;

  const metalGrad = ctx.createLinearGradient(0, 0, size, size);
  metalGrad.addColorStop(0, '#c2bfb6');
  metalGrad.addColorStop(0.45, '#b8b5ac');
  metalGrad.addColorStop(1, '#aca9a0');
  ctx.fillStyle = metalGrad;
  ctx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  let seed = 9187;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let y = 0; y < size; y += 2) {
    const delta = (rand() - 0.5) * 12;
    ctx.fillStyle = delta > 0 ? `rgba(255,255,255,${delta * 0.008})` : `rgba(0,0,0,${-delta * 0.009})`;
    ctx.fillRect(0, y, size, 2);

    const bv = Math.round(128 + delta * 2.6);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(0, y, size, 2);
  }

  const drawEdgeShadow = (x: number, y: number, w: number, h: number, x2: number, y2: number) => {
    const g = ctx.createLinearGradient(x, y, x2, y2);
    g.addColorStop(0, 'rgba(18, 16, 14, 0.32)');
    g.addColorStop(1, 'rgba(18, 16, 14, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(Math.min(x, x2), Math.min(y, y2), w, h);
  };
  drawEdgeShadow(0, 0, size, 24, 0, 24);
  drawEdgeShadow(0, size, size, 24, 0, size - 24);
  drawEdgeShadow(0, 0, 24, size, 24, 0);
  drawEdgeShadow(size, 0, 24, size, size - 24, 0);

  ctx.strokeStyle = 'rgba(28, 26, 24, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  const drawBakedAO = (lx: number, lz: number, innerR: number, outerR: number, strength = 0.42) => {
    const cx = toPxX(lx);
    const cy = toPxY(lz);
    const r0 = scaleR(innerR);
    const r1 = scaleR(outerR);
    const g = ctx.createRadialGradient(cx, cy, r0, cx, cy, r1);
    g.addColorStop(0, `rgba(14, 14, 15, ${strength})`);
    g.addColorStop(0.55, `rgba(14, 14, 15, ${strength * 0.48})`);
    g.addColorStop(1, 'rgba(14, 14, 15, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r1, 0, Math.PI * 2);
    ctx.fill();
  };

  drawBakedAO(-0.04, 0.005, 0.135, 0.172, 0.56);
  drawBakedAO(0.148, -0.115, 0.022, 0.056, 0.48);
  drawBakedAO(0.174, -0.088, 0.005, 0.02, 0.36);
  drawBakedAO(0.145, 0.025, 0.004, 0.018, 0.34);
  drawBakedAO(-0.156, 0.122, 0.011, 0.028, 0.36);
  drawBakedAO(0.156, 0.122, 0.011, 0.028, 0.36);
  drawBakedAO(0.104, 0.122, 0.006, 0.019, 0.32);

  ctx.textBaseline = 'middle';

  ctx.fillStyle = 'rgba(26, 25, 24, 0.84)';
  ctx.font = '700 22px "Plus Jakarta Sans", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('BRAUN', toPxX(-0.184), toPxY(-0.142));

  ctx.fillStyle = 'rgba(42, 40, 38, 0.68)';
  ctx.font = '500 14px "IBM Plex Mono", monospace';
  ctx.fillText('PS 500', toPxX(-0.184), toPxY(-0.118));

  const spdCx = toPxX(-0.156);
  const spdCy = toPxY(0.122);
  const spdTickR = scaleR(0.021);
  const spdLabels = [
    { deg: -135, label: 'OFF', color: 'rgba(176, 46, 38, 0.92)' },
    { deg: -90, label: '33⅓', color: 'rgba(28, 27, 25, 0.88)' },
    { deg: -45, label: '45', color: 'rgba(28, 27, 25, 0.88)' },
  ];
  ctx.font = '600 12px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  spdLabels.forEach(({ deg, label, color }) => {
    const rad = (deg * Math.PI) / 180;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(spdCx + Math.cos(rad) * (spdTickR - 6), spdCy + Math.sin(rad) * (spdTickR - 6));
    ctx.lineTo(spdCx + Math.cos(rad) * spdTickR, spdCy + Math.sin(rad) * spdTickR);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.fillText(
      label,
      spdCx + Math.cos(rad) * (spdTickR + 15),
      spdCy + Math.sin(rad) * (spdTickR + 13)
    );
  });

  const pitchCx = toPxX(0.156);
  const pitchCy = toPxY(0.122);
  const pitchR = scaleR(0.021);
  for (let i = -4; i <= 4; i++) {
    const rad = ((-90 + i * 22) * Math.PI) / 180;
    const isZero = i === 0;
    ctx.strokeStyle = isZero ? 'rgba(182, 84, 34, 0.92)' : 'rgba(34, 32, 30, 0.65)';
    ctx.lineWidth = isZero ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(pitchCx + Math.cos(rad) * (pitchR - 5), pitchCy + Math.sin(rad) * (pitchR - 5));
    ctx.lineTo(pitchCx + Math.cos(rad) * (pitchR + (isZero ? 2 : 0)), pitchCy + Math.sin(rad) * (pitchR + (isZero ? 2 : 0)));
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(34, 32, 30, 0.76)';
  ctx.font = '600 11px "IBM Plex Mono", monospace';
  ctx.fillText('PITCH', pitchCx, pitchCy + pitchR + 17);

  ctx.strokeStyle = 'rgba(30, 29, 27, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(toPxX(0.088), toPxY(0.086));
  ctx.lineTo(toPxX(0.184), toPxY(0.086));
  ctx.stroke();

  ctx.fillStyle = 'rgba(34, 32, 30, 0.72)';
  ctx.font = '600 10.5px "IBM Plex Mono", monospace';
  ctx.fillText('START', toPxX(0.104), toPxY(0.146));

  const map = applyCrispFiltering(new THREE.CanvasTexture(colorCanvas), maxAnisotropy, true);
  const bumpMap = applyCrispFiltering(new THREE.CanvasTexture(bumpCanvas), maxAnisotropy, false);
  return { map, bumpMap };
}

/**
 * Generates a high-resolution concentric micro-groove bump map spanning the entire Picture Disc.
 */
export function createVinylGrooveBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let r = 84; r < 502; r += 2.6) {
    const isGap = Math.abs(r - 220) < 3 || Math.abs(r - 340) < 3 || Math.abs(r - 442) < 3;
    const wave = Math.sin(r * 1.1) * 20;
    const v = isGap ? 118 : Math.round(128 + wave);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgb(${v},${v},${v})`;
    ctx.lineWidth = isGap ? 2.0 : 1.0;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 74, 0, Math.PI * 2);
  ctx.fillStyle = '#808080';
  ctx.fill();

  return applyCrispFiltering(new THREE.CanvasTexture(canvas), maxAnisotropy, false);
}

/**
 * Generates authentic dual-row machined aluminum stroboscope dots around the platter outer rim.
 */
export function createStrobeRimTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const metalGrad = ctx.createLinearGradient(0, 0, 0, h);
  metalGrad.addColorStop(0, '#3a3b3d');
  metalGrad.addColorStop(0.5, '#202123');
  metalGrad.addColorStop(1, '#313235');
  ctx.fillStyle = metalGrad;
  ctx.fillRect(0, 0, w, h);

  const dots = 96;
  for (let i = 0; i < dots; i++) {
    const x = (i / dots) * w + 4;
    ctx.fillStyle = 'rgba(232, 234, 236, 0.85)';
    ctx.beginPath();
    ctx.arc(x, h * 0.34, 3.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(206, 208, 212, 0.65)';
    ctx.beginPath();
    ctx.arc(x + 2, h * 0.68, 2.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = applyCrispFiltering(new THREE.CanvasTexture(canvas), maxAnisotropy, true);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/**
 * Generates a concentric ribbed anti-static rubber turntable mat texture.
 */
export function createPlatterMatTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#181819';
  ctx.fillRect(0, 0, size, size);

  [64, 118, 174, 224, 244].forEach((r) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r - 2.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
  });

  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.fillStyle = '#131314';
  ctx.fill();

  return applyCrispFiltering(new THREE.CanvasTexture(canvas), maxAnisotropy, true);
}

/**
 * Creates a crisp 1024x1024 FULL-COVER Picture Disc vinyl/CD CanvasTexture:
 * Renders the REAL published book cover across the ENTIRE circular disc face (r = 0..504px),
 * overlaid with delicate translucent concentric vinyl micro-grooves, subtle anisotropic sheen,
 * frosted inner clamp ring, and machined center spindle hole.
 */
export function createVinylDiscTexture(
  labelBg: string,
  accentColor: string,
  title: string,
  catalogNo: string,
  coverImg: HTMLImageElement | null,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const cx = size / 2;
  const cy = size / 2;
  const discR = 504;

  ctx.fillStyle = '#141416';
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, discR, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = labelBg;
  ctx.fillRect(0, 0, size, size);

  if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
    const ratio = coverImg.naturalWidth / coverImg.naturalHeight;
    let drawW = size;
    let drawH = size;
    if (ratio < 1) {
      drawW = size;
      drawH = size / ratio;
    } else {
      drawH = size;
      drawW = size * ratio;
    }
    const offsetY = ratio < 1 ? (size - drawH) * 0.36 : (size - drawH) * 0.5;
    ctx.drawImage(coverImg, (size - drawW) / 2, offsetY, drawW, drawH);

    const edgeVignette = ctx.createRadialGradient(cx, cy, discR * 0.72, cx, cy, discR);
    edgeVignette.addColorStop(0, 'rgba(0,0,0,0)');
    edgeVignette.addColorStop(0.84, 'rgba(0,0,0,0.08)');
    edgeVignette.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = edgeVignette;
    ctx.fillRect(0, 0, size, size);
  } else {
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 420, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f5ede0';
    ctx.font = '600 54px "Noto Serif SC", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(title.slice(0, 8), cx, cy - 80);
    ctx.font = '500 26px "IBM Plex Mono", monospace';
    ctx.fillStyle = accentColor;
    ctx.fillText(catalogNo, cx, cy + 120);
  }

  for (let r = 92; r < discR - 4; r += 4.2) {
    const isBandGap = Math.abs(r - 220) < 3.5 || Math.abs(r - 340) < 3.5 || Math.abs(r - 442) < 3.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = isBandGap
      ? 'rgba(0, 0, 0, 0.24)'
      : r % 8 < 4
        ? 'rgba(0, 0, 0, 0.11)'
        : 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = isBandGap ? 2.2 : 1.0;
    ctx.stroke();
  }

  const sheen = ctx.createConicGradient(0.45, cx, cy);
  sheen.addColorStop(0.0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.08, 'rgba(255,250,242,0.11)');
  sheen.addColorStop(0.18, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.49, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.57, 'rgba(218,232,252,0.08)');
  sheen.addColorStop(0.67, 'rgba(255,255,255,0)');
  sheen.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.beginPath();
  ctx.arc(cx, cy, discR, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, discR - 2, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 76, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(18, 17, 16, 0.34)';
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 250, 240, 0.42)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 76, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 52, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(225, 224, 220, 0.65)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fillStyle = '#09090a';
  ctx.fill();

  return applyCrispFiltering(new THREE.CanvasTexture(canvas), maxAnisotropy, true);
}

function sampleCoverEdgeColor(img: HTMLImageElement, fallbackHex: string): string {
  try {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 16, 16);
    const d = ctx.getImageData(1, 2, 1, 1).data;
    return `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
  } catch {
    return fallbackHex;
  }
}

export function createRealBookSleeveTexture(
  coverImg: HTMLImageElement,
  fallbackBg: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const edgeColor = sampleCoverEdgeColor(coverImg, fallbackBg);

  ctx.fillStyle = edgeColor;
  ctx.fillRect(0, 0, size, size);

  // Instant 24x24 bilinear upscaled ambient bleed (zero software blur main-thread stall!)
  const tiny = document.createElement('canvas');
  tiny.width = 24;
  tiny.height = 24;
  const tctx = tiny.getContext('2d')!;
  tctx.drawImage(coverImg, 0, 0, 24, 24);
  ctx.save();
  ctx.globalAlpha = 0.34;
  ctx.drawImage(tiny, 0, 0, size, size);
  ctx.restore();

  const ratio = coverImg.naturalWidth / Math.max(1, coverImg.naturalHeight);
  const padY = 30;
  const drawH = size - padY * 2;
  const drawW = Math.min(size - 32, drawH * ratio);
  const dx = (size - drawW) / 2;
  const dy = (size - drawH) / 2;

  ctx.drawImage(coverImg, dx, dy, drawW, drawH);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(dx, dy, drawW, drawH);

  const spineGrad = ctx.createLinearGradient(0, 0, 34, 0);
  spineGrad.addColorStop(0, 'rgba(0,0,0,0.34)');
  spineGrad.addColorStop(0.28, 'rgba(255,255,255,0.08)');
  spineGrad.addColorStop(0.55, 'rgba(0,0,0,0.14)');
  spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(0, 0, 34, size);

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  return applyCrispFiltering(new THREE.CanvasTexture(canvas), maxAnisotropy, true);
}

export function createCardboardEdgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#d7cdb8';
  ctx.fillRect(0, 0, 32, 256);
  ctx.fillStyle = '#1b1a18';
  ctx.fillRect(10, 0, 12, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createHardcoverSpineTexture(
  title: string,
  bgHex: string,
  textHex: string,
  foilHex?: string,
  maxAnisotropy = 8
): THREE.CanvasTexture {
  const w = 256;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 1.5);
  }

  const shade = ctx.createLinearGradient(0, 0, w, 0);
  shade.addColorStop(0, 'rgba(0,0,0,0.34)');
  shade.addColorStop(0.22, 'rgba(255,255,255,0.05)');
  shade.addColorStop(0.78, 'rgba(0,0,0,0.04)');
  shade.addColorStop(1, 'rgba(0,0,0,0.32)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  if (foilHex) {
    ctx.fillStyle = foilHex;
    ctx.fillRect(28, 144, w - 56, 10);
    ctx.fillRect(28, h - 154, w - 56, 10);
  }

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = textHex;
  ctx.font = '600 44px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 0, 0);
  ctx.restore();

  return applyCrispFiltering(new THREE.CanvasTexture(canvas), maxAnisotropy, true);
}

export function createPageBlockTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ece4d3';
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(130, 114, 92, 0.24)' : 'rgba(255, 255, 255, 0.3)';
    ctx.fillRect(x, 0, 1, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createWashiShadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#ebd0a6');
  bg.addColorStop(0.32, '#fce9c8');
  bg.addColorStop(0.55, '#fff0d6');
  bg.addColorStop(0.82, '#efd3a9');
  bg.addColorStop(1, '#d8b688');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  let seed = 8821;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  ctx.strokeStyle = 'rgba(176, 134, 82, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const len = 8 + rand() * 24;
    const ang = rand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  for (let y = 32; y < 490; y += 54) {
    ctx.fillStyle = 'rgba(145, 98, 52, 0.24)';
    ctx.fillRect(0, y, 512, 3);
    ctx.fillStyle = 'rgba(255, 250, 238, 0.26)';
    ctx.fillRect(0, y + 3, 512, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
