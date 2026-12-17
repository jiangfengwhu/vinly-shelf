import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISC_RADIUS,
  INTRO_TOTAL_DURATION_SEC,
  PLATTER_WORLD_POS,
  SHELF_FRONT_Z,
  SLEEVE_CLEARANCE_START_Z,
  SLEEVE_PULLOUT_Z,
  TURNTABLE_WORLD_POS,
  UPPER_SHELF_TOP_Y,
  computeDragArcProgress,
  computeListeningCameraPose,
  computeSafeSleeveRotation,
  computeShelfCameraPose,
  evaluateIntroStep,
  isOverTurntableDropZone,
  sampleParabolicArc,
  sampleTurntableFlightPose,
} from './cameraChoreography';

test('evaluateIntroStep progresses strictly through overview -> hover -> pull-out -> drag -> push-in -> listening right at 6.11s', () => {
  assert.equal(evaluateIntroStep(0), 'overview');
  assert.equal(evaluateIntroStep(0.8), 'hover-sweep');
  assert.equal(evaluateIntroStep(2.0), 'select-pull');
  assert.equal(evaluateIntroStep(3.5), 'drag-to-turntable');
  assert.equal(evaluateIntroStep(5.2), 'camera-push-in');
  assert.equal(evaluateIntroStep(6.05), 'camera-push-in');
  assert.equal(evaluateIntroStep(INTRO_TOTAL_DURATION_SEC), 'listening');
});

test('computeSafeSleeveRotation guarantees zero rotation inside shelf to prevent neighbor clipping', () => {
  assert.equal(computeSafeSleeveRotation(0.01, -0.54), 0);
  assert.equal(computeSafeSleeveRotation(0.18, -0.54), 0);
  assert.equal(computeSafeSleeveRotation(SLEEVE_CLEARANCE_START_Z, -0.54), 0);
  const mid = computeSafeSleeveRotation((SLEEVE_CLEARANCE_START_Z + SLEEVE_PULLOUT_Z) / 2, -0.54);
  assert.ok(mid < -0.2 && mid > -0.35);
  assert.ok(Math.abs(computeSafeSleeveRotation(SLEEVE_PULLOUT_Z, -0.54) - -0.54) < 1e-12);
});

test('computeDragArcProgress clamps outside drag window and progresses monotonically inside', () => {
  assert.equal(computeDragArcProgress(1.0), 0);
  assert.equal(computeDragArcProgress(2.8), 0);
  const mid = computeDragArcProgress(3.675);
  assert.ok(mid > 0.45 && mid < 0.55);
  assert.equal(computeDragArcProgress(4.55), 1);
  assert.equal(computeDragArcProgress(6.2), 1);
});

test('sampleTurntableFlightPose NEVER clips the upper shelf plank across 100 sampled flight steps', () => {
  const start: [number, number, number] = [0.03, 0.275, 0.382];
  const end = PLATTER_WORLD_POS;

  for (let i = 0; i <= 100; i++) {
    const t = i / 100;
    const pose = sampleTurntableFlightPose(start, end, t);
    const halfY = Math.abs(Math.sin(pose.rotZ)) * DISC_RADIUS + 0.002;
    const discBottomY = pose.pos[1] - halfY;
    const discBackZ = pose.pos[2] - DISC_RADIUS;

    if (discBackZ <= SHELF_FRONT_Z + 0.01) {
      assert.ok(
        discBottomY > UPPER_SHELF_TOP_Y + 0.05,
        `Collision risk at t=${t.toFixed(2)}: discBottomY=${discBottomY.toFixed(3)}, discBackZ=${discBackZ.toFixed(3)}`
      );
    }
  }

  const p0 = sampleTurntableFlightPose(start, end, 0);
  assert.deepEqual(p0.pos, start);
  assert.ok(Math.abs(p0.rotZ - Math.PI / 2) < 1e-12);

  const p1 = sampleTurntableFlightPose(start, end, 1);
  assert.deepEqual(p1.pos, end);
  assert.equal(p1.rotZ, 0);
});

test('sampleParabolicArc matches endpoints and lifts cleanly at midpoint', () => {
  const start: [number, number, number] = [-0.2, 0.22, 0.1];
  const end = PLATTER_WORLD_POS;
  const p0 = sampleParabolicArc(start, end, 0, 0.25);
  const pMid = sampleParabolicArc(start, end, 0.5, 0.25);
  const p1 = sampleParabolicArc(start, end, 1, 0.25);

  assert.deepEqual(p0, start);
  assert.ok(Math.abs(p1[0] - end[0]) < 1e-12);
  assert.ok(Math.abs(p1[1] - end[1]) < 1e-12);
  assert.ok(Math.abs(p1[2] - end[2]) < 1e-12);
  assert.ok(pMid[1] > Math.max(start[1], end[1]));
});

test('computeShelfCameraPose preserves telephoto 18deg FOV and widens distance on narrow mobile aspect', () => {
  const desktop = computeShelfCameraPose(1440 / 900);
  const mobile = computeShelfCameraPose(390 / 844);

  assert.equal(desktop.fov, 18);
  assert.equal(mobile.fov, 18);

  const distDesktop = Math.hypot(
    desktop.pos[0] - desktop.target[0],
    desktop.pos[1] - desktop.target[1],
    desktop.pos[2] - desktop.target[2]
  );
  const distMobile = Math.hypot(
    mobile.pos[0] - mobile.target[0],
    mobile.pos[1] - mobile.target[1],
    mobile.pos[2] - mobile.target[2]
  );
  assert.ok(distMobile > distDesktop);
});

test('computeListeningCameraPose frames turntable on left half for desktop/1080p and upper half for mobile', () => {
  const hd = computeListeningCameraPose(1920 / 1080);
  const mobile = computeListeningCameraPose(390 / 844);

  assert.ok(hd.target[0] > TURNTABLE_WORLD_POS[0]);
  assert.ok(mobile.target[1] < TURNTABLE_WORLD_POS[1]);
});

test('isOverTurntableDropZone detects platter proximity accurately', () => {
  assert.equal(isOverTurntableDropZone(PLATTER_WORLD_POS[0], PLATTER_WORLD_POS[2]), true);
  assert.equal(isOverTurntableDropZone(PLATTER_WORLD_POS[0] + 0.18, PLATTER_WORLD_POS[2] + 0.1), true);
  assert.equal(isOverTurntableDropZone(-0.5, 0.05), false);
});
