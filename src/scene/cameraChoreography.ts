export type IntroStep =
  | 'overview'
  | 'hover-sweep'
  | 'select-pull'
  | 'drag-to-turntable'
  | 'camera-push-in'
  | 'listening';

export interface CameraPose {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface DiscFlightPose {
  pos: [number, number, number];
  rotZ: number;
}

export const TURNTABLE_WORLD_POS: [number, number, number] = [0.35, 0.438, -0.01];
export const PLATTER_WORLD_POS: [number, number, number] = [0.31, 0.5218, -0.005];

export const SHELF_FRONT_Z = 0.19;
export const UPPER_SHELF_TOP_Y = 0.438;
export const DISC_RADIUS = 0.1445;
export const SLEEVE_PULLOUT_Z = 0.48;
export const SLEEVE_CLEARANCE_START_Z = 0.31;
export const INTRO_TOTAL_DURATION_SEC = 6.11;

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function computeSafeSleeveRotation(
  currentZ: number,
  targetYawWhenClear: number
): number {
  const span = SLEEVE_PULLOUT_Z - SLEEVE_CLEARANCE_START_Z;
  const clearT = Math.max(0, Math.min(1, (currentZ - SLEEVE_CLEARANCE_START_Z) / span));
  if (clearT <= 0) return 0;
  return smoothstep(clearT) * targetYawWhenClear;
}

export function evaluateIntroStep(elapsedSec: number): IntroStep {
  if (elapsedSec < 0.35) return 'overview';
  if (elapsedSec < 2.05) return 'hover-sweep';
  if (elapsedSec < 2.85) return 'select-pull';
  if (elapsedSec < 4.55) return 'drag-to-turntable';
  if (elapsedSec < INTRO_TOTAL_DURATION_SEC) return 'camera-push-in';
  return 'listening';
}

export function computeDragArcProgress(elapsedSec: number): number {
  const start = 2.8;
  const end = 4.55;
  if (elapsedSec <= start) return 0;
  if (elapsedSec >= end) return 1;
  return (elapsedSec - start) / (end - start);
}

export function sampleTurntableFlightPose(
  start: readonly [number, number, number],
  end: readonly [number, number, number],
  t: number
): DiscFlightPose {
  const clamped = Math.max(0, Math.min(1, t));
  const liftY = Math.max(start[1] + 0.36, UPPER_SHELF_TOP_Y + 0.28, 0.72);
  const hoverY = Math.max(end[1] + 0.125, 0.65);
  const safeFrontZ = Math.max(start[2] + 0.08, SHELF_FRONT_Z + DISC_RADIUS + 0.145);
  const midX = start[0] + (end[0] - start[0]) * 0.22;

  if (clamped <= 0.36) {
    const p = smoothstep(clamped / 0.36);
    return {
      pos: [
        start[0] + (midX - start[0]) * p,
        start[1] + (liftY - start[1]) * p,
        start[2] + (safeFrontZ - start[2]) * p,
      ],
      rotZ: (Math.PI / 2) * (1 - p),
    };
  }

  if (clamped <= 0.78) {
    const p = smoothstep((clamped - 0.36) / 0.42);
    const archY = Math.sin(p * Math.PI) * 0.03;
    return {
      pos: [
        midX + (end[0] - midX) * p,
        liftY + (hoverY - liftY) * p + archY,
        safeFrontZ + (end[2] - safeFrontZ) * p,
      ],
      rotZ: 0,
    };
  }

  const p = smoothstep((clamped - 0.78) / 0.22);
  return {
    pos: [end[0], hoverY + (end[1] - hoverY) * p, end[2]],
    rotZ: 0,
  };
}

export function sampleParabolicArc(
  start: readonly [number, number, number],
  end: readonly [number, number, number],
  t: number,
  liftHeight = 0.24
): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const x = start[0] + (end[0] - start[0]) * clamped;
  const z = start[2] + (end[2] - start[2]) * clamped;
  const baseY = start[1] + (end[1] - start[1]) * clamped;
  const arcY = 4 * liftHeight * clamped * (1 - clamped);
  return [x, baseY + arcY, z];
}

export function computeShelfCameraPose(aspect: number): CameraPose {
  const safeAspect = Math.max(0.42, Math.min(2.6, Number.isFinite(aspect) ? aspect : 1.6));
  const yaw = -0.45;
  const pitch = 0.43;
  const target: [number, number, number] = [0.01, 0.295, 0.02];

  const baseDist = safeAspect >= 1.15 ? 3.55 : 3.55 * (1.12 / safeAspect);
  const dist = Math.max(3.35, Math.min(7.8, baseDist));

  const dx = -Math.sin(yaw) * Math.cos(pitch);
  const dy = Math.sin(pitch);
  const dz = Math.cos(yaw) * Math.cos(pitch);

  return {
    pos: [target[0] + dx * dist, target[1] + dy * dist, target[2] + dz * dist],
    target,
    fov: 18,
  };
}

export function computeListeningCameraPose(aspect: number): CameraPose {
  const safeAspect = Math.max(0.42, Math.min(2.6, Number.isFinite(aspect) ? aspect : 1.6));
  const [tx, ty, tz] = TURNTABLE_WORLD_POS;

  if (safeAspect >= 1.05) {
    const offsetRight = Math.min(0.32, Math.max(0.22, 0.185 * safeAspect));
    const target: [number, number, number] = [tx + offsetRight, ty + 0.04, tz + 0.01];
    const yaw = -0.2;
    const pitch = 0.84;
    const dist = safeAspect > 1.5 ? 1.84 : 2.02;
    const dx = -Math.sin(yaw) * Math.cos(pitch);
    const dy = Math.sin(pitch);
    const dz = Math.cos(yaw) * Math.cos(pitch);
    return {
      pos: [target[0] + dx * dist, target[1] + dy * dist, target[2] + dz * dist],
      target,
      fov: 21,
    };
  }

  const target: [number, number, number] = [tx - 0.01, ty - 0.17, tz + 0.16];
  const yaw = -0.05;
  const pitch = 0.96;
  const dist = Math.max(2.26, Math.min(2.85, 1.68 / safeAspect));
  const dx = -Math.sin(yaw) * Math.cos(pitch);
  const dy = Math.sin(pitch);
  const dz = Math.cos(yaw) * Math.cos(pitch);
  return {
    pos: [target[0] + dx * dist, target[1] + dy * dist, target[2] + dz * dist],
    target,
    fov: 22,
  };
}

export function isOverTurntableDropZone(x: number, z: number): boolean {
  const dx = x - PLATTER_WORLD_POS[0];
  const dz = z - PLATTER_WORLD_POS[2];
  return Math.hypot(dx, dz) <= 0.35;
}
