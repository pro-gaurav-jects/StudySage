import { useMemo, useState } from 'react';
import { ArrowUpRight, CalendarDays, Flame } from 'lucide-react';
import {
  buildStreakGrid,
  formatStudyHours,
  STREAK_RANGE_WEEKS,
  type IntensityLevel,
  type StreakDayCell,
  type StreakRange,
} from '../lib/streakMap';

const DOT_LEVEL_CLASSES: Record<IntensityLevel, string> = {
  0: 'bg-surface-subtle border border-line/80',
  1: 'bg-[#B7DFD8] dark:bg-[#174843] border border-transparent',
  2: 'bg-[#73C1B5] dark:bg-[#1F6E65] border border-transparent',
  3: 'bg-[#2B9384] dark:bg-[#2BA894] border border-transparent',
  4: 'bg-[#0F5C52] dark:bg-[#57D8C2] border border-transparent',
};

const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Mon',
  3: 'Wed',
  5: 'Fri',
};

const RANGE_OPTIONS: { id: StreakRange; label: string; desc: string }[] = [
  { id: '1m', label: '1M', desc: 'past 5 weeks' },
  { id: '3m', label: '3M', desc: 'past 3 months' },
  { id: '6m', label: '6M', desc: 'past 6 months' },
  { id: '1y', label: '1Y', desc: 'past year' },
];

interface StudyStreakMapProps {
  activityLog: Record<string, number>;
  todayIso: string;
  defaultRange?: StreakRange;
}

export function StudyStreakMap({
  activityLog,
  todayIso,
  defaultRange = '6m',
}: StudyStreakMapProps) {
  const [range, setRange] = useState<StreakRange>(defaultRange);
  const [selectedCell, setSelectedCell] = useState<StreakDayCell | null>(null);

  const grid = useMemo(
    () => buildStreakGrid(activityLog, todayIso, STREAK_RANGE_WEEKS[range]),
    [activityLog, todayIso, range],
  );

  const activeRangeDesc = RANGE_OPTIONS.find((r) => r.id === range)?.desc ?? 'past 6 months';
  const monthLabelByCol = useMemo(() => {
    const map = new Map<number, string>();
    for (const m of grid.monthLabels) {
      map.set(m.colIndex, m.label);
    }
    return map;
  }, [grid.monthLabels]);

  const isYear = range === '1y';
  const dotSizeClass = isYear ? 'h-[10px] w-[10px]' : 'h-[13px] w-[13px]';
  const colWidthClass = isYear ? 'w-[10px]' : 'w-[13px]';
  const gapClass = isYear ? 'gap-[3px]' : 'gap-[5px]';
  const dayHeightClass = isYear ? 'h-[10px]' : 'h-[13px]';

  const inspectedCell =
    selectedCell ??
    grid.weeks
      .flat()
      .find((c) => c.isToday) ??
    null;

  const totalHoursFormatted = formatStudyHours(grid.totalSeconds);

  return (
    <section
      id="study-streak-map"
      aria-labelledby="streak-map-heading"
      className="animate-fade-up rounded-xl border border-line bg-surface p-5 shadow-card sm:p-6"
    >
      {/* Header + range selector */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="streak-map-heading"
            className="inline-flex items-center gap-2 text-base font-semibold text-ink"
          >
            <CalendarDays className="h-4 w-4 text-spruce" aria-hidden="true" />
            <span>Study activity</span>
          </h2>
          <p className="mt-0.5 text-xs text-ink-secondary tabular-nums">
            <strong className="font-mono text-ink">{totalHoursFormatted.value}</strong>{' '}
            {totalHoursFormatted.unit === 'hr' ? 'hour' : 'hours'} spent on StudySage in the{' '}
            {activeRangeDesc}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setRange(opt.id);
                setSelectedCell(null);
              }}
              aria-pressed={range === opt.id}
              className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                range === opt.id
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Compact streak summary stats */}
      <dl className="mt-4 grid grid-cols-2 gap-3 border-y border-line py-3.5 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-ink-muted">Current streak</dt>
          <dd className="mt-0.5 inline-flex items-baseline gap-1 text-spruce tabular-nums">
            <Flame className="h-3.5 w-3.5 self-center" aria-hidden="true" />
            <span className="font-mono text-base font-semibold">{grid.currentStreak}</span>
            <span className="text-xs font-medium text-ink-muted">
              {grid.currentStreak === 1 ? 'day' : 'days'}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-ink-muted">Longest streak</dt>
          <dd className="mt-0.5 inline-flex items-baseline gap-1 text-ink tabular-nums">
            <span className="font-mono text-base font-semibold">{grid.longestStreak}</span>
            <span className="text-xs font-medium text-ink-muted">
              {grid.longestStreak === 1 ? 'day' : 'days'}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-ink-muted">Active days</dt>
          <dd className="mt-0.5 font-mono text-base font-semibold text-ink tabular-nums">
            {grid.activeDays}
          </dd>
        </div>
        <div>
          <dt className="text-ink-muted">Hours spent</dt>
          <dd className="mt-0.5 inline-flex items-baseline gap-1 text-ink tabular-nums">
            <span className="font-mono text-base font-semibold">{totalHoursFormatted.value}</span>
            <span className="text-xs font-medium text-ink-muted">{totalHoursFormatted.unit}</span>
          </dd>
        </div>
      </dl>

      {/* Scrollable dotted days / weeks / months grid */}
      <div className="mt-4 overflow-x-auto pb-1">
        <div className="inline-flex min-w-fit flex-col gap-1.5">
          {/* Month labels row */}
          <div className="flex items-center pl-8">
            <div className={`flex ${gapClass}`}>
              {grid.weeks.map((_, colIdx) => {
                const label = monthLabelByCol.get(colIdx);
                return (
                  <div
                    key={colIdx}
                    className={`relative h-4 shrink-0 ${colWidthClass}`}
                  >
                    {label && (
                      <span className="absolute left-0 top-0 whitespace-nowrap font-mono text-[10px] font-medium text-ink-muted">
                        {label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Weekday axis + week columns of dots */}
          <div className="flex items-start gap-2">
            {/* Day labels */}
            <div className={`grid w-6 shrink-0 grid-rows-7 text-right ${gapClass}`}>
              {[0, 1, 2, 3, 4, 5, 6].map((dayIdx) => (
                <span
                  key={dayIdx}
                  className={`flex items-center justify-end font-mono text-[9px] leading-none text-ink-muted ${dayHeightClass}`}
                >
                  {WEEKDAY_LABELS[dayIdx] ?? ''}
                </span>
              ))}
            </div>

            {/* Week columns */}
            <div
              role="grid"
              aria-label="Study activity dotted calendar"
              className={`flex ${gapClass}`}
            >
              {grid.weeks.map((week, wIdx) => (
                <div key={wIdx} role="row" className={`grid grid-rows-7 ${gapClass}`}>
                  {week.map((cell) => {
                    if (cell.isFuture) {
                      return (
                        <span
                          key={cell.iso}
                          role="gridcell"
                          aria-hidden="true"
                          className={`${dotSizeClass} rounded-full opacity-0`}
                        />
                      );
                    }
                    const isActive = inspectedCell?.iso === cell.iso;
                    const tooltip = `${cell.label} — ${
                      cell.seconds <= 0
                        ? 'No study time logged'
                        : `${formatStudyHours(cell.seconds).text} spent`
                    }`;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        role="gridcell"
                        title={tooltip}
                        aria-label={tooltip}
                        onMouseEnter={() => setSelectedCell(cell)}
                        onFocus={() => setSelectedCell(cell)}
                        onClick={() => setSelectedCell(cell)}
                        className={`${dotSizeClass} rounded-full transition-transform hover:scale-125 focus:outline-none ${
                          DOT_LEVEL_CLASSES[cell.level]
                        } ${
                          cell.isToday
                            ? 'ring-1 ring-spruce ring-offset-1 ring-offset-surface'
                            : isActive
                              ? 'ring-1 ring-ink-muted ring-offset-1 ring-offset-surface'
                              : ''
                        }`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer: inspected day readout + Less/More dot legend */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <p className="tabular-nums">
          {inspectedCell ? (
            <>
              <span className="font-medium text-ink">{inspectedCell.label}</span>
              {' · '}
              {inspectedCell.seconds <= 0
                ? 'No study time logged'
                : `${formatStudyHours(inspectedCell.seconds).text} spent`}
              {inspectedCell.isToday ? ' (Today)' : ''}
            </>
          ) : (
            'Hover or tap any dot to inspect that day.'
          )}
        </p>

        <div className="flex items-center gap-1.5" aria-label="Activity intensity legend">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as IntensityLevel[]).map((level) => (
            <span
              key={level}
              aria-hidden="true"
              className={`h-[10px] w-[10px] rounded-full ${DOT_LEVEL_CLASSES[level]}`}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </section>
  );
}

interface MiniStreakDotsProps {
  activityLog: Record<string, number>;
  todayIso: string;
  onExpand: () => void;
}

/** Compact 5-week dotted streak strip for the Ask sidebar rail. */
export function MiniStreakDots({ activityLog, todayIso, onExpand }: MiniStreakDotsProps) {
  const grid = useMemo(() => buildStreakGrid(activityLog, todayIso, 5), [activityLog, todayIso]);
  const totalHoursFormatted = formatStudyHours(grid.totalSeconds);

  return (
    <section aria-labelledby="mini-streak-heading" className="border-t border-line pt-5">
      <div className="flex items-center justify-between gap-2">
        <h2
          id="mini-streak-heading"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink"
        >
          <Flame className="h-3.5 w-3.5 text-spruce" aria-hidden="true" />
          <span>{grid.currentStreak}d streak</span>
        </h2>
        <button
          type="button"
          onClick={onExpand}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-spruce transition-colors hover:text-spruce-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
        >
          <span>Full map</span>
          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        </button>
      </div>

      <button
        type="button"
        onClick={onExpand}
        aria-label="Open full study streak calendar"
        className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:border-spruce-border focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
      >
        <span className="flex items-center gap-2">
          {grid.weeks.map((week, wIdx) => (
            <span key={wIdx} className="grid grid-rows-7 gap-[4px]">
              {week.map((cell) => {
                if (cell.isFuture) {
                  return <span key={cell.iso} className="h-[8px] w-[8px] rounded-full opacity-0" />;
                }
                return (
                  <span
                    key={cell.iso}
                    title={`${cell.label}: ${formatStudyHours(cell.seconds).text} spent`}
                    className={`h-[8px] w-[8px] rounded-full ${DOT_LEVEL_CLASSES[cell.level]} ${
                      cell.isToday ? 'ring-1 ring-spruce ring-offset-1 ring-offset-surface' : ''
                    }`}
                  />
                );
              })}
            </span>
          ))}
        </span>

        <span className="block text-right text-[11px] leading-snug text-ink-muted tabular-nums">
          <span className="block font-mono font-semibold text-ink">{totalHoursFormatted.value}h</span>
          <span className="block">spent</span>
          <span className="mt-1 block font-mono text-[10px]">5 wks</span>
        </span>
      </button>
    </section>
  );
}
