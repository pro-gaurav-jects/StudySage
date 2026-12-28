import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Download, RotateCcw, XCircle } from 'lucide-react';
import { formatQuizCardsCsv } from '../lib/rag';
import type { QuizCard } from '../types';

interface PracticeViewProps {
  enabledDocCount: number;
  cards: QuizCard[];
  onGenerateQuiz: () => void;
  onGoToNotes: () => void;
}

type QuizMode = 'multiple-choice' | 'typed';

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

  const deck = activeDeck ?? cards;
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
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
      setSelectedOption(null);
      setTypedGuess('');
    }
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
      if (!isAnswered && mode === 'multiple-choice' && ['1', '2', '3', '4'].includes(e.key)) {
        const opt = card.options[Number(e.key) - 1];
        if (opt) recordAnswer(opt);
      } else if (isAnswered && e.key === 'Enter') {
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
              onClick={() => setMode('multiple-choice')}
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
              onClick={() => setMode('typed')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === 'typed'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Typed recall
            </button>
          </div>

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
          {reviewCards.length > 0 && ` · ${reviewCards.length} queued`}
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

        {mode === 'multiple-choice' ? (
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {card.options.map((option) => {
              const picked = selectedOption === option;
              const correctOption = option === card.answer;
              let styles =
                'border-line bg-surface text-ink hover:border-spruce-border hover:bg-spruce-soft';
              if (isAnswered) {
                if (correctOption) {
                  styles = 'border-emerald-600 bg-emerald-50 text-emerald-950';
                } else if (picked && !correctOption) {
                  styles = 'border-red-400 bg-red-50 text-red-950';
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
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  )}
                  {isAnswered && picked && !correctOption && (
                    <XCircle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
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

        {isAnswered && (
          <div className="mt-6 rounded-lg border border-line bg-surface-subtle p-4">
            <p
              className={`flex items-center gap-1.5 text-sm font-semibold ${
                isCorrect ? 'text-emerald-800' : 'text-red-800'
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
