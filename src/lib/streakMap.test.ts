import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStreakGrid,
  computeCurrentStreakFromLog,
  computeIntensityLevel,
  computeLongestStreakFromLog,
  formatStudyHours,
  normalizeActivityLog,
} from './streakMap.ts';

test('computeIntensityLevel maps study duration in seconds into 5 intensity levels', () => {
  assert.equal(computeIntensityLevel(0), 0);
  assert.equal(computeIntensityLevel(900), 1); // 0.25 hr
  assert.equal(computeIntensityLevel(1800), 2); // 0.5 hr
  assert.equal(computeIntensityLevel(4500), 2); // 1.25 hrs
  assert.equal(computeIntensityLevel(5400), 3); // 1.5 hrs
  assert.equal(computeIntensityLevel(10799), 3); // < 3 hrs
  assert.equal(computeIntensityLevel(10800), 4); // 3 hrs
  assert.equal(computeIntensityLevel(18000), 4); // 5 hrs
});

test('formatStudyHours formats zero, fractional, singular, and plural hours clearly', () => {
  assert.equal(formatStudyHours(0).text, '0 hrs');
  assert.equal(formatStudyHours(36).text, '0.01 hrs');
  assert.equal(formatStudyHours(1800).text, '0.5 hrs');
  assert.equal(formatStudyHours(3600).text, '1 hr');
  assert.equal(formatStudyHours(5400).text, '1.5 hrs');
  assert.equal(formatStudyHours(14400).text, '4 hrs');
});

test('normalizeActivityLog preserves recorded seconds and migrates legacy logs', () => {
  const merged = normalizeActivityLog(
    { '2026-12-28': 3600 },
    { '2026-12-28': 5, '2026-12-26': 2 },
    ['2026-12-27', 'bad-date'],
  );
  assert.equal(merged['2026-12-28'], 3600);
  assert.equal(merged['2026-12-27'], 300);
  assert.equal(merged['2026-12-26'], 600);
  assert.equal(merged['bad-date'], undefined);
});

test('computeCurrentStreakFromLog and computeLongestStreakFromLog compute runs accurately', () => {
  const log = {
    '2026-12-20': 1800,
    '2026-12-21': 900,
    '2026-12-22': 3600,
    '2026-12-23': 5400,
    '2026-12-27': 600,
    '2026-12-28': 2400,
  };
  assert.equal(computeCurrentStreakFromLog(log, '2026-12-28'), 2);
  assert.equal(computeCurrentStreakFromLog(log, '2026-12-29'), 2);
  assert.equal(computeCurrentStreakFromLog(log, '2026-12-30'), 0);
  assert.equal(computeLongestStreakFromLog(log), 4);
});

test('buildStreakGrid totals study hours and keeps future cells zeroed', () => {
  const log = {
    '2026-12-28': 5400, // 1.5 hrs (level 3)
    '2026-12-27': 1800, // 0.5 hr
    '2026-12-01': 3600, // 1 hr
    '2026-12-30': 99999, // future relative to 2026-12-28
  };
  const grid = buildStreakGrid(log, '2026-12-28', 13);
  assert.equal(grid.weeks.length, 13);
  assert.ok(grid.weeks.every((w) => w.length === 7));
  assert.ok(grid.monthLabels.length >= 2);
  assert.equal(grid.totalSeconds, 10800);
  assert.equal(grid.totalHours, 3);
  assert.equal(grid.activeDays, 3);
  assert.equal(grid.currentStreak, 2);

  const flat = grid.weeks.flat();
  const todayCell = flat.find((c) => c.iso === '2026-12-28');
  const futureCell = flat.find((c) => c.iso === '2026-12-30');
  assert.ok(todayCell?.isToday);
  assert.equal(todayCell?.level, 3);
  assert.equal(todayCell?.hours, 1.5);
  assert.ok(futureCell?.isFuture);
  assert.equal(futureCell?.seconds, 0);
});
