export type IntensityLevel = 0 | 1 | 2 | 3 | 4;

export type StreakRange = '1m' | '3m' | '6m' | '1y';

export const STREAK_RANGE_WEEKS: Record<StreakRange, number> = {
  '1m': 5,
  '3m': 13,
  '6m': 26,
  '1y': 52,
};

export interface StreakDayCell {
  iso: string;
  label: string;
  count: number;
  level: IntensityLevel;
  isToday: boolean;
  isFuture: boolean;
  monthIndex: number;
}

export interface StreakMonthLabel {
  label: string;
  colIndex: number;
}

export interface StreakGridData {
  weeks: StreakDayCell[][];
  monthLabels: StreakMonthLabel[];
  totalActions: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  rangeWeeks: number;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function computeIntensityLevel(count: number): IntensityLevel {
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

function parseUtcDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function toIsoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatReadableDate(date: Date): string {
  const month = MONTH_NAMES[date.getUTCMonth()];
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  return `${month} ${day}, ${year}`;
}

export function normalizeActivityLog(
  rawLog: Record<string, number> | null | undefined,
  legacyDates: string[] = [],
): Record<string, number> {
  const log: Record<string, number> = {};
  if (rawLog && typeof rawLog === 'object') {
    for (const [key, value] of Object.entries(rawLog)) {
      const iso = key.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && Number.isFinite(value) && value > 0) {
        log[iso] = Math.floor(value);
      }
    }
  }
  for (const date of legacyDates) {
    const iso = date.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && !log[iso]) {
      log[iso] = 1;
    }
  }
  return log;
}

export function computeCurrentStreakFromLog(
  activityLog: Record<string, number>,
  todayIso: string,
): number {
  const today = parseUtcDay(todayIso);
  const cursor = new Date(today.getTime());

  if ((activityLog[toIsoDay(cursor)] ?? 0) <= 0) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if ((activityLog[toIsoDay(cursor)] ?? 0) <= 0) return 0;
  }

  let streak = 0;
  while ((activityLog[toIsoDay(cursor)] ?? 0) > 0) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export function computeLongestStreakFromLog(activityLog: Record<string, number>): number {
  const activeDates = Object.entries(activityLog)
    .filter(([, count]) => count > 0)
    .map(([iso]) => iso)
    .sort();

  if (activeDates.length === 0) return 0;

  let longest = 1;
  let running = 1;
  for (let i = 1; i < activeDates.length; i++) {
    const prev = parseUtcDay(activeDates[i - 1]);
    const curr = parseUtcDay(activeDates[i]);
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / (24 * 60 * 60 * 1000));
    if (diffDays === 1) {
      running += 1;
      if (running > longest) longest = running;
    } else if (diffDays > 1) {
      running = 1;
    }
  }
  return longest;
}

/**
 * Build a Sunday-aligned weeks × 7 days matrix modeled after GitHub's
 * contribution calendar, with month labels placed over the first week of each month.
 */
export function buildStreakGrid(
  activityLog: Record<string, number>,
  todayIso: string,
  rangeWeeks = 26,
): StreakGridData {
  const safeWeeks = Math.max(1, Math.min(53, Math.floor(rangeWeeks)));
  const today = parseUtcDay(todayIso);
  const todayKey = toIsoDay(today);

  // Align grid end to the Saturday of the current week
  const endSaturday = new Date(today.getTime());
  endSaturday.setUTCDate(endSaturday.getUTCDate() + (6 - endSaturday.getUTCDay()));

  const startSunday = new Date(endSaturday.getTime());
  startSunday.setUTCDate(startSunday.getUTCDate() - (safeWeeks * 7 - 1));

  const weeks: StreakDayCell[][] = [];
  const monthLabels: StreakMonthLabel[] = [];
  let lastMonthSeen = -1;
  let lastLabelCol = -10;
  let totalActions = 0;
  let activeDays = 0;

  for (let w = 0; w < safeWeeks; w++) {
    const weekCells: StreakDayCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cellDate = new Date(startSunday.getTime());
      cellDate.setUTCDate(startSunday.getUTCDate() + w * 7 + d);
      const iso = toIsoDay(cellDate);
      const isFuture = cellDate.getTime() > today.getTime();
      const isToday = iso === todayKey;
      const count = isFuture ? 0 : Math.max(0, Math.floor(activityLog[iso] ?? 0));

      if (!isFuture && count > 0) {
        totalActions += count;
        activeDays += 1;
      }

      if (d === 0) {
        const mIdx = cellDate.getUTCMonth();
        if (mIdx !== lastMonthSeen && w - lastLabelCol >= 2) {
          monthLabels.push({ label: MONTH_NAMES[mIdx], colIndex: w });
          lastMonthSeen = mIdx;
          lastLabelCol = w;
        }
      }

      weekCells.push({
        iso,
        label: formatReadableDate(cellDate),
        count,
        level: computeIntensityLevel(count),
        isToday,
        isFuture,
        monthIndex: cellDate.getUTCMonth(),
      });
    }
    weeks.push(weekCells);
  }

  return {
    weeks,
    monthLabels,
    totalActions,
    activeDays,
    currentStreak: computeCurrentStreakFromLog(activityLog, todayKey),
    longestStreak: computeLongestStreakFromLog(activityLog),
    rangeWeeks: safeWeeks,
  };
}
