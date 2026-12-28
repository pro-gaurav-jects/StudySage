import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNextSrsState, formatSrsInterval, isCardDue } from './srs';

test('computeNextSrsState schedules progressive intervals for good ratings', () => {
  const now = 1_700_000_000_000;
  const r1 = computeNextSrsState(undefined, 'good', now);
  assert.equal(r1.intervalDays, 1);
  assert.equal(r1.repetitions, 1);
  assert.equal(isCardDue(r1, now), false);

  const r2 = computeNextSrsState(r1, 'good', now);
  assert.equal(r2.intervalDays, 4);
  assert.equal(r2.repetitions, 2);

  const r3 = computeNextSrsState(r2, 'good', now);
  assert.equal(r3.intervalDays, 10);
});

test('computeNextSrsState resets repetitions on again and softens ease factor', () => {
  const now = 1_700_000_000_000;
  const matured = { intervalDays: 10, easeFactor: 2.5, repetitions: 3, dueAtMs: now };
  const reset = computeNextSrsState(matured, 'again', now);
  assert.equal(reset.repetitions, 0);
  assert.equal(reset.intervalDays, 0);
  assert.ok(reset.easeFactor < 2.5);
  assert.equal(formatSrsInterval(reset.intervalDays), '10m');
});

test('formatSrsInterval formats minutes, hours, days, and months clearly', () => {
  assert.equal(formatSrsInterval(0), '10m');
  assert.equal(formatSrsInterval(0.5), '12h');
  assert.equal(formatSrsInterval(1), '1d');
  assert.equal(formatSrsInterval(6), '6d');
  assert.equal(formatSrsInterval(45), '1.5mo');
});
