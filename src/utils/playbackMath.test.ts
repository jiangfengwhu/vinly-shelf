import test from 'node:test';
import assert from 'node:assert/strict';
import richDadData from '../data/richDadCues.json';
import courageData from '../data/courageCues-v2.json';
import {
  clampCueIndex,
  computeOrbitPlacement,
  computeTonearmAngle,
  cueKaraokeProgress,
  findActiveCueIndex,
  formatTimecode,
  getChaptersFromCues,
} from './playbackMath';

test('findActiveCueIndex resolves exact cue boundaries and clamps out-of-range times', () => {
  const cues = richDadData.cues;
  assert.equal(findActiveCueIndex(cues, -5), 0);
  assert.equal(findActiveCueIndex(cues, 0), 0);
  assert.equal(findActiveCueIndex(cues, 6.11), 1);
  assert.equal(findActiveCueIndex(cues, 22.0), 4);
  assert.equal(findActiveCueIndex(cues, 999), cues.length - 1);
  assert.equal(findActiveCueIndex([], 10), 0);
});

test('findActiveCueIndex holds previous cue during inter-cue gaps (no 2->1->3 jump)', () => {
  // courageCues-v2 has a 0.35s breathing gap between w2 (idx 1, ends 11.48)
  // and c1 (idx 2, starts 11.83); the old fallback returned 0 inside the gap.
  const cues = courageData.cues;
  assert.equal(findActiveCueIndex(cues, 11.6), 1);
  const seq: number[] = [];
  for (let t = 0; t <= courageData.totalDuration + 1; t += 1 / 60) {
    const i = findActiveCueIndex(cues, t);
    if (seq[seq.length - 1] !== i) seq.push(i);
  }
  assert.deepEqual(seq, cues.map((_, i) => i));
});

test('formatTimecode produces MM:SS tabular strings safely', () => {
  assert.equal(formatTimecode(0), '00:00');
  assert.equal(formatTimecode(-4), '00:00');
  assert.equal(formatTimecode(Number.NaN), '00:00');
  assert.equal(formatTimecode(9.9), '00:09');
  assert.equal(formatTimecode(75.79), '01:15');
});

test('computeOrbitPlacement places active item at focal apex and curves neighbors along arc', () => {
  const center = computeOrbitPlacement(3, 3, 320, 16, 3);
  assert.equal(center.isActive, true);
  assert.equal(center.x, 0);
  assert.equal(center.y, 0);
  assert.equal(center.scale, 1);
  assert.equal(center.opacity, 1);

  const next = computeOrbitPlacement(4, 3, 320, 16, 3);
  const prev = computeOrbitPlacement(2, 3, 320, 16, 3);
  assert.equal(next.isActive, false);
  assert.equal(next.x, prev.x);
  assert.ok(next.x < 0, 'neighbor curves inward to the left along the circular arc');
  assert.ok(next.y > 0 && prev.y < 0, 'neighbors spread symmetrically above and below apex');
  assert.ok(next.opacity < center.opacity);

  const far = computeOrbitPlacement(10, 3, 320, 16, 3);
  assert.equal(far.isVisible, false);
});

test('computeTonearmAngle reflects shelf, inserting, paused, and playing groove sweep', () => {
  assert.equal(computeTonearmAngle('shelf', false, 0), 0);
  assert.equal(computeTonearmAngle('inserting', false, 0), 6);
  assert.equal(computeTonearmAngle('playing', false, 0.5), 8);
  assert.equal(computeTonearmAngle('playing', true, 0), 21);
  assert.equal(computeTonearmAngle('playing', true, 1), 36);
});

test('getChaptersFromCues extracts 4 chapters cleanly from Rich Dad Poor Dad cues', () => {
  const chapters = getChaptersFromCues(richDadData.cues);
  assert.equal(chapters.length, 4);
  assert.equal(chapters[0].firstCueIndex, 0);
  assert.equal(chapters[0].cueCount, 4);
  assert.equal(chapters[1].firstCueIndex, 4);
  assert.equal(chapters[1].cueCount, 5);
  assert.equal(chapters[2].firstCueIndex, 9);
  assert.equal(chapters[3].firstCueIndex, 12);
});

test('pre-generated Rich Dad Poor Dad cues are strictly monotonic and valid', () => {
  const { cues, totalDuration } = richDadData;
  assert.ok(totalDuration > 60);
  assert.equal(cues.length, 14);
  for (let i = 0; i < cues.length; i++) {
    assert.ok(cues[i].endTime > cues[i].startTime, `cue ${i} has positive duration`);
    if (i > 0) {
      assert.ok(cues[i].startTime >= cues[i - 1].endTime - 0.001, `cue ${i} follows previous`);
    }
  }
  assert.equal(clampCueIndex(-3, cues.length), 0);
  assert.equal(clampCueIndex(99, cues.length), cues.length - 1);
});

test('cueKaraokeProgress fills 0->1 across the cue window and clamps outside', () => {
  const cue = courageData.cues[2]; // c1, starts after the breathing gap
  assert.equal(cueKaraokeProgress(cue, cue.startTime - 1), 0);
  assert.equal(cueKaraokeProgress(cue, cue.startTime), 0);
  const mid = (cue.startTime + cue.endTime) / 2;
  assert.ok(Math.abs(cueKaraokeProgress(cue, mid) - 0.5) < 1e-9);
  assert.equal(cueKaraokeProgress(cue, cue.endTime), 1);
  assert.equal(cueKaraokeProgress(cue, cue.endTime + 5), 1);
});
