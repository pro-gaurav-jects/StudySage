import { useEffect, useMemo, useRef, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AskView } from './components/AskView';
import { ArchitectureView } from './components/ArchitectureView';
import { NotesView } from './components/NotesView';
import { PracticeView } from './components/PracticeView';
import { TopBar, type NavTab } from './components/TopBar';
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
import type {
  AnswerRecord,
  AppFeedback,
  DailyUsage,
  DocumentPage,
  EvalCase,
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
  customEvals: 'studysage.customEvals.v1',
  theme: 'studysage.theme.v1',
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
    loadJson<StudyDocument[]>(STORAGE_KEYS.docs, SAMPLE_DOCUMENTS),
  );
  const [history, setHistory] = useState<AnswerRecord[]>(() =>
    loadJson<AnswerRecord[]>(STORAGE_KEYS.history, buildInitialHistory()),
  );
  const [feedbackList, setFeedbackList] = useState<AppFeedback[]>(() =>
    loadJson<AppFeedback[]>(STORAGE_KEYS.feedback, []),
  );
  const [usage, setUsage] = useState<DailyUsage>(() => {
    const saved = loadJson<DailyUsage>(STORAGE_KEYS.usage, {
      date: todayKey(),
      uploads: 2,
      questions: 1,
    });
    return saved.date === todayKey()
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
  const [customEvalCases, setCustomEvalCases] = useState<EvalCase[]>(() =>
    loadJson<EvalCase[]>(STORAGE_KEYS.customEvals, []),
  );
  const [isAsking, setIsAsking] = useState(false);
  const [streamingState, setStreamingState] = useState<{
    question: string;
    text: string;
    provider: ProviderId;
  } | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const [askError, setAskError] = useState<{ message: string; question: string } | null>(null);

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
      window.localStorage.setItem(STORAGE_KEYS.customEvals, JSON.stringify(customEvalCases));
    } catch {
      // ignore
    }
  }, [customEvalCases]);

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
    const unlimited = isUnlimitedForProvider(selectedProvider);
    if (!unlimited && usage.uploads >= DAILY_UPLOAD_LIMIT) {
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
    setUsage((prev) => ({ ...prev, uploads: prev.uploads + 1 }));
    setQuizCards([]);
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

  const handleAsk = async (question: string, overrideProvider?: ProviderId) => {
    const providerToUse = overrideProvider ?? selectedProvider;
    const unlimited = isUnlimitedForProvider(providerToUse);

    if (!unlimited && usage.questions >= DAILY_QUESTION_LIMIT) {
      setAskError({
        message: `Daily question limit reached (${DAILY_QUESTION_LIMIT}/${DAILY_QUESTION_LIMIT}). Reset samples, switch to local Ollama, or return tomorrow.`,
        question,
      });
      return;
    }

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
        setUsage((prev) => ({ ...prev, questions: prev.questions + 1 }));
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
              setUsage((prev) => ({ ...prev, questions: prev.questions + 1 }));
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
          setUsage((prev) => ({ ...prev, questions: prev.questions + 1 }));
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
      setUsage((prev) => ({ ...prev, questions: prev.questions + 1 }));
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

  const handleAddCustomEval = (evalCase: EvalCase) => {
    setCustomEvalCases((prev) => [...prev, evalCase]);
  };

  const handleDeleteCustomEval = (id: string) => {
    setCustomEvalCases((prev) => prev.filter((c) => c.id !== id));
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

  const handleAskFromStudyGuide = (question: string) => {
    setActiveTab('ask');
    void handleAsk(question);
  };

  const handleGenerateQuiz = () => {
    const cards = generateQuizCards(chunkIndex, 6);
    setQuizCards(cards);
    if (cards.length > 0 && (isUnlimitedForProvider(selectedProvider) || usage.questions < DAILY_QUESTION_LIMIT)) {
      setUsage((prev) => ({ ...prev, questions: prev.questions + 1 }));
    }
  };

  const handleSubmitFeedback = (category: AppFeedback['category'], comment: string) => {
    const entry: AppFeedback = {
      id: `fb-${Date.now()}`,
      category,
      comment,
      createdAt: new Date().toISOString(),
    };
    setFeedbackList((prev) => [entry, ...prev]);
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenUpload={() => setActiveTab('notes')}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
      />

      <main className="flex-1">
        <ErrorBoundary onResetSamples={handleResetSamples}>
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
            onGenerateQuiz={handleGenerateQuiz}
            onGoToNotes={() => setActiveTab('notes')}
          />
        )}

        {activeTab === 'notes' && (
          <NotesView
            documents={documents}
            usage={usage}
            unlimited={isUnlimitedForProvider(selectedProvider)}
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

        {activeTab === 'architecture' && (
          <ArchitectureView
            chunks={chunkIndex}
            minRelevance={minRelevance}
            onChangeMinRelevance={setMinRelevance}
            customEvalCases={customEvalCases}
            onAddCustomEval={handleAddCustomEval}
            onDeleteCustomEval={handleDeleteCustomEval}
            feedbackList={feedbackList}
            onSubmitFeedback={handleSubmitFeedback}
          />
        )}
        </ErrorBoundary>
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-ink-muted sm:px-6 lg:px-8">
          <span>StudySage · Free &amp; open-source stack · MIT License</span>
          <span className="tabular-nums">
            {documents.length} documents · {chunkIndex.length} active passages
          </span>
        </div>
      </footer>
    </div>
  );
}
