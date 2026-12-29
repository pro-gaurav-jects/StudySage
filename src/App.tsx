import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Cloud, CloudOff, Download, Loader2, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomePage } from './components/HomePage';
import { LegalDocumentView, type LegalDocType } from './components/LegalDocumentView';
import { StudySageLogo } from './components/StudySageLogo';
import { TopBar, type NavTab } from './components/TopBar';

const AskView = lazy(() =>
  import('./components/AskView').then((m) => ({ default: m.AskView })),
);
const MemoryCardsView = lazy(() =>
  import('./components/MemoryCardsView').then((m) => ({ default: m.MemoryCardsView })),
);
const GroupsView = lazy(() =>
  import('./components/GroupsView').then((m) => ({ default: m.GroupsView })),
);
const WorkspaceView = lazy(() =>
  import('./components/WorkspaceView').then((m) => ({ default: m.WorkspaceView })),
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
import {
  buildDriveBundle,
  DriveSyncController,
  formatBytes,
  type DriveQuotaInfo,
  type DriveSyncState,
} from './lib/driveSync';
import { safeLocalStorageSet } from './lib/storage';
import type { MindMapData } from './lib/mindMap';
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
  GroupSharePack,
  MemoryCard,
  ProviderId,
  ProviderInfo,
  QuizCard,
  StudyDocument,
  StudyGroup,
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
  groups: 'studysage.groups.v1',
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
    id: 'ollama',
    label: 'Local Ollama',
    model: 'llama3.2:3b',
    available: false,
    reason: 'Ollama not running locally',
    dataDestination: 'Local machine only',
    privacyNote: 'Free local AI running on your own computer. Nothing is sent to third-party APIs.',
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

function readLegalDocFromPath(): LegalDocType | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  if (path === '/privacy' || path === '/privacy-policy') return 'privacy';
  if (path === '/terms' || path === '/terms-of-service') return 'terms';
  return null;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('ask');
  const [isUploadPanelOpen, setIsUploadPanelOpen] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocType | null>(() => readLegalDocFromPath());
  const [legalMode, setLegalMode] = useState<'page' | 'modal'>(() =>
    readLegalDocFromPath() ? 'page' : 'modal',
  );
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
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>(() => {
    const saved = loadJson<string>(STORAGE_KEYS.provider, 'extractive');
    return saved === 'ollama' ? 'ollama' : 'extractive';
  });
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
  const [groups, setGroups] = useState<StudyGroup[]>(() =>
    loadJsonArray<StudyGroup>(STORAGE_KEYS.groups, []),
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

  const [syncStatus, setSyncStatus] = useState<DriveSyncState>('idle');
  const [syncMessage, setSyncMessage] = useState<string>('');
  const [driveQuota, setDriveQuota] = useState<DriveQuotaInfo | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [mindMaps, setMindMaps] = useState<Record<string, MindMapData>>(() =>
    loadJson<Record<string, MindMapData>>('studysage_mindmaps_v1', {}),
  );
  const syncControllerRef = useRef<DriveSyncController | null>(null);
  const isHydratingRemoteRef = useRef(false);
  const latestLocalRef = useRef({
    theme,
    selectedProvider,
    minRelevance,
    usage,
    activityLog,
    documents,
    history,
    memoryCards,
    customCards,
    feedbackList,
    mindMaps,
    groups,
  });

  latestLocalRef.current = {
    theme,
    selectedProvider,
    minRelevance,
    usage,
    activityLog,
    documents,
    history,
    memoryCards,
    customCards,
    feedbackList,
    mindMaps,
    groups,
  };

  const handleStorageWarning = useCallback((message: string) => {
    setStorageWarning(message);
  }, []);

  const persistLocal = useCallback((key: string, value: string) => {
    const res = safeLocalStorageSet(key, value);
    if (!res.ok) {
      setStorageWarning(res.reason);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth((user) => {
      setAuthUser(user);
      setDriveAccessToken(user ? getAccessToken() : null);
      setIsCheckingAuth(false);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (isCheckingAuth || !authUser) {
      syncControllerRef.current?.dispose();
      syncControllerRef.current = null;
      setSyncStatus('idle');
      setSyncMessage('');
      setDriveQuota(null);
      return;
    }

    if (!driveAccessToken) {
      syncControllerRef.current?.dispose();
      syncControllerRef.current = null;
      setSyncStatus('needs-reconnect');
      setSyncMessage('Reconnect Google Drive to sync');
      return;
    }

    const controller = new DriveSyncController(driveAccessToken, {
      onStatusChange: (status, message) => {
        setSyncStatus(status);
        setSyncMessage(message ?? '');
      },
      onQuota: (quota) => {
        setDriveQuota(quota);
      },
      onTokenExpired: () => {
        clearAccessToken();
        setDriveAccessToken(null);
      },
      onRemoteBundle: (bundle) => {
        isHydratingRemoteRef.current = true;
        setTheme(bundle.theme);
        setSelectedProvider(bundle.selectedProvider);
        setMinRelevance(bundle.minRelevance);
        if (bundle.usage?.date === todayKey()) {
          setUsage(bundle.usage);
        }
        setActivityLog(bundle.activityLog);
        setDocuments(bundle.documents);
        setHistory(bundle.history);
        setMemoryCards(bundle.memoryCards);
        setCustomCards(bundle.customCards);
        setFeedbackList(bundle.feedback);
        if (bundle.mindMaps && typeof bundle.mindMaps === 'object') {
          setMindMaps(bundle.mindMaps);
        }
        if (Array.isArray(bundle.groups)) {
          setGroups(bundle.groups);
        }
        window.setTimeout(() => {
          isHydratingRemoteRef.current = false;
        }, 60);
      },
    });

    syncControllerRef.current = controller;
    const snap = latestLocalRef.current;
    void controller.connect(
      buildDriveBundle({
        theme: snap.theme,
        selectedProvider: snap.selectedProvider,
        minRelevance: snap.minRelevance,
        usage: snap.usage,
        activityLog: snap.activityLog,
        documents: snap.documents,
        history: snap.history,
        memoryCards: snap.memoryCards,
        customCards: snap.customCards,
        feedback: snap.feedbackList,
        mindMaps: snap.mindMaps,
        groups: snap.groups,
      }),
    );

    return () => {
      controller.dispose();
      if (syncControllerRef.current === controller) {
        syncControllerRef.current = null;
      }
    };
  }, [authUser, driveAccessToken, isCheckingAuth]);

  useEffect(() => {
    const handlePopState = () => {
      const next = readLegalDocFromPath();
      setLegalDoc(next);
      setLegalMode(next ? 'page' : 'modal');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openLegal = (doc: LegalDocType, mode: 'page' | 'modal' = 'page') => {
    setLegalDoc(doc);
    setLegalMode(mode);
    const targetPath = doc === 'privacy' ? '/privacy' : '/terms';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ legal: doc }, '', targetPath);
    }
    if (mode === 'page') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const changeLegalDoc = (doc: LegalDocType) => {
    setLegalDoc(doc);
    const targetPath = doc === 'privacy' ? '/privacy' : '/terms';
    if (window.location.pathname !== targetPath) {
      window.history.replaceState({ legal: doc }, '', targetPath);
    }
  };

  const closeLegal = () => {
    setLegalDoc(null);
    if (readLegalDocFromPath()) {
      window.history.pushState({}, '', '/');
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    persistLocal(STORAGE_KEYS.theme, theme);
  }, [theme, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.customCards, JSON.stringify(customCards));
  }, [customCards, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.memoryCards, JSON.stringify(memoryCards));
  }, [memoryCards, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.studySeconds, JSON.stringify(activityLog));
  }, [activityLog, persistLocal]);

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

  const handleOpenUploadInAsk = () => {
    setActiveTab('ask');
    setIsUploadPanelOpen(true);
    window.setTimeout(() => {
      document.getElementById('ask-upload-notes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const customCardAnswerIds = useMemo(
    () => new Set(customCards.map((c) => c.sourceAnswerId).filter(Boolean) as string[]),
    [customCards],
  );

  useEffect(() => {
    persistLocal(STORAGE_KEYS.docs, JSON.stringify(documents));
  }, [documents, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.history, JSON.stringify(history));
  }, [history, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.feedback, JSON.stringify(feedbackList));
  }, [feedbackList, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.usage, JSON.stringify(usage));
  }, [usage, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.provider, JSON.stringify(selectedProvider));
  }, [selectedProvider, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.threshold, JSON.stringify(minRelevance));
  }, [minRelevance, persistLocal]);

  useEffect(() => {
    persistLocal(STORAGE_KEYS.groups, JSON.stringify(groups));
  }, [groups, persistLocal]);

  useEffect(() => {
    if (isHydratingRemoteRef.current || !syncControllerRef.current) return;
    syncControllerRef.current.scheduleSave(
      buildDriveBundle({
        theme,
        selectedProvider,
        minRelevance,
        usage,
        activityLog,
        documents,
        history,
        memoryCards,
        customCards,
        feedback: feedbackList,
        mindMaps,
        groups,
      }),
    );
  }, [
    theme,
    selectedProvider,
    minRelevance,
    usage,
    activityLog,
    documents,
    history,
    memoryCards,
    customCards,
    feedbackList,
    mindMaps,
    groups,
  ]);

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
            p.id === 'ollama'
              ? { ...p, available: false, reason: 'Local backend unreachable' }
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
    setMindMaps({});
    setGroups([]);
    setUsage({ date: todayKey(), uploads: 0, questions: 0 });
    setMinRelevance(DEFAULT_MIN_RELEVANCE);
    setStorageWarning(null);
    setSyncWarning(null);
    void syncControllerRef.current?.deleteCloudFile();
    try {
      for (const key of Object.values(STORAGE_KEYS)) {
        window.localStorage.removeItem(key);
      }
      window.localStorage.removeItem('studysage_mindmaps_v1');
    } catch {
      // ignore
    }
  };

  const handleMindMapSaved = useCallback((docId: string, map: MindMapData) => {
    setMindMaps((prev) => ({ ...prev, [docId]: map }));
  }, []);

  const handleCreateGroup = useCallback((group: StudyGroup) => {
    setGroups((prev) => [group, ...prev]);
  }, []);

  const handleUpdateGroup = useCallback((group: StudyGroup) => {
    setGroups((prev) => prev.map((g) => (g.id === group.id ? group : g)));
  }, []);

  const handleDeleteGroup = useCallback((groupId: string) => {
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
  }, []);

  const handleImportSharePack = useCallback((pack: GroupSharePack) => {
    if (pack.documents.length > 0) {
      setDocuments((prev) => {
        const existingIds = new Set(prev.map((d) => d.id));
        const fresh = pack.documents.filter((d) => !existingIds.has(d.id));
        return fresh.length > 0 ? [...fresh, ...prev] : prev;
      });
    }
    setGroups((prev) => {
      const idx = prev.findIndex((g) => g.id === pack.group.id);
      if (idx === -1) return [pack.group, ...prev];
      const next = [...prev];
      next[idx] = pack.group;
      return next;
    });
  }, []);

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
      const passagesToSend = matched;

      if (providerToUse === 'ollama') {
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
            passages: passagesToSend.map((p, idx) => ({
              citationIndex: idx + 1,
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
    setIsUploadPanelOpen(false);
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

  if (legalDoc && legalMode === 'page') {
    return (
      <LegalDocumentView
        activeDoc={legalDoc}
        onChangeDoc={changeLegalDoc}
        onClose={closeLegal}
        mode="page"
      />
    );
  }

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-ink">
        <div className="flex flex-col items-center space-y-3 text-center">
          <StudySageLogo variant="app" size="lg" />
          <p className="text-xs text-ink-muted">Checking your session...</p>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <>
        <HomePage
          isAuthenticated={false}
          onSignIn={() => void handleGoogleSignIn()}
          isSigningIn={isSigningIn}
          authError={authError}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          feedbackList={feedbackList}
          onSubmitFeedback={handleSubmitFeedback}
          onOpenLegal={(doc) => openLegal(doc, 'page')}
        />
        {legalDoc && (
          <LegalDocumentView
            activeDoc={legalDoc}
            onChangeDoc={changeLegalDoc}
            onClose={closeLegal}
            mode="modal"
          />
        )}
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenUpload={handleOpenUploadInAsk}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        user={authUser}
        onSignOut={() => void handleSignOut()}
      />

      <main className="flex-1">
        {(storageWarning || syncWarning) && (
          <div className="mx-auto max-w-[1360px] px-4 pt-3 sm:px-6 lg:px-8">
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span className="leading-relaxed">
                  {storageWarning ?? syncWarning}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-600/30 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-white dark:bg-amber-900/50 dark:text-amber-100 dark:hover:bg-amber-900/80"
                >
                  <Download className="h-3 w-3" aria-hidden="true" />
                  Export backup
                </button>
                <button
                  type="button"
                  aria-label="Dismiss warning"
                  onClick={() => {
                    setStorageWarning(null);
                    setSyncWarning(null);
                  }}
                  className="rounded-md p-1 text-amber-700 hover:bg-amber-200/50 dark:text-amber-300 dark:hover:bg-amber-900/60"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}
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
            onOpenNotes={handleOpenUploadInAsk}
            theme={theme}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            feedbackList={feedbackList}
            onSubmitFeedback={handleSubmitFeedback}
            onOpenLegal={(doc) => openLegal(doc, 'modal')}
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
            onOpenUpload={handleOpenUploadInAsk}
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
            isUploadPanelOpen={isUploadPanelOpen}
            onToggleUploadPanel={() => setIsUploadPanelOpen((prev) => !prev)}
            uploadPanel={
              <NotesView
                embedded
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
                onStorageWarning={handleStorageWarning}
                onMindMapSaved={handleMindMapSaved}
                remoteMindMaps={mindMaps}
              />
            }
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
            onGoToNotes={handleOpenUploadInAsk}
            onStorageWarning={handleStorageWarning}
            memoryCardCount={memoryCards.length}
            memoryCardsPanel={
              <MemoryCardsView
                embedded
                cards={memoryCards}
                documents={documents}
                onCreateCard={handleCreateMemoryCard}
                onCreateCardsBulk={handleCreateMemoryCardsBulk}
                onUpdateCard={handleUpdateMemoryCard}
                onToggleStar={handleToggleMemoryStar}
                onDeleteCard={handleDeleteMemoryCard}
                onRecordActivity={recordStudyActivity}
                onStorageWarning={handleStorageWarning}
              />
            }
          />
        )}

        {activeTab === 'groups' && (
          <GroupsView
            user={authUser}
            accessToken={driveAccessToken}
            onRequestGoogleAccess={handleRequestDriveAccess}
            onTokenExpired={handleDriveTokenExpired}
            groups={groups}
            documents={documents}
            onCreateGroup={handleCreateGroup}
            onUpdateGroup={handleUpdateGroup}
            onDeleteGroup={handleDeleteGroup}
            onImportSharePack={handleImportSharePack}
          />
        )}

        {activeTab === 'workspace' && (
          <WorkspaceView
            accessToken={driveAccessToken}
            onRequestGoogleAccess={handleRequestDriveAccess}
            onTokenExpired={handleDriveTokenExpired}
            groups={groups}
            onAddDocument={handleAddDocument}
          />
        )}
        </Suspense>
        </ErrorBoundary>
      </main>

      {activeTab !== 'home' && (
        <footer className="border-t border-line bg-surface">
          <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-ink-muted sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-center gap-3">
              <span>StudySage · Free &amp; open-source stack · MIT License</span>
              {syncStatus !== 'idle' && (
                <span
                  className={`inline-flex items-center gap-1.5 ${
                    syncStatus === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : syncStatus === 'offline' || syncStatus === 'needs-reconnect'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-spruce'
                  }`}
                  title={
                    driveQuota?.limitBytes
                      ? `Google Drive storage: ${formatBytes(driveQuota.usageBytes)} / ${formatBytes(driveQuota.limitBytes)}`
                      : syncMessage || undefined
                  }
                >
                  {(syncStatus === 'connecting' || syncStatus === 'syncing') && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  )}
                  {syncStatus === 'synced' && (
                    <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {(syncStatus === 'offline' || syncStatus === 'needs-reconnect') && (
                    <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {syncStatus === 'error' && (
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {syncMessage ||
                      (syncStatus === 'synced' ? 'Synced to your Google Drive' : 'Syncing...')}
                  </span>
                  {driveQuota?.limitBytes && syncStatus === 'synced' && (
                    <span className="text-ink-muted">
                      · {formatBytes(driveQuota.usageBytes)} / {formatBytes(driveQuota.limitBytes)} Drive
                    </span>
                  )}
                  {syncStatus === 'needs-reconnect' && (
                    <button
                      type="button"
                      onClick={() => {
                        void handleRequestDriveAccess().catch((err: unknown) => {
                          setSyncWarning(
                            err instanceof Error
                              ? err.message
                              : 'Could not reconnect Google Drive right now.',
                          );
                        });
                      }}
                      className="ml-1 font-semibold underline decoration-amber-600/60 underline-offset-2 hover:text-amber-900 dark:hover:text-amber-200"
                    >
                      Reconnect
                    </button>
                  )}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => openLegal('privacy', 'modal')}
                className="transition-colors hover:text-ink"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => openLegal('terms', 'modal')}
                className="transition-colors hover:text-ink"
              >
                Terms of Service
              </button>
              <span className="tabular-nums">
                {documents.length} documents · {chunkIndex.length} active passages
              </span>
            </div>
          </div>
        </footer>
      )}

      {legalDoc && (
        <LegalDocumentView
          activeDoc={legalDoc}
          onChangeDoc={changeLegalDoc}
          onClose={closeLegal}
          mode="modal"
        />
      )}
    </div>
  );
}
