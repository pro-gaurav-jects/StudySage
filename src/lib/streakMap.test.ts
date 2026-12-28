import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStreakGrid,
  computeCurrentStreakFromLog,
  computeIntensityLevel,
  computeLongestStreakFromLog,
  normalizeActivityLog,
} from './streakMap';

test('computeIntensityLevel maps study counts into 5 GitHub-style levels', () => {
  assert.equal(computeIntensityLevel(0), 0);
  assert.equal(computeIntensityLevel(1), 1);
  assert.equal(computeIntensityLevel(2), 2);
  assert.equal(computeIntensityLevel(3), 2);
  assert.equal(computeIntensityLevel(4), 3);
  assert.equal(computeIntensityLevel(6), 3);
  assert.equal(computeIntensityLevel(7), 4);
  assert.equal(computeIntensityLevel(20), 4);
});

test('normalizeActivityLog migrates legacy date arrays without overwriting counts', () => {
  const merged = normalizeActivityLog(
    { '2026-12-28': 5 },
    ['2026-12-28T09:00:00Z', '2026-12-27', 'bad-date'],
  );
  assert.equal(merged['2026-12-28'], 5);
  assert.equal(merged['2026-12-27'], 1);
  assert.equal(merged['bad-date'], undefined);
});

test('computeCurrentStreakFromLog and computeLongestStreakFromLog compute runs accurately', () => {
  const log = {
    '2026-12-20': 2,
    '2026-12-21': 1,
    '2026-12-22': 3,
    '2026-12-23': 4,
    '2026-12-27': 1,
    '2026-12-28': 2,
  };
  assert.equal(computeCurrentStreakFromLog(log, '2026-12-28'), 2);
  assert.equal(computeCurrentStreakFromLog(log, '2026-12-29'), 2);
  assert.equal(computeCurrentStreakFromLog(log, '2026-12-30'), 0);
  assert.equal(computeLongestStreakFromLog(log), 4);
});

test('buildStreakGrid produces Sunday-aligned weeks with month labels and future flags', () => {
  const log = {
    '2026-12-28': 4,
    '2026-12-27': 1,
    '2026-12-01': 2,
    '2026-12-30': 9, // future relative to 2026-12-28
  };
  const grid = buildStreakGrid(log, '2026-12-28', 13);
  assert.equal(grid.weeks.length, 13);
  assert.ok(grid.weeks.every((w) => w.length === 7));
  assert.ok(grid.monthLabels.length >= 2);
  assert.equal(grid.totalActions, 7);
  assert.equal(grid.activeDays, 3);
  assert.equal(grid.currentStreak, 2);

  const flat = grid.weeks.flat();
  const todayCell = flat.find((c) => c.iso === '2026-12-28');
  const futureCell = flat.find((c) => c.iso === '2026-12-30');
  assert.ok(todayCell?.isToday);
  assert.equal(todayCell?.level, 3);
  assert.ok(futureCell?.isFuture);
  assert.equal(futureCell?.count, 0);
});
