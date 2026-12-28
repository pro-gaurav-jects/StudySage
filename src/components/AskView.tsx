import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Quote,
  Search,
  ShieldAlert,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  XCircle,
} from 'lucide-react';
import { SUGGESTED_QUESTIONS } from '../data/sampleNotes';
import {
  DAILY_QUESTION_LIMIT,
  DAILY_UPLOAD_LIMIT,
  formatAnswerMarkdown,
  formatRelativeDate,
  isUnlimitedForProvider,
  tokenize,
} from '../lib/rag';
import type {
  AnswerRecord,
  DailyUsage,
  ProviderId,
  ProviderInfo,
  StudyDocument,
} from '../types';

type HistoryFilter = 'all' | 'cited' | 'refused' | 'helpful';

interface AskViewProps {
  documents: StudyDocument[];
  providers: ProviderInfo[];
  selectedProvider: ProviderId;
  onSelectProvider: (id: ProviderId) => void;
  onToggleDocument: (docId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onOpenUpload: () => void;
  history: AnswerRecord[];
  onAsk: (question: string, overrideProvider?: ProviderId) => Promise<void>;
  onRateAnswer: (answerId: string, rating: 'up' | 'down') => void;
  onClearHistory: () => void;
  isAsking: boolean;
  streamingState: { question: string; text: string; provider: ProviderId } | null;
  onStopStreaming: () => void;
  askError: { message: string; question: string } | null;
  onDismissError: () => void;
  usage: DailyUsage;
  minRelevance: number;
}

function highlightQueryTerms(text: string, question: string) {
  const terms = Array.from(new Set(tokenize(question))).filter((t) => t.length >= 3);
  if (terms.length === 0) return text;
  const escaped = terms
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`\\b(${escaped.join('|')})\\b`, 'gi');
  const parts = text.split(regex);
  const termSet = new Set(terms.map((t) => t.toLowerCase()));
  return parts.map((part, i) =>
    termSet.has(part.toLowerCase()) ? (
      <mark key={i} className="rounded-sm bg-spruce-soft px-0.5 text-ink">
        {part}
      </mark>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    ),
  );
}

function renderAnswerWithCitations(
  text: string,
  maxCitation: number,
  onClickCitation: (citationIndex: number) => void,
) {
  const parts = text.split(/(\[\d+\])/g);
  return parts.map((part, idx) => {
    const match = part.match(/^\[(\d+)\]$/);
    if (match) {
      const num = Number(match[1]);
      if (num >= 1 && num <= maxCitation) {
        return (
          <button
            key={`${num}-${idx}`}
            type="button"
            onClick={() => onClickCitation(num)}
            aria-label={`Inspect citation ${num}`}
            className="mx-0.5 inline-flex h-5 min-w-[22px] items-center justify-center rounded border border-spruce-border bg-spruce-soft px-1.5 font-mono text-[11px] font-medium text-spruce transition-colors hover:bg-spruce hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce tabular-nums"
          >
            {num}
          </button>
        );
      }
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function StatusLabel({ status }: { status: AnswerRecord['status'] }) {
  if (status === 'grounded') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        Grounded with citations
      </span>
    );
  }
  if (status === 'extractive') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-spruce">
        <Quote className="h-3.5 w-3.5" aria-hidden="true" />
        Quoted directly from notes
      </span>
    );
  }
  if (status === 'ungrounded') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Ungrounded — verify sources below
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-800">
      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
      Refused — insufficient match
    </span>
  );
}

export function AskView({
  documents,
  providers,
  selectedProvider,
  onSelectProvider,
  onToggleDocument,
  onDeleteDocument,
  onOpenUpload,
  history,
  onAsk,
  onRateAnswer,
  onClearHistory,
  isAsking,
  streamingState,
  onStopStreaming,
  askError,
  onDismissError,
  usage,
  minRelevance,
}: AskViewProps) {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [question, setQuestion] = useState('');
  const [inputError, setInputError] = useState('');
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const [highlightedCitation, setHighlightedCitation] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const enabledDocs = documents.filter((d) => d.enabled);
  const activeProviderInfo =
    providers.find((p) => p.id === selectedProvider) ?? providers[0];

  const filteredHistory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return history.filter((record) => {
      if (filter === 'cited' && record.status === 'refused') return false;
      if (filter === 'refused' && record.status !== 'refused') return false;
      if (filter === 'helpful' && record.rating !== 'up') return false;
      if (!q) return true;
      return (
        record.question.toLowerCase().includes(q) ||
        record.answer.toLowerCase().includes(q)
      );
    });
  }, [history, filter, searchTerm]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed) {
      setInputError('Enter a question about your notes first.');
      return;
    }
    if (trimmed.length > 600) {
      setInputError('Keep questions to 600 characters or fewer.');
      return;
    }
    if (enabledDocs.length === 0) {
      setInputError('Select at least one document in the rail before asking.');
      return;
    }
    setInputError('');
    setQuestion('');
    setFilter('all');
    setSearchTerm('');
    await onAsk(trimmed);
  };

  const handleCitationClick = (answerId: string, citationIndex: number) => {
    const key = `${answerId}-c${citationIndex}`;
    setExpandedCitations((prev) => ({ ...prev, [answerId]: true, [key]: true }));
    setHighlightedCitation(key);
    const el = document.getElementById(key);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const toggleCitationList = (answerId: string) => {
    setExpandedCitations((prev) => ({ ...prev, [answerId]: !(prev[answerId] ?? true) }));
  };

  const togglePassageDetail = (key: string) => {
    setExpandedCitations((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopyMarkdown = async (record: AnswerRecord) => {
    try {
      await navigator.clipboard.writeText(formatAnswerMarkdown(record));
      setCopiedId(record.id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === record.id ? null : cur));
      }, 1800);
    } catch {
      // Clipboard API may be blocked in restricted frames
    }
  };

  return (
    <div className="mx-auto grid max-w-[1360px] grid-cols-1 gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[312px_minmax(0,1fr)] lg:px-8">
      {/* Left rail: documents, model selector, usage */}
      <aside className="flex flex-col gap-6 lg:border-r lg:border-line lg:pr-8">
        <section aria-labelledby="rail-docs-heading">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="rail-docs-heading" className="text-sm font-semibold text-ink">
              Your notes
            </h2>
            <span className="font-mono text-xs text-ink-muted tabular-nums">
              {enabledDocs.length}/{documents.length} active
            </span>
          </div>

          {documents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line-strong bg-surface p-4 text-sm text-ink-secondary">
              <p>No notes indexed yet.</p>
              <button
                type="button"
                onClick={onOpenUpload}
                className="mt-3 text-sm font-medium text-spruce underline underline-offset-4 hover:text-spruce-hover"
              >
                Upload or paste notes
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {documents.map((doc) => (
                <li key={doc.id} className="group flex items-start gap-3 py-3">
                  <input
                    id={`doc-toggle-${doc.id}`}
                    type="checkbox"
                    checked={doc.enabled}
                    onChange={() => onToggleDocument(doc.id)}
                    className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-line-strong accent-spruce focus-visible:ring-2 focus-visible:ring-spruce"
                  />
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={`doc-toggle-${doc.id}`}
                      className="block cursor-pointer truncate text-sm font-medium text-ink"
                    >
                      {doc.title}
                    </label>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted tabular-nums">
                      <span className="truncate">{doc.filename}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {doc.pages.length} {doc.pages.length === 1 ? 'page' : 'pages'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{doc.chunkCount} chunks</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteDocument(doc.id)}
                    aria-label={`Delete ${doc.title}`}
                    className="mt-0.5 shrink-0 rounded p-1 text-ink-muted transition-colors hover:bg-surface-subtle hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Model selector */}
        <section aria-labelledby="rail-model-heading">
          <h2 id="rail-model-heading" className="mb-3 text-sm font-semibold text-ink">
            Answer provider
          </h2>
          <div className="space-y-2">
            {providers.map((provider) => {
              const isSelected = selectedProvider === provider.id;
              return (
                <button
                  key={provider.id}
                  type="button"
                  disabled={!provider.available}
                  onClick={() => onSelectProvider(provider.id)}
                  aria-pressed={isSelected}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                    isSelected
                      ? 'border-spruce bg-spruce-soft text-ink'
                      : provider.available
                        ? 'border-line bg-surface text-ink hover:border-line-strong'
                        : 'cursor-not-allowed border-line bg-surface-subtle text-ink-muted'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium">{provider.label}</span>
                    <span
                      className={`shrink-0 text-[11px] font-medium ${
                        provider.available ? 'text-emerald-800' : 'text-ink-muted'
                      }`}
                    >
                      {provider.available ? 'Ready' : 'Unavailable'}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-ink-muted">
                    {provider.available ? provider.model : provider.reason ?? 'Unavailable'}
                  </p>
                </button>
              );
            })}
          </div>
          {activeProviderInfo && (
            <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-secondary">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
              <span>
                <strong className="font-medium text-ink">{activeProviderInfo.dataDestination}:</strong>{' '}
                {activeProviderInfo.privacyNote}
              </span>
            </p>
          )}
        </section>

        {/* Daily limits */}
        <section aria-labelledby="rail-usage-heading" className="border-t border-line pt-5">
          <h2 id="rail-usage-heading" className="mb-3 text-sm font-semibold text-ink">
            Daily quota
          </h2>
          {isUnlimitedForProvider(selectedProvider) ? (
            <div className="space-y-2 text-xs text-ink-secondary">
              <div className="flex items-center justify-between tabular-nums">
                <span>Questions asked</span>
                <span className="font-mono text-emerald-800">{usage.questions} · Unlimited</span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span>Documents uploaded</span>
                <span className="font-mono text-emerald-800">{usage.uploads} · Unlimited</span>
              </div>
              <p className="pt-1 text-ink-muted">
                No question, upload, or per-minute limits while running local Ollama.
              </p>
              <p className="text-ink-muted tabular-nums">
                Relevance cutoff: <span className="font-mono text-ink">{minRelevance.toFixed(2)}</span>
              </p>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <div className="mb-1 flex items-center justify-between text-ink-secondary tabular-nums">
                  <span>Questions asked</span>
                  <span className="font-mono text-ink">
                    {usage.questions} / {DAILY_QUESTION_LIMIT}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full rounded-full bg-spruce transition-transform duration-200"
                    style={{
                      width: `${Math.min(100, (usage.questions / DAILY_QUESTION_LIMIT) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-ink-secondary tabular-nums">
                  <span>Documents uploaded</span>
                  <span className="font-mono text-ink">
                    {usage.uploads} / {DAILY_UPLOAD_LIMIT}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full rounded-full bg-spruce transition-transform duration-200"
                    style={{
                      width: `${Math.min(100, (usage.uploads / DAILY_UPLOAD_LIMIT) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              <p className="pt-1 text-ink-muted tabular-nums">
                Relevance cutoff: <span className="font-mono text-ink">{minRelevance.toFixed(2)}</span>
              </p>
            </div>
          )}
        </section>
      </aside>

      {/* Main Q&A column */}
      <div className="min-w-0 space-y-6">
        <div className="space-y-2">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">
            Ask your notes, cite every answer
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-ink-secondary">
            Every answer is grounded in passages retrieved from your checked documents using hybrid
            cosine and BM25 scoring. When nothing clears the threshold, StudySage refuses instead of
            guessing.
          </p>
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(17,24,39,0.03)]"
        >
          <label htmlFor="ask-input" className="sr-only">
            Ask a question about your uploaded notes
          </label>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <textarea
              ref={inputRef}
              id="ask-input"
              rows={2}
              maxLength={600}
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (inputError) setInputError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              placeholder="Ask a question about your active notes..."
              className="min-h-[56px] w-full resize-none bg-transparent text-[15px] leading-relaxed text-ink placeholder:text-ink-muted focus:outline-none"
            />
            <button
              type="submit"
              disabled={isAsking}
              aria-label="Ask question"
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-spruce px-5 text-sm font-medium text-white transition-colors hover:bg-spruce-hover disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2"
            >
              <span>{isAsking ? 'Searching...' : 'Ask'}</span>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {inputError && (
            <p role="alert" className="mt-2 text-xs font-medium text-red-700">
              {inputError}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-muted">Try asking:</span>
              {SUGGESTED_QUESTIONS.map((item) => (
                <button
                  key={item.question}
                  type="button"
                  disabled={isAsking}
                  onClick={() => void onAsk(item.question)}
                  className="rounded-md border border-line bg-surface-subtle px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-spruce-border hover:bg-spruce-soft hover:text-spruce focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
                >
                  {item.label}
                </button>
              ))}
            </div>
            {question.length > 400 && (
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {question.length}/600
              </span>
            )}
          </div>
        </form>

        {/* Honest upstream error notice */}
        {askError && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <p className="leading-relaxed">{askError.message}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void onAsk(askError.question, 'extractive')}
                className="whitespace-nowrap rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
              >
                Answer with extractive quotes
              </button>
              <button
                type="button"
                onClick={onDismissError}
                className="whitespace-nowrap rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Search & filter bar */}
        {history.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'cited', label: 'Cited' },
                  { id: 'refused', label: 'Refused' },
                  { id: 'helpful', label: 'Helpful' },
                ] as { id: HistoryFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    filter === tab.id
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search past answers..."
                  aria-label="Search past answers"
                  className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                />
              </div>
              {history.length > 1 && (
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:border-line-strong hover:text-ink"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {/* Live streaming answer card */}
        {streamingState && (
          <article className="rounded-xl border border-spruce-border bg-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="font-medium text-spruce">
                Streaming from{' '}
                {streamingState.provider === 'gemini'
                  ? 'Google Gemini'
                  : streamingState.provider === 'groq'
                    ? 'Groq'
                    : 'Local Ollama'}
              </span>
              <button
                type="button"
                onClick={onStopStreaming}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
              >
                <Square className="h-3 w-3" aria-hidden="true" />
                <span>Stop</span>
              </button>
            </div>
            <h2 className="mt-3 font-display text-xl font-medium text-ink">
              {streamingState.question}
            </h2>
            <p className="mt-3 max-w-[72ch] text-[15px] leading-relaxed text-ink-secondary">
              {streamingState.text || 'Generating cited answer from retrieved passages...'}
            </p>
          </article>
        )}

        {/* Answer feed */}
        {history.length === 0 && !streamingState ? (
          <div className="rounded-xl border border-line bg-surface p-8 text-center">
            <BookOpen className="mx-auto h-7 w-7 text-ink-muted" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-ink">No questions yet</h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-secondary">
              Pick one of the suggested prompts above or write your own question to inspect cited
              passages and page numbers.
            </p>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-ink-secondary">
            No answers match your current search or filter.
          </div>
        ) : (
          <div className="space-y-6">
            {filteredHistory.map((record, recordIdx) => {
              const showCitations = expandedCitations[record.id] ?? recordIdx === 0;
              return (
                <article
                  key={record.id}
                  className="rounded-xl border border-line bg-surface p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <StatusLabel status={record.status} />
                    <div className="flex items-center gap-2 tabular-nums">
                      <span>
                        {record.providerUsed === 'gemini'
                          ? 'Google Gemini'
                          : record.providerUsed === 'groq'
                            ? 'Groq'
                            : record.providerUsed === 'ollama'
                              ? 'Local Ollama'
                              : 'Extractive quotes'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>cutoff {record.thresholdUsed.toFixed(2)}</span>
                      {typeof record.latencyMs === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{record.latencyMs} ms</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeDate(record.createdAt)}</span>
                    </div>
                  </div>

                  <h2 className="mt-3 font-display text-xl font-medium text-ink">
                    {record.question}
                  </h2>

                  <p className="mt-3 max-w-[72ch] text-[15px] leading-relaxed text-ink-secondary">
                    {renderAnswerWithCitations(
                      record.answer,
                      record.citations.length,
                      (num) => handleCitationClick(record.id, num),
                    )}
                  </p>

                  {record.fallbackNotice && (
                    <p className="mt-3 text-xs text-amber-800">{record.fallbackNotice}</p>
                  )}

                  {/* Footer bar: citations disclosure + copy + feedback */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                    {record.citations.length > 0 ? (
                      <button
                        type="button"
                        aria-expanded={showCitations}
                        onClick={() => toggleCitationList(record.id)}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-spruce transition-colors hover:text-spruce-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
                      >
                        <FileText className="h-4 w-4" aria-hidden="true" />
                        <span className="tabular-nums">
                          {record.citations.length}{' '}
                          {record.citations.length === 1 ? 'source passage' : 'source passages'}
                        </span>
                        {showCitations ? (
                          <ChevronUp className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span className="text-xs text-ink-muted">
                        Zero citations returned (no passage met {record.thresholdUsed.toFixed(2)} relevance)
                      </span>
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setQuestion(`Follow up on "${record.question}": `);
                          inputRef.current?.focus();
                        }}
                        className="inline-flex h-8 items-center rounded-md border border-line px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
                      >
                        Follow up
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyMarkdown(record)}
                        aria-label={`Copy answer to "${record.question}" as Markdown`}
                        className="mr-2 inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
                      >
                        {copiedId === record.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy Markdown</span>
                          </>
                        )}
                      </button>
                      <span className="mr-1 text-xs text-ink-muted">Helpful?</span>
                      <button
                        type="button"
                        aria-label={`Rate answer to "${record.question}" helpful`}
                        aria-pressed={record.rating === 'up'}
                        onClick={() => onRateAnswer(record.id, 'up')}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                          record.rating === 'up'
                            ? 'border-spruce bg-spruce-soft text-spruce'
                            : 'border-line text-ink-muted hover:text-ink'
                        }`}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Rate answer to "${record.question}" not helpful`}
                        aria-pressed={record.rating === 'down'}
                        onClick={() => onRateAnswer(record.id, 'down')}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                          record.rating === 'down'
                            ? 'border-red-300 bg-red-50 text-red-700'
                            : 'border-line text-ink-muted hover:text-ink'
                        }`}
                      >
                        <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded source passages with highlighted query matches */}
                  {record.citations.length > 0 && showCitations && (
                    <div className="mt-4 space-y-2.5">
                      {record.citations.map((passage, cIdx) => {
                        const num = passage.citationIndex ?? cIdx + 1;
                        const passageKey = `${record.id}-c${num}`;
                        const isHighlighted = highlightedCitation === passageKey;
                        const isOpen = expandedCitations[passageKey] ?? cIdx === 0;
                        return (
                          <div
                            key={passageKey}
                            id={passageKey}
                            className={`rounded-lg border transition-colors ${
                              isHighlighted
                                ? 'border-spruce bg-spruce-soft/50'
                                : 'border-line bg-surface-subtle/60'
                            }`}
                          >
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() => togglePassageDetail(passageKey)}
                              className="flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="inline-flex h-5 min-w-[22px] shrink-0 items-center justify-center rounded bg-surface font-mono font-medium text-spruce ring-1 ring-spruce-border tabular-nums">
                                  {num}
                                </span>
                                <span className="truncate font-medium text-ink">
                                  {passage.docTitle}
                                </span>
                                <span aria-hidden="true" className="text-ink-muted">·</span>
                                <span className="shrink-0 font-mono text-ink-secondary tabular-nums">
                                  page {passage.pageNumber}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-2.5 font-mono text-[11px] text-ink-muted tabular-nums">
                                <span>cos {passage.cosine.toFixed(2)}</span>
                                <span>bm25 {passage.bm25.toFixed(2)}</span>
                                <span className="font-medium text-ink">
                                  score {passage.score.toFixed(2)}
                                </span>
                              </div>
                            </button>
                            {isOpen && (
                              <p className="border-t border-line/80 px-3.5 py-3 text-sm leading-relaxed text-ink-secondary">
                                {highlightQueryTerms(passage.text, record.question)}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
