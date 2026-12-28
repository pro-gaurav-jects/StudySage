/**
 * Lightweight SM-2 spaced repetition scheduler inspired by Anki/RemNote.
 * Runs 100% locally in the browser with zero external dependencies.
 */

export type SrsRating = 'again' | 'hard' | 'good' | 'easy';

export interface SrsCardState {
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  dueAtMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MIN_MS = 10 * 60 * 1000;

export const INITIAL_SRS_STATE: SrsCardState = {
  intervalDays: 0,
  easeFactor: 2.5,
  repetitions: 0,
  dueAtMs: 0,
};

export function computeNextSrsState(
  prev: SrsCardState | undefined,
  rating: SrsRating,
  nowMs: number = Date.now(),
): SrsCardState {
  const state = prev ?? INITIAL_SRS_STATE;

  if (rating === 'again') {
    return {
      intervalDays: 0,
      easeFactor: Math.max(1.3, Number((state.easeFactor - 0.2).toFixed(2))),
      repetitions: 0,
      dueAtMs: nowMs + TEN_MIN_MS,
    };
  }

  let nextReps = state.repetitions + 1;
  let nextEase = state.easeFactor;
  let nextInterval = 1;

  if (rating === 'hard') {
    nextEase = Math.max(1.3, Number((state.easeFactor - 0.15).toFixed(2)));
    nextInterval = state.repetitions === 0 ? 0.5 : Math.max(1, Math.round(state.intervalDays * 1.2));
  } else if (rating === 'good') {
    if (state.repetitions === 0) nextInterval = 1;
    else if (state.repetitions === 1) nextInterval = 4;
    else nextInterval = Math.max(1, Math.round(state.intervalDays * nextEase));
  } else {
    // easy
    nextEase = Math.min(3.0, Number((state.easeFactor + 0.15).toFixed(2)));
    if (state.repetitions === 0) nextInterval = 3;
    else if (state.repetitions === 1) nextInterval = 6;
    else nextInterval = Math.max(2, Math.round(state.intervalDays * nextEase * 1.3));
  }

  return {
    intervalDays: nextInterval,
    easeFactor: nextEase,
    repetitions: nextReps,
    dueAtMs: nowMs + Math.round(nextInterval * DAY_MS),
  };
}

export function isCardDue(state: SrsCardState | undefined, nowMs: number = Date.now()): boolean {
  if (!state) return true;
  return state.dueAtMs <= nowMs;
}

export function formatSrsInterval(days: number): string {
  if (days <= 0) return '10m';
  if (days < 1) return '12h';
  if (days === 1) return '1d';
  if (days < 30) return `${days}d`;
  const months = Math.round((days / 30) * 10) / 10;
  return `${months}mo`;
}
