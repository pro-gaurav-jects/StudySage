import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Flame,
  RotateCcw,
  Shuffle,
  Trash2,
  XCircle,
} from 'lucide-react';
import { formatQuizCardsCsv } from '../lib/rag';
import {
  computeNextSrsState,
  formatSrsInterval,
  isCardDue,
  type SrsCardState,
  type SrsRating,
} from '../lib/srs';
import { safeLocalStorageSet } from '../lib/storage';
import { StudyStreakMap } from './StudyStreakMap';
import type { QuizCard } from '../types';

interface PracticeViewProps {
  enabledDocCount: number;
  cards: QuizCard[];
  customCards: QuizCard[];
  studyStreak: number;
  activityLog: Record<string, number>;
  todayIso: string;
  onDeleteCustomCard: (cardId: string) => void;
  onRecordActivity: () => void;
  onGenerateQuiz: () => void;
  onGoToNotes: () => void;
  onStorageWarning?: (message: string) => void;
  memoryCardsPanel?: React.ReactNode;
  memoryCardCount?: number;
}

type QuizMode = 'multiple-choice' | 'typed' | 'flashcards';
type DeckFilter = 'all' | 'due' | 'saved';

export function PracticeView({
  enabledDocCount,
  cards,
  customCards,
  studyStreak,
  activityLog,
  todayIso,
  onDeleteCustomCard,
  onRecordActivity,
  onGenerateQuiz,
  onGoToNotes,
  onStorageWarning,
  memoryCardsPanel,
  memoryCardCount = 0,
}: PracticeViewProps) {
  const [section, setSection] = useState<'quiz' | 'cards'>('quiz');
  const [mode, setMode] = useState<QuizMode>('multiple-choice');
  const [deckFilter, setDeckFilter] = useState<DeckFilter>('all');
  const [activeDeck, setActiveDeck] = useState<QuizCard[] | null>(null);
  const [index, setIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [typedGuess, setTypedGuess] = useState('');
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [reviewCards, setReviewCards] = useState<QuizCard[]>([]);
  const [finished, setFinished] = useState(false);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [srsMap, setSrsMap] = useState<Record<string, SrsCardState>>(() => {
    try {
      const raw = window.localStorage.getItem('studysage.srs.v1');
      if (raw) return JSON.parse(raw) as Record<string, SrsCardState>;
    } catch {
      // ignore
    }
    return {};
  });
  const [practiceStats, setPracticeStats] = useState<{ bestAccuracy: number; decksCompleted: number }>(() => {
    try {
      const raw = window.localStorage.getItem('studysage.practiceStats.v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { bestAccuracy?: number; decksCompleted?: number };
        return {
          bestAccuracy: typeof parsed.bestAccuracy === 'number' ? parsed.bestAccuracy : 0,
          decksCompleted: typeof parsed.decksCompleted === 'number' ? parsed.decksCompleted : 0,
        };
      }
    } catch {
      // ignore storage errors
    }
    return { bestAccuracy: 0, decksCompleted: 0 };
  });

  const baseDeck = useMemo(() => {
    if (activeDeck) return activeDeck;
    if (mode === 'flashcards') {
      const merged = [...customCards, ...cards];
      if (deckFilter === 'saved') return customCards;
      if (deckFilter === 'due') return merged.filter((c) => isCardDue(srsMap[c.id]));
      return merged;
    }
    return cards;
  }, [activeDeck, cards, customCards, deckFilter, mode, srsMap]);

  const deck = baseDeck;
  const allFlashcardsCount = customCards.length + cards.length;
  const dueCount = (mode === 'flashcards' ? [...customCards, ...cards] : deck).filter((c) =>
    isCardDue(srsMap[c.id]),
  ).length;
  const card = deck.length > 0 ? deck[Math.min(index, deck.length - 1)] : null;
  const isAnswered = selectedOption !== null;
  const isCorrect =
    card !== null &&
    selectedOption !== null &&
    selectedOption.trim().toLowerCase() === card.answer.trim().toLowerCase();

  const resetProgress = (customDeck: QuizCard[] | null = null) => {
    setActiveDeck(customDeck);
    setIndex(0);
    setSelectedOption(null);
    setTypedGuess('');
    setCorrectCount(0);
    setAnsweredCount(0);
    setReviewCards([]);
    setFinished(false);
    setCardFlipped(false);
  };

  const handleRestart = () => {
    resetProgress(null);
    setDeckFilter('all');
    onGenerateQuiz();
  };

  const handleRetryMissed = () => {
    if (reviewCards.length === 0) return;
    resetProgress(reviewCards);
  };

  const handleShuffleDeck = () => {
    const shuffled = [...deck];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    resetProgress(shuffled);
  };

  const recordAnswer = (answerValue: string) => {
    if (!card || isAnswered) return;
    setSelectedOption(answerValue);
    setAnsweredCount((c) => c + 1);
    onRecordActivity();
    const matches = answerValue.trim().toLowerCase() === card.answer.trim().toLowerCase();
    if (matches) {
      setCorrectCount((c) => c + 1);
    } else {
      setReviewCards((prev) => (prev.some((c) => c.id === card.id) ? prev : [...prev, card]));
    }
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    recordAnswer(typedGuess.trim() || '(blank)');
  };

  const handleMarkConfidence = (needsReview: boolean) => {
    if (!card) return;
    if (needsReview) {
      setReviewCards((prev) => (prev.some((c) => c.id === card.id) ? prev : [...prev, card]));
    }
    if (index + 1 >= deck.length) {
      const accuracy = Math.round((correctCount / deck.length) * 100);
      setPracticeStats((prev) => {
        const next = {
          bestAccuracy: Math.max(prev.bestAccuracy, accuracy),
          decksCompleted: prev.decksCompleted + 1,
        };
        const res = safeLocalStorageSet('studysage.practiceStats.v1', JSON.stringify(next));
        if (!res.ok) {
          onStorageWarning?.(res.reason);
        }
        return next;
      });
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
      setSelectedOption(null);
      setTypedGuess('');
      setCardFlipped(false);
    }
  };

  const handleRateSrs = (rating: SrsRating) => {
    if (!card) return;
    const nextState = computeNextSrsState(srsMap[card.id], rating);
    const updated = { ...srsMap, [card.id]: nextState };
    setSrsMap(updated);
    const res = safeLocalStorageSet('studysage.srs.v1', JSON.stringify(updated));
    if (!res.ok) {
      onStorageWarning?.(res.reason);
    }
    onRecordActivity();
    setAnsweredCount((c) => c + 1);
    if (rating !== 'again') setCorrectCount((c) => c + 1);
    handleMarkConfidence(rating === 'again');
  };

  const handleExportCsv = () => {
    const csv = formatQuizCardsCsv(deck);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'studysage-flashcards-anki.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (enabledDocCount === 0 || finished || !card) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (mode === 'flashcards' && e.code === 'Space') {
        e.preventDefault();
        setCardFlipped((f) => !f);
      } else if (mode === 'flashcards' && cardFlipped && ['1', '2', '3', '4'].includes(e.key)) {
        const ratings: SrsRating[] = ['again', 'hard', 'good', 'easy'];
        handleRateSrs(ratings[Number(e.key) - 1]);
      } else if (!isAnswered && mode === 'multiple-choice' && ['1', '2', '3', '4'].includes(e.key)) {
        const opt = card.options[Number(e.key) - 1];
        if (opt) recordAnswer(opt);
      } else if (isAnswered && mode !== 'flashcards' && e.key === 'Enter') {
        e.preventDefault();
        handleMarkConfidence(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const sectionSwitcher = memoryCardsPanel ? (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
      <div
        role="tablist"
        aria-label="Practice section"
        className="inline-flex items-center gap-1 rounded-lg bg-surface-subtle p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={section === 'quiz'}
          onClick={() => setSection('quiz')}
          className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            section === 'quiz' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
          }`}
        >
          Quiz &amp; recall
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'cards'}
          onClick={() => setSection('cards')}
          className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
            section === 'cards' ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
          }`}
        >
          Memory cards ({memoryCardCount})
        </button>
      </div>
    </div>
  ) : null;

  if (section === 'cards' && memoryCardsPanel) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        {sectionSwitcher}
        {memoryCardsPanel}
      </div>
    );
  }

  if (enabledDocCount === 0 && customCards.length === 0) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        {sectionSwitcher}
        <div className="mx-auto max-w-2xl py-10 text-center">
          <h1 className="font-display text-3xl font-semibold text-ink">Practice questions</h1>
          <p className="mt-2 text-[15px] text-ink-secondary">
            Upload or select at least one document in Ask to build fill-in-the-blank review cards.
          </p>
          <button
            type="button"
            onClick={onGoToNotes}
            className="mt-6 rounded-lg bg-spruce px-5 py-2.5 text-sm font-medium text-white hover:bg-spruce-hover"
          >
            Upload notes in Ask
          </button>
        </div>
      </div>
    );
  }

  if (!card) {
    const emptyReason =
      mode === 'flashcards' && deckFilter === 'due'
        ? 'You are all caught up — zero flashcards are due for review right now.'
        : mode === 'flashcards' && deckFilter === 'saved'
          ? 'No saved Q&A flashcards yet. Click "+ Card" on any answer in Ask to build your personal deck.'
          : 'Generate fill-in-the-blank cards directly from your active notes. One quiz deck counts as one question toward your daily limit.';
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        {sectionSwitcher}
        <div className="mx-auto max-w-2xl py-10 text-center">
          <h1 className="font-display text-3xl font-semibold text-ink">Practice questions</h1>
          <p className="mt-2 text-[15px] text-ink-secondary">{emptyReason}</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {deckFilter !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setDeckFilter('all');
                  resetProgress(null);
                }}
                className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:border-line-strong"
              >
                Show all cards ({allFlashcardsCount})
              </button>
            )}
            <button
              type="button"
              onClick={handleRestart}
              className="rounded-lg bg-spruce px-5 py-2.5 text-sm font-medium text-white hover:bg-spruce-hover"
            >
              Generate practice deck
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (finished) {
    const accuracy = Math.round((correctCount / Math.max(1, deck.length)) * 100);
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    const strokeOffset = circumference - (accuracy / 100) * circumference;

    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        {sectionSwitcher}
        <div className="mx-auto max-w-xl py-6">
        <div className="animate-fade-up rounded-xl border border-line bg-surface p-8 text-center shadow-card">
          <p className="text-xs font-medium text-ink-muted">Deck complete</p>
          <div className="mx-auto mt-4 flex h-24 w-24 items-center justify-center">
            <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
              <circle
                cx="48"
                cy="48"
                r={radius}
                fill="none"
                stroke="var(--color-surface-subtle)"
                strokeWidth="7"
              />
              <circle
                cx="48"
                cy="48"
                r={radius}
                fill="none"
                stroke="var(--color-spruce)"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeOffset}
                className="transition-all duration-500"
              />
            </svg>
            <span className="absolute font-mono text-lg font-semibold text-ink tabular-nums">
              {accuracy}%
            </span>
          </div>
          <h1 className="mt-3 font-display text-3xl font-semibold text-ink tabular-nums">
            {correctCount} / {deck.length} recalled
          </h1>
          <p className="mt-2 text-sm text-ink-secondary">
            {reviewCards.length === 0
              ? 'Every card answered accurately from your active notes.'
              : `${reviewCards.length} ${reviewCards.length === 1 ? 'card' : 'cards'} marked for review.`}
          </p>
          {studyStreak > 0 && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-spruce-soft px-2.5 py-1 text-xs font-medium text-spruce">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              {studyStreak}-day study streak
            </p>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {reviewCards.length > 0 && (
              <button
                type="button"
                onClick={handleRetryMissed}
                className="inline-flex items-center gap-2 rounded-lg bg-spruce px-5 py-2.5 text-sm font-medium text-white hover:bg-spruce-hover"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Review missed ({reviewCards.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-5 py-2.5 text-sm font-medium text-ink hover:border-line-strong"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>New full deck</span>
            </button>
          </div>
        </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      {sectionSwitcher}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Practice questions
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Switch between multiple-choice (keys 1–4), typed active recall, and SM-2 flashcards
            (Space to flip, 1–4 to rate).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1">
            {(
              [
                { id: 'multiple-choice', label: 'Multiple choice' },
                { id: 'typed', label: 'Typed recall' },
                { id: 'flashcards', label: 'Flashcards' },
              ] as { id: QuizMode; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setCardFlipped(false);
                  setActiveDeck(null);
                  setIndex(0);
                  setSelectedOption(null);
                  setFinished(false);
                }}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                  mode === tab.id
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleShuffleDeck}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
          >
            <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Shuffle</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Anki CSV</span>
          </button>

          <button
            type="button"
            onClick={handleRestart}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rebuild</span>
          </button>
        </div>
      </div>

      {/* Flashcard subset filter */}
      {mode === 'flashcards' && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-ink-muted">Deck:</span>
          {(
            [
              { id: 'all', label: `All (${allFlashcardsCount})` },
              { id: 'due', label: `Due today (${dueCount})` },
              { id: 'saved', label: `From Ask (${customCards.length})` },
            ] as { id: DeckFilter; label: string }[]
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setDeckFilter(f.id);
                resetProgress(null);
              }}
              className={`rounded-md border px-2.5 py-1 font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                deckFilter === f.id
                  ? 'border-spruce bg-spruce-soft text-spruce'
                  : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* Progress strip */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted tabular-nums">
        <span>
          Card <strong className="font-mono text-ink">{index + 1}</strong> of{' '}
          <strong className="font-mono text-ink">{deck.length}</strong>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <span>
            Score <strong className="font-mono text-ink">{correctCount}</strong> / {answeredCount}
            {` · ${dueCount} due`}
            {reviewCards.length > 0 && ` · ${reviewCards.length} queued`}
            {practiceStats.decksCompleted > 0 &&
              ` · Best ${practiceStats.bestAccuracy}% (${practiceStats.decksCompleted} ${practiceStats.decksCompleted === 1 ? 'deck' : 'decks'})`}
          </span>
          {studyStreak > 0 && (
            <span className="inline-flex items-center gap-1 font-medium text-spruce">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              {studyStreak}d
            </span>
          )}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-subtle">
        <div
          className="h-full rounded-full bg-spruce transition-all duration-200"
          style={{ width: `${((index + (isAnswered ? 1 : 0)) / deck.length) * 100}%` }}
        />
      </div>

      {/* Active card */}
      <section
        key={`${card.id}-${index}`}
        className="animate-fade-up mt-6 rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-xs text-ink-muted">
            {card.isCustom && (
              <span className="rounded bg-spruce-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-spruce">
                Saved from Ask
              </span>
            )}
            <span>{card.docTitle}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">page {card.pageNumber}</span>
          </p>
          {card.isCustom && (
            <button
              type="button"
              onClick={() => {
                onDeleteCustomCard(card.id);
                setIndex(0);
                setCardFlipped(false);
              }}
              aria-label={`Delete saved flashcard ${card.prompt}`}
              className="rounded p-1 text-ink-muted transition-colors hover:bg-surface-subtle hover:text-red-700 dark:hover:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <p className="mt-4 font-display text-2xl leading-snug text-ink">{card.prompt}</p>

        {mode === 'flashcards' ? (
          <div className="mt-6 space-y-5">
            <button
              type="button"
              onClick={() => setCardFlipped((f) => !f)}
              className={`flex min-h-[180px] w-full flex-col items-center justify-center rounded-xl border p-6 text-center transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                cardFlipped
                  ? 'border-spruce-border bg-spruce-soft/40'
                  : 'border-dashed border-line-strong bg-surface-subtle/60 hover:border-spruce-border hover:bg-spruce-soft/50'
              }`}
            >
              {cardFlipped ? (
                <span className="animate-fade-up block max-w-xl">
                  <span className="block font-mono text-[10px] font-medium uppercase tracking-widest text-spruce">
                    Back · Answer
                  </span>
                  <span
                    className={`mt-2.5 block text-ink ${
                      card.answer.length > 70
                        ? 'text-left text-[15px] font-medium leading-relaxed sm:text-center'
                        : 'font-display text-2xl font-semibold'
                    }`}
                  >
                    {card.answer}
                  </span>
                  {!card.isCustom && card.sourceSentence && card.sourceSentence !== card.answer && (
                    <span className="mt-3 block text-sm leading-relaxed text-ink-secondary">
                      {card.sourceSentence}
                    </span>
                  )}
                  <span className="mt-3 block font-mono text-xs text-ink-muted">
                    Source: {card.docTitle}, page {card.pageNumber}
                  </span>
                </span>
              ) : (
                <>
                  <span className="font-mono text-[10px] font-medium uppercase tracking-widest text-ink-muted">
                    Front · Prompt
                  </span>
                  <span className="mt-2 text-sm font-medium text-spruce">Show answer</span>
                  <span className="mt-2 text-[11px] text-ink-muted">
                    Click card or press{' '}
                    <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                      Space
                    </kbd>
                  </span>
                </>
              )}
            </button>

            {cardFlipped && (
              <div className="animate-fade-up space-y-2.5">
                <p className="text-center text-xs text-ink-muted">
                  Rate recall to schedule your next spaced review (SM-2)
                </p>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(
                    [
                      { id: 'again', keyHint: '1', label: 'Again', tone: 'hover:border-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-700 dark:text-red-300' },
                      { id: 'hard', keyHint: '2', label: 'Hard', tone: 'hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-800 dark:text-amber-300' },
                      { id: 'good', keyHint: '3', label: 'Good', tone: 'hover:border-spruce hover:bg-spruce-soft text-spruce' },
                      { id: 'easy', keyHint: '4', label: 'Easy', tone: 'hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300' },
                    ] as { id: SrsRating; keyHint: string; label: string; tone: string }[]
                  ).map((btn) => {
                    const preview = computeNextSrsState(srsMap[card.id], btn.id);
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => handleRateSrs(btn.id)}
                        className={`relative flex flex-col items-center rounded-lg border border-line bg-surface px-3 py-2.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${btn.tone}`}
                      >
                        <kbd className="absolute right-2 top-1.5 font-mono text-[9px] text-ink-muted opacity-70">
                          {btn.keyHint}
                        </kbd>
                        <span className="text-sm font-semibold">{btn.label}</span>
                        <span className="mt-0.5 font-mono text-[11px] text-ink-muted tabular-nums">
                          {formatSrsInterval(preview.intervalDays)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : mode === 'multiple-choice' ? (
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {card.options.map((option, optIdx) => {
              const picked = selectedOption === option;
              const correctOption = option === card.answer;
              let styles =
                'border-line bg-surface text-ink hover:border-spruce-border hover:bg-spruce-soft';
              if (isAnswered) {
                if (correctOption) {
                  styles = 'border-emerald-600 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-100';
                } else if (picked && !correctOption) {
                  styles = 'border-red-400 bg-red-50 text-red-950 dark:border-red-500 dark:bg-red-950/50 dark:text-red-100';
                } else {
                  styles = 'border-line bg-surface-subtle text-ink-muted';
                }
              }
              return (
                <button
                  key={option}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => recordAnswer(option)}
                  className={`flex min-h-[48px] items-center justify-between gap-2 rounded-lg border px-4 py-3 text-left text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${styles}`}
                >
                  <span className="flex items-center gap-2.5">
                    <kbd className="rounded border border-line bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                      {optIdx + 1}
                    </kbd>
                    <span>{option}</span>
                  </span>
                  {isAnswered && correctOption && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                  )}
                  {isAnswered && picked && !correctOption && (
                    <XCircle className="h-4 w-4 shrink-0 text-red-700 dark:text-red-300" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <form onSubmit={handleTypedSubmit} className="mt-6 flex flex-col gap-3 sm:flex-row">
            <label htmlFor="typed-answer" className="sr-only">
              Type the missing term
            </label>
            <input
              id="typed-answer"
              type="text"
              disabled={isAnswered}
              value={typedGuess}
              onChange={(e) => setTypedGuess(e.target.value)}
              placeholder="Type the missing term..."
              className="flex-1 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20 disabled:bg-surface-subtle"
            />
            {!isAnswered && (
              <button
                type="submit"
                className="rounded-lg bg-spruce px-5 py-2.5 text-sm font-medium text-white hover:bg-spruce-hover"
              >
                Check answer
              </button>
            )}
          </form>
        )}

        {isAnswered && mode !== 'flashcards' && (
          <div className="animate-fade-up mt-6 rounded-lg border border-line bg-surface-subtle p-4">
            <p
              className={`flex items-center gap-1.5 text-sm font-semibold ${
                isCorrect ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-800 dark:text-red-300'
              }`}
            >
              {isCorrect ? (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Correct — {card.answer}
                </>
              ) : (
                <>
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  Answer: {card.answer}
                </>
              )}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{card.sourceSentence}</p>
            <p className="mt-2 font-mono text-xs text-ink-muted tabular-nums">
              Source: {card.docTitle}, page {card.pageNumber}
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleMarkConfidence(true)}
                className="rounded-lg border border-line-strong bg-surface px-3.5 py-2 text-xs font-medium text-ink-secondary hover:text-ink"
              >
                Review again later
              </button>
              <button
                type="button"
                onClick={() => handleMarkConfidence(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-spruce px-4 py-2 text-sm font-medium text-white hover:bg-spruce-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
              >
                <span>{index + 1 >= deck.length ? 'See results' : 'Got it · Next'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="mt-8">
        <StudyStreakMap activityLog={activityLog} todayIso={todayIso} />
      </div>
    </div>
  );
}
