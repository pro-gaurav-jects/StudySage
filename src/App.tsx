import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomePage } from './components/HomePage';
import { TopBar, type NavTab } from './components/TopBar';

const AskView = lazy(() =>
  import('./components/AskView').then((m) => ({ default: m.AskView })),
);
const MemoryCardsView = lazy(() =>
  import('./components/MemoryCardsView').then((m) => ({ default: m.MemoryCardsView })),
);
const NotesView = lazy(() =>
  import('./components/NotesView').then((m) => ({ default: m.NotesView })),
);
const PracticeView = lazy(() =>
  import('./components/PracticeView').then((m) => ({ default: m.PracticeView })),
);
import {
  clearAccessToken,
  formatAuthError,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
  requestDriveAccess,
  type AuthUser,
} from './lib/auth';
import { SAMPLE_MEMORY_CARDS } from './data/sampleMemoryCards';
import { buildInitialHistory, SAMPLE_DOCUMENTS } from './data/sampleNotes';
import {
  buildExtractiveAnswer,
  buildIndex,
  chunkDocument,
  computeDocumentFingerprint,
  countWords,
  DAILY_QUESTION_LIMIT,
  DAILY_UPLOAD_LIMIT,
  DEFAULT_MIN_RELEVANCE,
  generateQuizCards,
  isUnlimitedForProvider,
  parseTextIntoPages,
  retrievePassages,
} from './lib/rag';
import { answerToFlashcard } from './lib/studyTools';
import { computeCurrentStreakFromLog, normalizeActivityLog } from './lib/streakMap';
import type {
  AnswerRecord,
  AppFeedback,
  DailyUsage,
  DocumentPage,
  MemoryCard,
  ProviderId,
  ProviderInfo,
  QuizCard,
  StudyDocument,
  WorkspaceBackup,
} from './types';

const STORAGE_KEYS = {
  docs: 'studysage.docs.v1',
  history: 'studysage.history.v1',
  feedback: 'studysage.feedback.v1',
  usage: 'studysage.usage.v1',
  provider: 'studysage.provider.v1',
  threshold: 'studysage.threshold.v1',
  theme: 'studysage.theme.v1',
  customCards: 'studysage.customCards.v1',
  activityDates: 'studysage.activityDates.v1',
  activityLog: 'studysage.activityLog.v1',
  studySeconds: 'studysage.studySeconds.v1',
  memoryCards: 'studysage.memoryCards.v1',
};

const DEFAULT_PROVIDERS: ProviderInfo[] = [
  {
    id: 'extractive',
    label: 'No model (Extractive)',
    model: 'Hybrid cosine + BM25',
    available: true,
    dataDestination: 'Stays in your browser',
    privacyNote: 'Quotes matching lines directly from your notes with zero external requests.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    model: 'gemini-helium',
    available: false,
    reason: 'Checking server configuration...',
    dataDestination: 'Google API servers',
    privacyNote: 'Sent to Google servers for synthesis. Do not send confidential notes on a free tier.',
  },
  {
    id: 'groq',
    label: 'Groq',
    model: 'llama-3.1-8b-instant',
    available: false,
    reason: 'GROQ_API_KEY not set',
    dataDestination: 'Groq API servers',
    privacyNote: 'Sent to Groq servers. Free-tier rate limits vary by account and model.',
  },
  {
    id: 'ollama',
    label: 'Local Ollama',
    model: 'llama3.2:3b',
    available: false,
    reason: 'Ollama not running locally',
    dataDestination: 'Local machine only',
    privacyNote: 'Nothing leaves your machine. No daily question, upload, or per-minute limits.',
  },
];

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadJsonArray<T>(key: string, fallback: T[]): T[] {
  const value = loadJson<unknown>(key, fallback);
  return Array.isArray(value) ? (value as T[]) : fallback;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('ask');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEYS.theme);
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [documents, setDocuments] = useState<StudyDocument[]>(() =>
    loadJsonArray<StudyDocument>(STORAGE_KEYS.docs, SAMPLE_DOCUMENTS),
  );
  const [history, setHistory] = useState<AnswerRecord[]>(() =>
    loadJsonArray<AnswerRecord>(STORAGE_KEYS.history, buildInitialHistory()),
  );
  const [feedbackList, setFeedbackList] = useState<AppFeedback[]>(() =>
    loadJsonArray<AppFeedback>(STORAGE_KEYS.feedback, []),
  );
  const [usage, setUsage] = useState<DailyUsage>(() => {
    const saved = loadJson<DailyUsage>(STORAGE_KEYS.usage, {
      date: todayKey(),
      uploads: 2,
      questions: 1,
    });
    return saved && saved.date === todayKey()
      ? saved
      : { date: todayKey(), uploads: 0, questions: 0 };
  });
  const [providers, setProviders] = useState<ProviderInfo[]>(DEFAULT_PROVIDERS);
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>(() =>
    loadJson<ProviderId>(STORAGE_KEYS.provider, 'extractive'),
  );
  const [minRelevance, setMinRelevance] = useState<number>(() =>
    loadJson<number>(STORAGE_KEYS.threshold, DEFAULT_MIN_RELEVANCE),
  );
  const [quizCards, setQuizCards] = useState<QuizCard[]>([]);
  const [customCards, setCustomCards] = useState<QuizCard[]>(() =>
    loadJsonArray<QuizCard>(STORAGE_KEYS.customCards, []),
  );
  const [memoryCards, setMemoryCards] = useState<MemoryCard[]>(() =>
    loadJsonArray<MemoryCard>(STORAGE_KEYS.memoryCards, SAMPLE_MEMORY_CARDS),
  );
  const [activityLog, setActivityLog] = useState<Record<string, number>>(() => {
    const rawSeconds = loadJson<Record<string, number> | null>(STORAGE_KEYS.studySeconds, null);
    const legacyActions = loadJson<Record<string, number> | null>(STORAGE_KEYS.activityLog, null);
    const legacyDates = loadJsonArray<string>(STORAGE_KEYS.activityDates, []);
    return normalizeActivityLog(rawSeconds, legacyActions, legacyDates);
  });
  const lastActiveTickRef = useRef<number | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [streamingState, setStreamingState] = useState<{
    question: string;
    text: string;
    provider: ProviderId;
  } | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const [askError, setAskError] = useState<{ message: string; question: string } | null>(null);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(() => getAccessToken());

  useEffect(() => {
    const unsubscribe = initAuth((user) => {
      setAuthUser(user);
      setDriveAccessToken(user ? getAccessToken() : null);
      setIsCheckingAuth(false);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.customCards, JSON.stringify(customCards));
    } catch {
      // ignore
    }
  }, [customCards]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.memoryCards, JSON.stringify(memoryCards));
    } catch {
      // ignore
    }
  }, [memoryCards]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.studySeconds, JSON.stringify(activityLog));
    } catch {
      // ignore
    }
  }, [activityLog]);

  const flushStudySeconds = (minDeltaSeconds = 0) => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    const now = Date.now();
    const prevTick = lastActiveTickRef.current;
    lastActiveTickRef.current = now;
    const rawElapsed = prevTick !== null ? Math.floor((now - prevTick) / 1000) : 0;
    const elapsed = Math.min(60, Math.max(minDeltaSeconds, rawElapsed));
    if (elapsed <= 0) return;
    const today = todayKey();
    setActivityLog((prev) => ({
      ...prev,
      [today]: (prev[today] ?? 0) + elapsed,
    }));
  };

  useEffect(() => {
    if (!authUser) {
      lastActiveTickRef.current = null;
      return;
    }
    lastActiveTickRef.current =
      document.visibilityState === 'visible' ? Date.now() : null;

    const timer = window.setInterval(() => {
      flushStudySeconds(0);
    }, 10_000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        const now = Date.now();
        const prevTick = lastActiveTickRef.current;
        lastActiveTickRef.current = null;
        if (prevTick !== null) {
          const elapsed = Math.min(60, Math.max(0, Math.floor((now - prevTick) / 1000)));
          if (elapsed > 0) {
            const today = todayKey();
            setActivityLog((prev) => ({
              ...prev,
              [today]: (prev[today] ?? 0) + elapsed,
            }));
          }
        }
      } else {
        lastActiveTickRef.current = Date.now();
      }
    };

    const handlePageHide = () => {
      flushStudySeconds(0);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [authUser]);

  const recordStudyActivity = () => {
    flushStudySeconds(1);
  };

  const todayIso = todayKey();
  const studyStreak = useMemo(
    () => computeCurrentStreakFromLog(activityLog, todayIso),
    [activityLog, todayIso],
  );

  const handleOpenStreakMap = () => {
    setActiveTab('practice');
    window.setTimeout(() => {
      document.getElementById('study-streak-map')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const customCardAnswerIds = useMemo(
    () => new Set(customCards.map((c) => c.sourceAnswerId).filter(Boolean) as string[]),
    [customCards],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.docs, JSON.stringify(documents));
    } catch {
      // ignore quota failures
    }
  }, [documents]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history));
    } catch {
      // ignore
    }
  }, [history]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.feedback, JSON.stringify(feedbackList));
    } catch {
      // ignore
    }
  }, [feedbackList]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.usage, JSON.stringify(usage));
    } catch {
      // ignore
    }
  }, [usage]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.provider, JSON.stringify(selectedProvider));
    } catch {
      // ignore
    }
  }, [selectedProvider]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.threshold, JSON.stringify(minRelevance));
    } catch {
      // ignore
    }
  }, [minRelevance]);

  useEffect(() => {
    let active = true;
    fetch('/api/providers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { providers?: ProviderInfo[] } | null) => {
        if (!active || !data?.providers) return;
        setProviders(data.providers);
        setSelectedProvider((current) => {
          const match = data.providers?.find((p) => p.id === current);
          return match && match.available ? current : 'extractive';
        });
      })
      .catch(() => {
        if (!active) return;
        setProviders((prev) =>
          prev.map((p) =>
            p.id === 'gemini'
              ? { ...p, available: false, reason: 'Preview backend unreachable' }
              : p,
          ),
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const chunkIndex = useMemo(() => buildIndex(documents), [documents]);

  useEffect(() => {
    if (activeTab === 'practice' && quizCards.length === 0 && chunkIndex.length > 0) {
      setQuizCards(generateQuizCards(chunkIndex, 6));
    }
  }, [activeTab, quizCards.length, chunkIndex]);

  const handleToggleDocument = (docId: string) => {
    setDocuments((prev) =>
      prev.map((doc) => (doc.id === docId ? { ...doc, enabled: !doc.enabled } : doc)),
    );
  };

  const handleToggleAllDocuments = (enable: boolean) => {
    setDocuments((prev) => prev.map((doc) => ({ ...doc, enabled: enable })));
  };

  const handleDeleteDocument = (docId: string) => {
    setDocuments((prev) => prev.filter((doc) => doc.id !== docId));
  };

  const handleRenameDocument = (docId: string, newTitle: string) => {
    const cleaned = newTitle.trim().slice(0, 120);
    if (!cleaned) return;
    setDocuments((prev) =>
      prev.map((doc) => (doc.id === docId ? { ...doc, title: cleaned } : doc)),
    );
  };

  const handleAddDocument = (
    title: string,
    filename: string,
    format: 'pdf' | 'md' | 'txt',
    textOrPages: string | DocumentPage[],
  ): string | null => {
    const today = todayKey();
    const currentUploads = usage.date === today ? usage.uploads : 0;
    const unlimited = isUnlimitedForProvider(selectedProvider);
    if (!unlimited && currentUploads >= DAILY_UPLOAD_LIMIT) {
      return `Daily upload limit reached (${DAILY_UPLOAD_LIMIT}/${DAILY_UPLOAD_LIMIT}).`;
    }
    const pages =
      typeof textOrPages === 'string' ? parseTextIntoPages(textOrPages) : textOrPages;
    if (pages.length === 0) {
      return 'Could not extract any readable text from that input.';
    }
    const fingerprint = computeDocumentFingerprint(pages);
    const duplicate = documents.find((doc) => computeDocumentFingerprint(doc.pages) === fingerprint);
    if (duplicate) {
      return `Those notes match "${duplicate.title}" which is already indexed.`;
    }
    const fullText = pages.map((p) => p.text).join(' ');
    const newDoc: StudyDocument = {
      id: `doc-${Date.now()}`,
      title,
      filename,
      format,
      pages,
      wordCount: countWords(fullText),
      chunkCount: 0,
      uploadedAt: new Date().toISOString(),
      enabled: true,
    };
    newDoc.chunkCount = chunkDocument(newDoc).length;
    setDocuments((prev) => [newDoc, ...prev]);
    setUsage((prev) =>
      prev.date === today
        ? { ...prev, uploads: prev.uploads + 1 }
        : { date: today, uploads: 1, questions: 0 },
    );
    setQuizCards([]);
    recordStudyActivity();
    return null;
  };

  const handleResetSamples = () => {
    setDocuments(SAMPLE_DOCUMENTS);
    setHistory(buildInitialHistory());
    setQuizCards([]);
    setAskError(null);
  };

  const handleClearHistory = () => {
    setHistory([]);
  };

  const handleDeleteAnswer = (answerId: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== answerId));
  };

  const handleExportBackup = () => {
    const backup: WorkspaceBackup = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      documents,
      history,
      feedback: feedbackList,
      minRelevance,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `studysage-backup-${todayKey()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (importedDocs: StudyDocument[], importedThreshold?: number) => {
    setDocuments(importedDocs);
    if (typeof importedThreshold === 'number') {
      setMinRelevance(importedThreshold);
    }
    setQuizCards([]);
  };

  const handleDeleteAllData = () => {
    setDocuments([]);
    setHistory([]);
    setFeedbackList([]);
    setQuizCards([]);
    setCustomCards([]);
    setMemoryCards([]);
    setActivityLog({});
    setUsage({ date: todayKey(), uploads: 0, questions: 0 });
    setMinRelevance(DEFAULT_MIN_RELEVANCE);
    try {
      for (const key of Object.values(STORAGE_KEYS)) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // ignore
    }
  };

  const incrementQuestionUsage = () => {
    const today = todayKey();
    setUsage((prev) =>
      prev.date === today
        ? { ...prev, questions: prev.questions + 1 }
        : { date: today, uploads: 0, questions: 1 },
    );
  };

  const handleAsk = async (question: string, overrideProvider?: ProviderId) => {
    const providerToUse = overrideProvider ?? selectedProvider;
    const unlimited = isUnlimitedForProvider(providerToUse);
    const today = todayKey();
    const currentQuestions = usage.date === today ? usage.questions : 0;

    if (!unlimited && currentQuestions >= DAILY_QUESTION_LIMIT) {
      setAskError({
        message: `Daily question limit reached (${DAILY_QUESTION_LIMIT}/${DAILY_QUESTION_LIMIT}). Reset samples, switch to local Ollama, or return tomorrow.`,
        question,
      });
      return;
    }

    streamAbortRef.current?.abort();
    setAskError(null);
    setIsAsking(true);

    try {
      const { matched } = retrievePassages(question, chunkIndex, 4, minRelevance);

      if (matched.length === 0) {
        const refusal = buildExtractiveAnswer(question, []);
        const record: AnswerRecord = {
          id: `ans-${Date.now()}`,
          question,
          answer: refusal.answer,
          status: 'refused',
          providerUsed: 'extractive',
          citations: [],
          citedIndices: [],
          thresholdUsed: minRelevance,
          createdAt: new Date().toISOString(),
        };
        setHistory((prev) => [record, ...prev]);
        incrementQuestionUsage();
        return;
      }

      if (providerToUse === 'gemini' || providerToUse === 'groq' || providerToUse === 'ollama') {
        const controller = new AbortController();
        streamAbortRef.current = controller;
        setStreamingState({ question, text: '', provider: providerToUse });

        const response = await fetch('/api/ask/stream', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            provider: providerToUse,
            passages: matched.map((p) => ({
              citationIndex: p.citationIndex ?? 1,
              docTitle: p.docTitle,
              pageNumber: p.pageNumber,
              text: p.text,
            })),
          }),
        });

        if (!response.ok || !response.body) {
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          setAskError({
            message:
              payload.error ??
              'Could not reach the selected provider. You can answer directly from your notes instead.',
            question,
          });
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let completed = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const eventMatch = frame.match(/^event:\s*(.+)$/m);
            const dataMatch = frame.match(/^data:\s*(.+)$/m);
            if (!eventMatch || !dataMatch) continue;
            const eventName = eventMatch[1].trim();
            let parsed: Record<string, unknown> = {};
            try {
              parsed = JSON.parse(dataMatch[1]) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (eventName === 'delta' && typeof parsed.text === 'string') {
              accumulated += parsed.text;
              setStreamingState({ question, text: accumulated, provider: providerToUse });
            } else if (eventName === 'error') {
              setAskError({
                message:
                  typeof parsed.message === 'string'
                    ? parsed.message
                    : 'Stream interrupted. Switch to No model (Extractive) or retry.',
                question,
              });
              return;
            } else if (eventName === 'done' && typeof parsed.answer === 'string') {
              completed = true;
              const record: AnswerRecord = {
                id: `ans-${Date.now()}`,
                question,
                answer: parsed.answer,
                status:
                  parsed.status === 'grounded' || parsed.status === 'ungrounded'
                    ? parsed.status
                    : 'ungrounded',
                providerUsed: providerToUse,
                citations: matched,
                citedIndices: Array.isArray(parsed.citedIndices)
                  ? (parsed.citedIndices as number[])
                  : [],
                thresholdUsed: minRelevance,
                createdAt: new Date().toISOString(),
                latencyMs: typeof parsed.latencyMs === 'number' ? parsed.latencyMs : undefined,
              };
              setHistory((prev) => [record, ...prev]);
              incrementQuestionUsage();
            }
          }
        }

        if (!completed && accumulated.trim()) {
          const record: AnswerRecord = {
            id: `ans-${Date.now()}`,
            question,
            answer: accumulated.trim(),
            status: 'ungrounded',
            providerUsed: providerToUse,
            citations: matched,
            citedIndices: [],
            thresholdUsed: minRelevance,
            createdAt: new Date().toISOString(),
          };
          setHistory((prev) => [record, ...prev]);
          incrementQuestionUsage();
        }
        return;
      }

      const extractive = buildExtractiveAnswer(question, matched);
      const record: AnswerRecord = {
        id: `ans-${Date.now()}`,
        question,
        answer: extractive.answer,
        status: extractive.status,
        providerUsed: 'extractive',
        citations: matched,
        citedIndices: extractive.citedIndices,
        thresholdUsed: minRelevance,
        createdAt: new Date().toISOString(),
      };
      setHistory((prev) => [record, ...prev]);
      incrementQuestionUsage();
      recordStudyActivity();
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setAskError({
        message:
          'Network error while requesting an answer. Try switching to No model (Extractive) to quote your notes directly.',
        question,
      });
    } finally {
      streamAbortRef.current = null;
      setStreamingState(null);
      setIsAsking(false);
    }
  };

  const handleStopStreaming = () => {
    streamAbortRef.current?.abort();
  };

  const handleRateAnswer = (answerId: string, rating: 'up' | 'down') => {
    setHistory((prev) =>
      prev.map((item) =>
        item.id === answerId
          ? { ...item, rating: item.rating === rating ? undefined : rating }
          : item,
      ),
    );
  };

  const handleTogglePinAnswer = (answerId: string) => {
    setHistory((prev) =>
      prev.map((item) => (item.id === answerId ? { ...item, pinned: !item.pinned } : item)),
    );
  };

  const handleToggleCustomCard = (record: AnswerRecord) => {
    const cardId = `custom-card-${record.id}`;
    const alreadyExists = customCards.some(
      (c) => c.id === cardId || c.sourceAnswerId === record.id,
    );
    if (alreadyExists) {
      setCustomCards((prev) =>
        prev.filter((c) => c.id !== cardId && c.sourceAnswerId !== record.id),
      );
      setMemoryCards((prev) => prev.filter((c) => c.sourceAnswerId !== record.id));
      return;
    }
    const quizCard = answerToFlashcard(record);
    recordStudyActivity();
    setCustomCards((prev) => [quizCard, ...prev]);
    setMemoryCards((prev) => [
      {
        id: `mc-ans-${record.id}`,
        front: quizCard.prompt,
        back: quizCard.answer,
        deck: 'Saved from Ask',
        hint: quizCard.pageNumber ? `Check ${quizCard.docTitle}, p. ${quizCard.pageNumber}` : undefined,
        createdAt: new Date().toISOString(),
        sourceDocTitle: quizCard.docTitle,
        sourcePage: quizCard.pageNumber,
        sourceAnswerId: record.id,
      },
      ...prev.filter((c) => c.sourceAnswerId !== record.id),
    ]);
  };

  const handleDeleteCustomCard = (cardId: string) => {
    setCustomCards((prev) => prev.filter((c) => c.id !== cardId));
  };

  const handleCreateMemoryCard = (card: MemoryCard) => {
    setMemoryCards((prev) => [card, ...prev]);
  };

  const handleCreateMemoryCardsBulk = (newCards: MemoryCard[]) => {
    setMemoryCards((prev) => [...newCards, ...prev]);
  };

  const handleUpdateMemoryCard = (
    cardId: string,
    patch: Partial<Pick<MemoryCard, 'front' | 'back' | 'deck' | 'hint'>>,
  ) => {
    setMemoryCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...patch } : c)));
  };

  const handleToggleMemoryStar = (cardId: string) => {
    setMemoryCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, starred: !c.starred } : c)),
    );
  };

  const handleDeleteMemoryCard = (cardId: string) => {
    setMemoryCards((prev) => prev.filter((c) => c.id !== cardId));
  };

  const handleAskFromStudyGuide = (question: string) => {
    setActiveTab('ask');
    void handleAsk(question);
  };

  const handleGenerateQuiz = () => {
    const cards = generateQuizCards(chunkIndex, 6);
    setQuizCards(cards);
    const today = todayKey();
    const currentQuestions = usage.date === today ? usage.questions : 0;
    if (cards.length > 0 && (isUnlimitedForProvider(selectedProvider) || currentQuestions < DAILY_QUESTION_LIMIT)) {
      incrementQuestionUsage();
    }
  };

  const handleSubmitFeedback = (
    category: AppFeedback['category'],
    comment: string,
    email?: string,
  ) => {
    const cleanedEmail = email?.trim();
    const entry: AppFeedback = {
      id: `fb-${Date.now()}`,
      category,
      ...(cleanedEmail ? { email: cleanedEmail } : {}),
      comment,
      createdAt: new Date().toISOString(),
    };
    setFeedbackList((prev) => [entry, ...prev]);
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const { user, accessToken } = await googleSignIn();
      setAuthUser(user);
      setDriveAccessToken(accessToken);
    } catch (err: unknown) {
      setAuthError(formatAuthError(err));
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRequestDriveAccess = async (): Promise<string | null> => {
    try {
      const token = await requestDriveAccess();
      setDriveAccessToken(token);
      return token;
    } catch (err: unknown) {
      throw new Error(formatAuthError(err));
    }
  };

  const handleDriveTokenExpired = () => {
    clearAccessToken();
    setDriveAccessToken(null);
  };

  const handleSignOut = async () => {
    streamAbortRef.current?.abort();
    try {
      await logout();
    } finally {
      setDriveAccessToken(null);
      setAuthUser(null);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-ink">
        <div className="space-y-2 text-center">
          <p className="font-display text-xl font-semibold text-ink">StudySage</p>
          <p className="text-xs text-ink-muted">Checking your session...</p>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <HomePage
        isAuthenticated={false}
        onSignIn={() => void handleGoogleSignIn()}
        isSigningIn={isSigningIn}
        authError={authError}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        feedbackList={feedbackList}
        onSubmitFeedback={handleSubmitFeedback}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenUpload={() => setActiveTab('notes')}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        user={authUser}
        onSignOut={() => void handleSignOut()}
      />

      <main className="flex-1">
        <ErrorBoundary onResetSamples={handleResetSamples}>
        <Suspense
          fallback={
            <div className="mx-auto max-w-[1360px] px-4 py-12 text-xs text-ink-muted sm:px-6 lg:px-8">
              Loading view...
            </div>
          }
        >
        {activeTab === 'home' && (
          <HomePage
            isAuthenticated
            onOpenWorkspace={() => setActiveTab('ask')}
            onOpenNotes={() => setActiveTab('notes')}
            theme={theme}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            feedbackList={feedbackList}
            onSubmitFeedback={handleSubmitFeedback}
          />
        )}

        {activeTab === 'ask' && (
          <AskView
            documents={documents}
            providers={providers}
            selectedProvider={selectedProvider}
            onSelectProvider={setSelectedProvider}
            onToggleDocument={handleToggleDocument}
            onToggleAllDocuments={handleToggleAllDocuments}
            onDeleteDocument={handleDeleteDocument}
            onOpenUpload={() => setActiveTab('notes')}
            history={history}
            onAsk={handleAsk}
            onRateAnswer={handleRateAnswer}
            onTogglePinAnswer={handleTogglePinAnswer}
            customCardAnswerIds={customCardAnswerIds}
            onToggleCustomCard={handleToggleCustomCard}
            studyStreak={studyStreak}
            activityLog={activityLog}
            todayIso={todayIso}
            onOpenStreakMap={handleOpenStreakMap}
            onDeleteAnswer={handleDeleteAnswer}
            onClearHistory={handleClearHistory}
            isAsking={isAsking}
            streamingState={streamingState}
            onStopStreaming={handleStopStreaming}
            askError={askError}
            onDismissError={() => setAskError(null)}
            usage={usage}
            minRelevance={minRelevance}
          />
        )}

        {activeTab === 'practice' && (
          <PracticeView
            enabledDocCount={documents.filter((d) => d.enabled).length}
            cards={quizCards}
            customCards={customCards}
            studyStreak={studyStreak}
            activityLog={activityLog}
            todayIso={todayIso}
            onDeleteCustomCard={handleDeleteCustomCard}
            onRecordActivity={recordStudyActivity}
            onGenerateQuiz={handleGenerateQuiz}
            onGoToNotes={() => setActiveTab('notes')}
          />
        )}

        {activeTab === 'cards' && (
          <MemoryCardsView
            cards={memoryCards}
            documents={documents}
            onCreateCard={handleCreateMemoryCard}
            onCreateCardsBulk={handleCreateMemoryCardsBulk}
            onUpdateCard={handleUpdateMemoryCard}
            onToggleStar={handleToggleMemoryStar}
            onDeleteCard={handleDeleteMemoryCard}
            onRecordActivity={recordStudyActivity}
          />
        )}

        {activeTab === 'notes' && (
          <NotesView
            documents={documents}
            usage={usage}
            unlimited={isUnlimitedForProvider(selectedProvider)}
            accessToken={driveAccessToken}
            onRequestDriveAccess={handleRequestDriveAccess}
            onTokenExpired={handleDriveTokenExpired}
            onAddDocument={handleAddDocument}
            onToggleDocument={handleToggleDocument}
            onDeleteDocument={handleDeleteDocument}
            onRenameDocument={handleRenameDocument}
            onAskQuestion={handleAskFromStudyGuide}
            onResetSamples={handleResetSamples}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onDeleteAllData={handleDeleteAllData}
          />
        )}
        </Suspense>
        </ErrorBoundary>
      </main>

      {activeTab !== 'home' && (
        <footer className="border-t border-line bg-surface">
          <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-ink-muted sm:px-6 lg:px-8">
            <span>StudySage · Free &amp; open-source stack · MIT License</span>
            <span className="tabular-nums">
              {documents.length} documents · {chunkIndex.length} active passages
            </span>
          </div>
        </footer>
      )}
    </div>
  );
}
