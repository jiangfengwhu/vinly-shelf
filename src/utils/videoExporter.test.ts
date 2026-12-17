import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPORT_BGM_GAIN,
  EXPORT_BGM_URL,
  computeTurntableLoopSpec,
} from './videoExporter';

test('EXPORT_BGM_GAIN is boosted for clear audibility under narration', () => {
  assert.equal(EXPORT_BGM_URL, '/audio/bgm-backed-vibes-clean.mp3');
  assert.ok(EXPORT_BGM_GAIN >= 0.35 && EXPORT_BGM_GAIN <= 0.5);
});

test('computeTurntableLoopSpec creates exact 2*PI seamless platter loop at 30fps', () => {
  const spec = computeTurntableLoopSpec(30, 8.2, 195.15);
  assert.equal(spec.fps, 30);
  assert.equal(spec.introFrames, 246);
  assert.equal(spec.totalFrames, Math.ceil(195.15 * 30));
  assert.equal(spec.loopFrames, 72);

  // Total rotation across one full loop cycle must equal exact 2*PI radians (zero seam)
  const totalRotationRad = spec.loopFrames * (1 / spec.fps) * spec.loopOmegaRadPerSec;
  assert.ok(Math.abs(totalRotationRad - Math.PI * 2) < 1e-9);
});

test('computeTurntableLoopSpec clamps introFrames when exporting short preview clips', () => {
  const spec = computeTurntableLoopSpec(30, 8.2, 5);
  assert.equal(spec.totalFrames, 150);
  assert.equal(spec.introFrames, 150);
});
