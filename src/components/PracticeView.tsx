import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Download, RotateCcw, Shuffle, XCircle } from 'lucide-react';
import { formatQuizCardsCsv } from '../lib/rag';
import {
  computeNextSrsState,
  formatSrsInterval,
  isCardDue,
  type SrsCardState,
  type SrsRating,
} from '../lib/srs';
import type { QuizCard } from '../types';

interface PracticeViewProps {
  enabledDocCount: number;
  cards: QuizCard[];
  onGenerateQuiz: () => void;
  onGoToNotes: () => void;
}

type QuizMode = 'multiple-choice' | 'typed' | 'flashcards';

export function PracticeView({
  enabledDocCount,
  cards,
  onGenerateQuiz,
  onGoToNotes,
}: PracticeViewProps) {
  const [mode, setMode] = useState<QuizMode>('multiple-choice');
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

  const deck = activeDeck ?? cards;
  const dueCount = deck.filter((c) => isCardDue(srsMap[c.id])).length;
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
  };

  const handleRestart = () => {
    resetProgress(null);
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
        try {
          window.localStorage.setItem('studysage.practiceStats.v1', JSON.stringify(next));
        } catch {
          // ignore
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
    try {
      window.localStorage.setItem('studysage.srs.v1', JSON.stringify(updated));
    } catch {
      // ignore
    }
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

  if (enabledDocCount === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
        <h1 className="font-display text-3xl font-semibold text-ink">Practice questions</h1>
        <p className="mt-2 text-[15px] text-ink-secondary">
          Select at least one document in Notes or Ask to build fill-in-the-blank review cards.
        </p>
        <button
          type="button"
          onClick={onGoToNotes}
          className="mt-6 rounded-lg bg-spruce px-5 py-2.5 text-sm font-medium text-white hover:bg-spruce-hover"
        >
          Manage notes
        </button>
      </div>
    );
  }

  if (!card) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
        <h1 className="font-display text-3xl font-semibold text-ink">Practice questions</h1>
        <p className="mt-2 text-[15px] text-ink-secondary">
          Generate fill-in-the-blank cards directly from your active notes. One quiz deck counts as
          one question toward your daily limit.
        </p>
        <button
          type="button"
          onClick={handleRestart}
          className="mt-6 rounded-lg bg-spruce px-5 py-2.5 text-sm font-medium text-white hover:bg-spruce-hover"
        >
          Generate practice deck
        </button>
      </div>
    );
  }

  if (finished) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14 sm:px-6">
        <div className="rounded-xl border border-line bg-surface p-8 text-center">
          <p className="text-xs font-medium text-ink-muted">Deck complete</p>
          <h1 className="mt-2 font-display text-4xl font-semibold text-ink tabular-nums">
            {correctCount} / {deck.length}
          </h1>
          <p className="mt-1 font-mono text-sm font-medium text-spruce tabular-nums">
            {Math.round((correctCount / deck.length) * 100)}% accuracy
          </p>
          <p className="mt-2 text-sm text-ink-secondary">
            {reviewCards.length === 0
              ? 'Every card answered accurately from your active notes.'
              : `${reviewCards.length} ${reviewCards.length === 1 ? 'card' : 'cards'} marked for review.`}
          </p>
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
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Practice questions
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Switch between multiple-choice (keys 1–4) and typed active recall. Export any deck as
            an Anki-compatible CSV.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => {
                setMode('multiple-choice');
                setCardFlipped(false);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === 'multiple-choice'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Multiple choice
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('typed');
                setCardFlipped(false);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === 'typed'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Typed recall
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('flashcards');
                setCardFlipped(false);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === 'flashcards'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Flashcards
            </button>
          </div>

          <button
            type="button"
            onClick={handleShuffleDeck}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Shuffle</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Anki CSV</span>
          </button>

          <button
            type="button"
            onClick={handleRestart}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rebuild</span>
          </button>
        </div>
      </div>

      {/* Progress strip */}
      <div className="mt-6 flex items-center justify-between text-xs text-ink-muted tabular-nums">
        <span>
          Card <strong className="font-mono text-ink">{index + 1}</strong> of{' '}
          <strong className="font-mono text-ink">{deck.length}</strong>
        </span>
        <span>
          Score <strong className="font-mono text-ink">{correctCount}</strong> / {answeredCount}
          {` · ${dueCount} due`}
          {reviewCards.length > 0 && ` · ${reviewCards.length} queued`}
          {practiceStats.decksCompleted > 0 &&
            ` · Best ${practiceStats.bestAccuracy}% (${practiceStats.decksCompleted} ${practiceStats.decksCompleted === 1 ? 'deck' : 'decks'})`}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-subtle">
        <div
          className="h-full rounded-full bg-spruce transition-all duration-200"
          style={{ width: `${((index + (isAnswered ? 1 : 0)) / deck.length) * 100}%` }}
        />
      </div>

      {/* Active card */}
      <section className="mt-6 rounded-xl border border-line bg-surface p-6 sm:p-8">
        <p className="flex items-center gap-2 text-xs text-ink-muted">
          <span>{card.docTitle}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">page {card.pageNumber}</span>
        </p>

        <p className="mt-4 font-display text-2xl leading-snug text-ink">{card.prompt}</p>

        {mode === 'flashcards' ? (
          <div className="mt-6 space-y-5">
            <button
              type="button"
              onClick={() => setCardFlipped((f) => !f)}
              className="flex min-h-[168px] w-full flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-surface-subtle/60 p-6 text-center transition-colors hover:border-spruce-border hover:bg-spruce-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
            >
              {cardFlipped ? (
                <>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-spruce">
                    Answer
                  </span>
                  <p className="mt-2 font-display text-2xl font-semibold text-ink">{card.answer}</p>
                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-secondary">
                    {card.sourceSentence}
                  </p>
                  <span className="mt-3 font-mono text-xs text-ink-muted">
                    Source: {card.docTitle}, page {card.pageNumber}
                  </span>
                </>
              ) : (
                <>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                    Click card or press Space to reveal answer
                  </span>
                  <span className="mt-2 text-sm font-medium text-spruce">Show answer</span>
                </>
              )}
            </button>

            {cardFlipped && (
              <div className="space-y-2">
                <p className="text-center text-xs text-ink-muted">
                  Rate recall to schedule your next spaced review (SM-2)
                </p>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(
                    [
                      { id: 'again', label: 'Again', tone: 'hover:border-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-700 dark:text-red-300' },
                      { id: 'hard', label: 'Hard', tone: 'hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-800 dark:text-amber-300' },
                      { id: 'good', label: 'Good', tone: 'hover:border-spruce hover:bg-spruce-soft text-spruce' },
                      { id: 'easy', label: 'Easy', tone: 'hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300' },
                    ] as { id: SrsRating; label: string; tone: string }[]
                  ).map((btn) => {
                    const preview = computeNextSrsState(srsMap[card.id], btn.id);
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => handleRateSrs(btn.id)}
                        className={`flex flex-col items-center rounded-lg border border-line bg-surface px-3 py-2.5 transition-colors ${btn.tone}`}
                      >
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
            {card.options.map((option) => {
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
                  className={`flex min-h-[48px] items-center justify-between gap-2 rounded-lg border px-4 py-3 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${styles}`}
                >
                  <span>{option}</span>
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
          <div className="mt-6 rounded-lg border border-line bg-surface-subtle p-4">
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
    </div>
  );
}
