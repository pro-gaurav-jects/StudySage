import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Flame,
  Layers,
  Pause,
  Pencil,
  Play,
  Quote,
  RotateCcw,
  Search,
  ShieldAlert,
  Square,
  ThumbsDown,
  ThumbsUp,
  Timer,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Mic,
} from 'lucide-react';
import { SUGGESTED_QUESTIONS } from '../data/sampleNotes';
import { downloadQaHistoryPdf } from '../lib/pdfExport';
import { VoiceChatModal } from './VoiceChatModal';
import {
  DAILY_QUESTION_LIMIT,
  DAILY_UPLOAD_LIMIT,
  formatAnswerMarkdown,
  formatHistoryMarkdown,
  formatRelativeDate,
  isUnlimitedForProvider,
  tokenize,
} from '../lib/rag';
import { MiniStreakDots } from './StudyStreakMap';
import type {
  AnswerRecord,
  DailyUsage,
  ProviderId,
  ProviderInfo,
  StudyDocument,
} from '../types';

type HistoryFilter = 'all' | 'cited' | 'saved' | 'refused' | 'helpful';

interface AskViewProps {
  documents: StudyDocument[];
  providers: ProviderInfo[];
  selectedProvider: ProviderId;
  onSelectProvider: (id: ProviderId) => void;
  onToggleDocument: (docId: string) => void;
  onToggleAllDocuments: (enable: boolean) => void;
  onDeleteDocument: (docId: string) => void;
  onOpenUpload: () => void;
  history: AnswerRecord[];
  onAsk: (question: string, overrideProvider?: ProviderId) => Promise<void>;
  onRateAnswer: (answerId: string, rating: 'up' | 'down') => void;
  onTogglePinAnswer: (answerId: string) => void;
  customCardAnswerIds: Set<string>;
  onToggleCustomCard: (record: AnswerRecord) => void;
  studyStreak: number;
  activityLog: Record<string, number>;
  todayIso: string;
  onOpenStreakMap: () => void;
  onDeleteAnswer: (answerId: string) => void;
  onClearHistory: () => void;
  isAsking: boolean;
  streamingState: { question: string; text: string; provider: ProviderId } | null;
  onStopStreaming: () => void;
  askError: { message: string; question: string } | null;
  onDismissError: () => void;
  usage: DailyUsage;
  minRelevance: number;
  uploadPanel?: React.ReactNode;
  isUploadPanelOpen?: boolean;
  onToggleUploadPanel?: () => void;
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
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">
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
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Ungrounded — verify sources below
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-800 dark:text-red-300">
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
  onToggleAllDocuments,
  onDeleteDocument,
  onOpenUpload,
  history,
  onAsk,
  onRateAnswer,
  onTogglePinAnswer,
  customCardAnswerIds,
  onToggleCustomCard,
  studyStreak,
  activityLog,
  todayIso,
  onOpenStreakMap,
  onDeleteAnswer,
  onClearHistory,
  isAsking,
  streamingState,
  onStopStreaming,
  askError,
  onDismissError,
  usage,
  minRelevance,
  uploadPanel,
  isUploadPanelOpen = false,
  onToggleUploadPanel,
}: AskViewProps) {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [question, setQuestion] = useState('');
  const [inputError, setInputError] = useState('');
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const [highlightedCitation, setHighlightedCitation] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null);
  const [copiedQuoteKey, setCopiedQuoteKey] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfSaved, setPdfSaved] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isVoiceChatOpen, setIsVoiceChatOpen] = useState(false);
  const [timerMode, setTimerMode] = useState<'focus' | 'break' | 'custom'>('focus');
  const [customSeconds, setCustomSeconds] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('studysage.customTimerSeconds.v1'));
      return Number.isFinite(saved) && saved > 0 ? Math.floor(saved) : 45 * 60;
    } catch {
      return 45 * 60;
    }
  });
  const [timerRunning, setTimerRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [isEditingTimer, setIsEditingTimer] = useState(false);
  const [editMinutesInput, setEditMinutesInput] = useState('45');
  const [editSecondsInput, setEditSecondsInput] = useState('00');
  const [timerEditError, setTimerEditError] = useState('');

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const enabledDocs = documents.filter((d) => d.enabled);
  const activeProviderInfo =
    providers.find((p) => p.id === selectedProvider) ?? providers[0];

  const filterCounts = useMemo(() => {
    let cited = 0;
    let saved = 0;
    let refused = 0;
    let helpful = 0;
    for (const r of history) {
      if (r.status === 'refused') refused++;
      else cited++;
      if (r.pinned) saved++;
      if (r.rating === 'up') helpful++;
    }
    return { all: history.length, cited, saved, refused, helpful };
  }, [history]);

  const filteredHistory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return history.filter((record) => {
      if (filter === 'cited' && record.status === 'refused') return false;
      if (filter === 'saved' && !record.pinned) return false;
      if (filter === 'refused' && record.status !== 'refused') return false;
      if (filter === 'helpful' && record.rating !== 'up') return false;
      if (!q) return true;
      return (
        record.question.toLowerCase().includes(q) ||
        record.answer.toLowerCase().includes(q)
      );
    });
  }, [history, filter, searchTerm]);

  const handleToggleSpeak = (record: AnswerRecord) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === record.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const cleanText = `${record.question}. ${record.answer.replace(/\[\d+\]/g, '')}`;
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.0;
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(record.id);
    window.speechSynthesis.speak(utterance);
  };

  const getModeDuration = (mode: 'focus' | 'break' | 'custom', customSecs = customSeconds) => {
    if (mode === 'focus') return 25 * 60;
    if (mode === 'break') return 5 * 60;
    return Math.max(1, customSecs);
  };

  const switchTimerMode = (mode: 'focus' | 'break' | 'custom') => {
    setTimerRunning(false);
    setIsEditingTimer(false);
    setTimerEditError('');
    setTimerMode(mode);
    setSecondsLeft(getModeDuration(mode));
  };

  const openTimerEditor = () => {
    setTimerRunning(false);
    const baseSeconds = secondsLeft > 0 ? secondsLeft : getModeDuration(timerMode);
    setEditMinutesInput(String(Math.floor(baseSeconds / 60)));
    setEditSecondsInput(String(baseSeconds % 60).padStart(2, '0'));
    setTimerEditError('');
    setIsEditingTimer(true);
  };

  const applyCustomTimer = (e?: React.FormEvent) => {
    e?.preventDefault();
    const rawMins = editMinutesInput.trim() === '' ? 0 : Number(editMinutesInput);
    const rawSecs = editSecondsInput.trim() === '' ? 0 : Number(editSecondsInput);
    if (
      !Number.isFinite(rawMins) ||
      !Number.isFinite(rawSecs) ||
      rawMins < 0 ||
      rawSecs < 0
    ) {
      setTimerEditError('Enter valid non-negative numbers.');
      return;
    }
    const totalSeconds = Math.floor(rawMins) * 60 + Math.floor(rawSecs);
    if (totalSeconds <= 0) {
      setTimerEditError('Set at least 1 second.');
      return;
    }
    setCustomSeconds(totalSeconds);
    try {
      window.localStorage.setItem('studysage.customTimerSeconds.v1', String(totalSeconds));
    } catch {
      // Ignore storage access errors
    }
    setTimerMode('custom');
    setSecondsLeft(totalSeconds);
    setTimerRunning(false);
    setTimerEditError('');
    setIsEditingTimer(false);
  };

  const adjustEditMinutes = (deltaMins: number) => {
    const currentMins = Math.max(0, Math.floor(Number(editMinutesInput) || 0));
    const currentSecs = Math.max(0, Math.min(59, Math.floor(Number(editSecondsInput) || 0)));
    const nextMins = Math.max(0, currentMins + deltaMins);
    const finalMins = nextMins === 0 && currentSecs === 0 ? 1 : nextMins;
    setEditMinutesInput(String(finalMins));
    setTimerEditError('');
  };

  const formatCountdown = (totalSecs: number): string => {
    const safe = Math.max(0, Math.floor(totalSecs));
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const timerDisplay = formatCountdown(secondsLeft);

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

  const handleCopyPromptForAccount = async (record: AnswerRecord) => {
    const context = record.citations
      .map((c, idx) => `[${c.citationIndex ?? idx + 1}] (${c.docTitle}, p. ${c.pageNumber})\n${c.text}`)
      .join('\n\n');
    const prompt = context
      ? `Answer this study question clearly using only the passages below, and cite them as [1], [2], etc.\n\nQuestion: ${record.question}\n\nStudy passages:\n${context}`
      : `Help me understand this study question clearly:\n\n${record.question}`;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPromptId(record.id);
      setTimeout(() => {
        setCopiedPromptId((cur) => (cur === record.id ? null : cur));
      }, 2000);
    } catch {
      // Clipboard API may be blocked in restricted frames
    }
  };

  const handleExportSessionMd = () => {
    const md = formatHistoryMarkdown(filteredHistory);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'studysage-session.md';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportAllPdf = async () => {
    if (history.length === 0 || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await downloadQaHistoryPdf(history);
      setPdfSaved(true);
      setTimeout(() => setPdfSaved(false), 2000);
    } catch {
      setInputError('Could not generate the PDF file in this browser.');
    } finally {
      setIsExportingPdf(false);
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
            <div className="flex items-center gap-2">
              {documents.length > 1 && (
                <button
                  type="button"
                  onClick={() => onToggleAllDocuments(enabledDocs.length < documents.length)}
                  className="text-[11px] font-medium text-spruce hover:underline"
                >
                  {enabledDocs.length < documents.length ? 'Select all' : 'Clear all'}
                </button>
              )}
              <span className="font-mono text-xs text-ink-muted tabular-nums">
                {enabledDocs.length}/{documents.length} active
              </span>
            </div>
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
                    className="mt-0.5 shrink-0 rounded p-1 text-ink-muted transition-colors hover:bg-surface-subtle hover:text-red-700 dark:hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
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
                        provider.available ? 'text-emerald-800 dark:text-emerald-300' : 'text-ink-muted'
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
          <div className="mt-3 rounded-lg border border-line bg-surface-subtle/60 p-3 text-xs">
            <p className="font-medium text-ink">Use your own AI account</p>
            <p className="mt-1 leading-relaxed text-ink-muted">
              No shared Gemini or OpenAI API keys are used here. Copy any question prompt and open it in your own signed-in account:
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <a
                href="https://gemini.google.com/app"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-spruce-border hover:text-spruce"
              >
                <span>Open Gemini</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              <a
                href="https://chatgpt.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-spruce-border hover:text-spruce"
              >
                <span>Open ChatGPT</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>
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
                <span className="font-mono text-emerald-800 dark:text-emerald-300">{usage.questions} · Unlimited</span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span>Documents uploaded</span>
                <span className="font-mono text-emerald-800 dark:text-emerald-300">{usage.uploads} · Unlimited</span>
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
              <p className="flex items-center justify-between pt-1 text-ink-muted tabular-nums">
                <span>
                  Relevance cutoff: <span className="font-mono text-ink">{minRelevance.toFixed(2)}</span>
                </span>
                {studyStreak > 0 && (
                  <span className="inline-flex items-center gap-1 font-medium text-spruce">
                    <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                    {studyStreak}d streak
                  </span>
                )}
              </p>
            </div>
          )}
        </section>

        {/* Compact Pomodoro study focus timer */}
        <section aria-labelledby="rail-timer-heading" className="border-t border-line pt-5">
          <div className="flex items-center justify-between gap-2">
            <h2 id="rail-timer-heading" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Timer className="h-3.5 w-3.5 text-spruce" aria-hidden="true" />
              Focus timer
            </h2>
            <div className="flex items-center gap-1 rounded-md bg-surface-subtle p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => switchTimerMode('focus')}
                className={`rounded px-1.5 py-0.5 font-medium ${
                  timerMode === 'focus' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                25m
              </button>
              <button
                type="button"
                onClick={() => switchTimerMode('break')}
                className={`rounded px-1.5 py-0.5 font-medium ${
                  timerMode === 'break' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                5m
              </button>
              <button
                type="button"
                onClick={() => {
                  if (timerMode === 'custom') openTimerEditor();
                  else switchTimerMode('custom');
                }}
                title="Use or edit custom timer duration"
                className={`rounded px-1.5 py-0.5 font-medium ${
                  timerMode === 'custom' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
                }`}
              >
                Custom
              </button>
            </div>
          </div>

          {isEditingTimer ? (
            <form
              onSubmit={applyCustomTimer}
              className="mt-3 space-y-2.5 rounded-lg border border-spruce/40 bg-surface p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-ink-secondary">
                  Set any duration
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditingTimer(false);
                    setTimerEditError('');
                  }}
                  aria-label="Cancel editing timer"
                  className="rounded p-0.5 text-ink-muted transition-colors hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="focus-edit-mins" className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                    Minutes
                  </label>
                  <input
                    id="focus-edit-mins"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={editMinutesInput}
                    onChange={(e) => {
                      setEditMinutesInput(e.target.value);
                      if (timerEditError) setTimerEditError('');
                    }}
                    className="w-full rounded-md border border-line bg-canvas px-2 py-1 font-mono text-sm text-ink focus:border-spruce focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="focus-edit-secs" className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                    Seconds
                  </label>
                  <input
                    id="focus-edit-secs"
                    type="number"
                    min={0}
                    max={59}
                    step={1}
                    inputMode="numeric"
                    value={editSecondsInput}
                    onChange={(e) => {
                      setEditSecondsInput(e.target.value);
                      if (timerEditError) setTimerEditError('');
                    }}
                    className="w-full rounded-md border border-line bg-canvas px-2 py-1 font-mono text-sm text-ink focus:border-spruce focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => adjustEditMinutes(-5)}
                  className="rounded border border-line px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary hover:border-spruce/50 hover:text-ink"
                >
                  -5m
                </button>
                <button
                  type="button"
                  onClick={() => adjustEditMinutes(5)}
                  className="rounded border border-line px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary hover:border-spruce/50 hover:text-ink"
                >
                  +5m
                </button>
                <button
                  type="button"
                  onClick={() => adjustEditMinutes(15)}
                  className="rounded border border-line px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary hover:border-spruce/50 hover:text-ink"
                >
                  +15m
                </button>
                <button
                  type="button"
                  onClick={() => adjustEditMinutes(30)}
                  className="rounded border border-line px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary hover:border-spruce/50 hover:text-ink"
                >
                  +30m
                </button>
              </div>

              {timerEditError && (
                <p role="alert" className="text-[11px] font-medium text-red-600 dark:text-red-400">
                  {timerEditError}
                </p>
              )}

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-spruce px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-spruce-hover"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Set time
              </button>
            </form>
          ) : (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2.5">
              <button
                type="button"
                onClick={openTimerEditor}
                title="Click to edit timer duration"
                className="text-left font-mono text-lg font-medium text-ink tabular-nums transition-colors hover:text-spruce"
              >
                {secondsLeft === 0 ? 'Done' : timerDisplay}
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={openTimerEditor}
                  aria-label="Edit focus timer duration"
                  title="Edit time"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line text-ink-muted transition-colors hover:text-ink"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (secondsLeft === 0) setSecondsLeft(getModeDuration(timerMode));
                    setTimerRunning((r) => !r);
                  }}
                  aria-label={timerRunning ? 'Pause focus timer' : 'Start focus timer'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-spruce text-white transition-colors hover:bg-spruce-hover"
                >
                  {timerRunning ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => switchTimerMode(timerMode)}
                  aria-label="Reset focus timer"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line text-ink-muted transition-colors hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>

        <MiniStreakDots
          activityLog={activityLog}
          todayIso={todayIso}
          onExpand={onOpenStreakMap}
        />
      </aside>

      {/* Main Q&A column */}
      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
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
          <button
            type="button"
            onClick={() => setIsVoiceChatOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-spruce px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-spruce-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
          >
            <Mic className="h-4 w-4" aria-hidden="true" />
            <span>AI Voice Chat</span>
          </button>
        </div>

        {/* Inline Upload & Manage Notes panel at the top of Ask */}
        {uploadPanel && (
          <section
            id="ask-upload-notes"
            aria-label="Upload and manage notes"
            className="rounded-xl border border-line bg-surface shadow-card"
          >
            <button
              type="button"
              aria-expanded={isUploadPanelOpen}
              onClick={onToggleUploadPanel}
              className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce rounded-xl"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-spruce-soft text-spruce">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    Upload &amp; manage notes
                  </p>
                  <p className="truncate text-xs text-ink-muted">
                    PDF (with browser OCR), Markdown, TXT, Google Drive, online URL, mind maps &amp; backups ·{' '}
                    {documents.length} indexed
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-spruce-border bg-spruce-soft px-3 py-1.5 text-xs font-medium text-spruce">
                <span>{isUploadPanelOpen ? 'Hide uploader' : 'Upload / manage'}</span>
                {isUploadPanelOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </span>
            </button>
            {isUploadPanelOpen && (
              <div className="border-t border-line p-4 sm:p-6">
                {uploadPanel}
              </div>
            )}
          </section>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-line bg-surface p-4 shadow-composer transition-colors focus-within:border-spruce-border"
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
                  if (!isAsking) void handleSubmit(e);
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
            <p role="alert" className="mt-2 text-xs font-medium text-red-700 dark:text-red-300">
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
            {question.length > 400 ? (
              <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                {question.length}/600
              </span>
            ) : (
              <span className="hidden text-[11px] text-ink-muted sm:inline">
                <kbd className="rounded border border-line bg-surface-subtle px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                  ⌘K
                </kbd>{' '}
                to focus · Enter to ask
              </span>
            )}
          </div>
        </form>

        {/* Honest upstream error notice */}
        {askError && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
              <p className="leading-relaxed">{askError.message}</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void onAsk(askError.question)}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-amber-400 bg-surface px-3 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-100 dark:hover:bg-amber-900/50"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={() => void onAsk(askError.question, 'extractive')}
                className="whitespace-nowrap rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500"
              >
                Answer with extractive quotes
              </button>
              <button
                type="button"
                onClick={onDismissError}
                className="whitespace-nowrap rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-200 dark:hover:bg-amber-900/40"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Search & filter bar */}
        {history.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-surface-subtle p-1">
              {(
                [
                  { id: 'all', label: 'All', count: filterCounts.all },
                  { id: 'cited', label: 'Cited', count: filterCounts.cited },
                  { id: 'saved', label: 'Saved', count: filterCounts.saved },
                  { id: 'refused', label: 'Refused', count: filterCounts.refused },
                  { id: 'helpful', label: 'Helpful', count: filterCounts.helpful },
                ] as { id: HistoryFilter; label: string; count: number }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors tabular-nums ${
                    filter === tab.id
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[10px] opacity-70">{tab.count}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-end gap-2 sm:flex-initial">
              <div className="relative w-full sm:w-56">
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
              <button
                type="button"
                onClick={handleExportSessionMd}
                disabled={filteredHistory.length === 0}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export .md</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportAllPdf()}
                disabled={history.length === 0 || isExportingPdf}
                aria-label="Download PDF of all questions and answers"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-spruce-border bg-spruce-soft px-2.5 py-1.5 text-xs font-medium text-spruce transition-colors hover:bg-spruce hover:text-white disabled:opacity-50"
              >
                {pdfSaved ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Saved PDF</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isExportingPdf ? 'Building...' : 'Export PDF'}</span>
                  </>
                )}
              </button>
              {history.length > 1 &&
                (confirmClearHistory ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClearHistory();
                        setConfirmClearHistory(false);
                      }}
                      className="shrink-0 whitespace-nowrap rounded-lg bg-red-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-800"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearHistory(false)}
                      className="shrink-0 whitespace-nowrap rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="shrink-0 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:border-line-strong hover:text-red-700 dark:hover:text-red-300"
                  >
                    Clear
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Live streaming answer card */}
        {streamingState && (
          <article className="rounded-xl border border-spruce-border bg-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="font-medium text-spruce">
                Streaming from{' '}
                {streamingState.provider === 'ollama' ? 'Local Ollama' : 'Extractive notes'}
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
              {streamingState.text || (
                <span className="inline-flex items-center gap-2 text-ink-muted">
                  <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" />
                  Generating answer...
                </span>
              )}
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
                  className="animate-fade-up rounded-xl border border-line bg-surface p-6 shadow-card transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <StatusLabel status={record.status} />
                    <div className="flex items-center gap-2 tabular-nums">
                      <span>
                        {record.providerUsed === 'ollama' ? 'Local Ollama' : 'Extractive quotes'}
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
                    <p className="mt-3 text-xs text-amber-800 dark:text-amber-300">{record.fallbackNotice}</p>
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

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleSpeak(record)}
                        aria-label={
                          speakingId === record.id
                            ? `Stop reading "${record.question}" aloud`
                            : `Read "${record.question}" aloud`
                        }
                        className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors ${
                          speakingId === record.id
                            ? 'border-spruce bg-spruce-soft text-spruce'
                            : 'border-line text-ink-secondary hover:border-line-strong hover:text-ink'
                        }`}
                      >
                        {speakingId === record.id ? (
                          <>
                            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onTogglePinAnswer(record.id)}
                        aria-label={
                          record.pinned
                            ? `Remove "${record.question}" from saved notes`
                            : `Save "${record.question}" as study note`
                        }
                        aria-pressed={Boolean(record.pinned)}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
                          record.pinned
                            ? 'border-spruce bg-spruce-soft text-spruce'
                            : 'border-line text-ink-muted hover:text-ink'
                        }`}
                      >
                        <Bookmark
                          className={`h-3.5 w-3.5 ${record.pinned ? 'fill-current' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                      {record.status !== 'refused' && (
                        <button
                          type="button"
                          onClick={() => onToggleCustomCard(record)}
                          aria-pressed={customCardAnswerIds.has(record.id)}
                          aria-label={
                            customCardAnswerIds.has(record.id)
                              ? `Remove "${record.question}" from flashcards`
                              : `Add "${record.question}" to flashcards`
                          }
                          className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium transition-colors ${
                            customCardAnswerIds.has(record.id)
                              ? 'border-spruce bg-spruce-soft text-spruce'
                              : 'border-line text-ink-secondary hover:border-line-strong hover:text-ink'
                          }`}
                        >
                          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{customCardAnswerIds.has(record.id) ? 'In deck' : '+ Card'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setQuestion(`Follow up on "${record.question}": `);
                          inputRef.current?.focus();
                        }}
                        className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md border border-line px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
                      >
                        Follow up
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyPromptForAccount(record)}
                        aria-label={`Copy prompt for "${record.question}" to paste into your own Gemini or ChatGPT account`}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-spruce-border bg-spruce-soft px-2.5 text-xs font-medium text-spruce transition-colors hover:bg-spruce hover:text-white"
                      >
                        {copiedPromptId === record.id ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Prompt copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy prompt</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyMarkdown(record)}
                        aria-label={`Copy answer to "${record.question}" as Markdown`}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink sm:mr-1"
                      >
                        {copiedId === record.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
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
                            ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-700 dark:bg-red-950/50 dark:text-red-300'
                            : 'border-line text-ink-muted hover:text-ink'
                        }`}
                      >
                        <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete answer to "${record.question}"`}
                        onClick={() => onDeleteAnswer(record.id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-line text-ink-muted transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
                              <div className="border-t border-line/80 px-3.5 py-3">
                                <p className="text-sm leading-relaxed text-ink-secondary">
                                  {highlightQueryTerms(passage.text, record.question)}
                                </p>
                                <div className="mt-2 flex justify-end">
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const quoteText = `"${passage.text}" (${passage.docTitle}, p. ${passage.pageNumber})`;
                                      try {
                                        await navigator.clipboard.writeText(quoteText);
                                        setCopiedQuoteKey(passageKey);
                                        setTimeout(() => {
                                          setCopiedQuoteKey((cur) =>
                                            cur === passageKey ? null : cur,
                                          );
                                        }, 1600);
                                      } catch {
                                        // ignore clipboard restrictions
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink"
                                  >
                                    {copiedQuoteKey === passageKey ? (
                                      <>
                                        <Check className="h-3 w-3 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                                        <span>Quote copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" aria-hidden="true" />
                                        <span>Copy quote</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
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

      <VoiceChatModal
        isOpen={isVoiceChatOpen}
        onClose={() => setIsVoiceChatOpen(false)}
        documents={documents}
        selectedProvider={selectedProvider}
        onAsk={onAsk}
        lastAnswer={history[0]?.answer}
        isAsking={isAsking}
      />
    </div>
  );
}

