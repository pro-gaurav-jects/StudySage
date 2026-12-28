import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, MessageSquare, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { SAMPLE_DOCUMENTS } from '../data/sampleNotes';
import { runEvaluationSuite } from '../lib/evalSuite';
import { formatDuration, formatRelativeDate, retrievePassages } from '../lib/rag';
import type { AppFeedback, EvalCase, PassageChunk, ServerMetricsSnapshot } from '../types';

interface ArchitectureViewProps {
  chunks: PassageChunk[];
  minRelevance: number;
  onChangeMinRelevance: (value: number) => void;
  customEvalCases: EvalCase[];
  onAddCustomEval: (evalCase: EvalCase) => void;
  onDeleteCustomEval: (id: string) => void;
  feedbackList: AppFeedback[];
  onSubmitFeedback: (category: AppFeedback['category'], comment: string) => void;
}

const PIPELINE_STEPS = [
  {
    index: '01',
    title: 'Extract',
    detail: 'Real per-page PDF parsing in the browser (pdfjs-dist) and pypdf on Python. Scanned PDFs with no text layer are rejected honestly.',
  },
  {
    index: '02',
    title: 'Chunk',
    detail: 'Pages split on sentence boundaries with overlap while preserving exact page numbers so every citation can name its page.',
  },
  {
    index: '03',
    title: 'Embed',
    detail: 'Offline hashed bag-of-words and character n-grams by default; zero downloads, deterministic vectors on every machine.',
  },
  {
    index: '04',
    title: 'Retrieve',
    detail: 'Scores every passage with 0.6 × cosine + 0.4 × BM25 so exact keywords and word forms reinforce each other.',
  },
  {
    index: '05',
    title: 'Answer',
    detail: 'With Gemini or Groq, prompts hold only retrieved passages with retry/backoff. Without one, sentences are quoted directly.',
  },
  {
    index: '06',
    title: 'Check',
    detail: 'Missing citation markers trigger an ungrounded warning. Zero passages above MIN_RELEVANCE returns a refusal with no citations.',
  },
];

const HARDENED_ITEMS = [
  { label: 'Real PDF parsing & scanned detection', status: 'Built · browser pdfjs-dist' },
  { label: 'Retrieval evaluation suite', status: 'Built · 8 golden checks below' },
  { label: 'Rate limiting & request-id logs', status: 'Built · sliding window + JSON logs' },
  { label: 'Prometheus /api/metrics endpoint', status: 'Built · live server counters' },
  { label: 'Export, import & delete local data', status: 'Built · Notes tab backup JSON' },
  { label: 'Auth email reset & HttpOnly CSRF', status: 'Needed before public multi-user hosting' },
];

export function ArchitectureView({
  chunks,
  minRelevance,
  onChangeMinRelevance,
  customEvalCases,
  onAddCustomEval,
  onDeleteCustomEval,
  feedbackList,
  onSubmitFeedback,
}: ArchitectureViewProps) {
  const [probeQuery, setProbeQuery] = useState(
    'Where do the light-dependent reactions happen?',
  );
  const [newEvalQuestion, setNewEvalQuestion] = useState('');
  const [newEvalExpectation, setNewEvalExpectation] = useState<'refusal' | 'page'>('refusal');
  const [newEvalPage, setNewEvalPage] = useState(1);
  const [newEvalDoc, setNewEvalDoc] = useState(SAMPLE_DOCUMENTS[0].id);
  const [newEvalKeyword, setNewEvalKeyword] = useState('');
  const [evalError, setEvalError] = useState('');
  const [category, setCategory] = useState<AppFeedback['category']>('answer-quality');
  const [comment, setComment] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [serverMetrics, setServerMetrics] = useState<ServerMetricsSnapshot | null>(null);
  const [metricsError, setMetricsError] = useState(false);

  const probeResults = useMemo(
    () => retrievePassages(probeQuery, chunks, 4, minRelevance),
    [probeQuery, chunks, minRelevance],
  );

  const evalReport = useMemo(
    () => runEvaluationSuite(SAMPLE_DOCUMENTS, minRelevance, customEvalCases),
    [minRelevance, customEvalCases],
  );

  const handleAddEval = (e: React.FormEvent) => {
    e.preventDefault();
    const q = newEvalQuestion.trim();
    if (q.length < 6) {
      setEvalError('Enter a test question (at least 6 characters).');
      return;
    }
    onAddCustomEval({
      id: `custom-${Date.now()}`,
      question: q,
      expectedDocId: newEvalExpectation === 'refusal' ? null : newEvalDoc,
      expectedPage: newEvalExpectation === 'refusal' ? null : Math.max(1, newEvalPage),
      expectedKeyword: newEvalExpectation === 'refusal' ? null : newEvalKeyword.trim() || null,
      description: 'Custom evaluation case',
      isCustom: true,
    });
    setNewEvalQuestion('');
    setNewEvalKeyword('');
    setEvalError('');
  };

  const handleExportEval = () => {
    const blob = new Blob([JSON.stringify(evalReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `studysage-eval-report-${minRelevance.toFixed(2)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const loadMetrics = () => {
    setMetricsError(false);
    fetch('/api/metrics?format=json')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('bad status'))))
      .then((data: ServerMetricsSnapshot) => setServerMetrics(data))
      .catch(() => setMetricsError(true));
  };

  useEffect(() => {
    loadMetrics();
  }, []);

  const handleFeedback = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = comment.trim();
    if (!trimmed) {
      setFeedbackError('Write a brief comment before submitting.');
      return;
    }
    onSubmitFeedback(category, trimmed);
    setComment('');
    setFeedbackError('');
    setFeedbackSent(true);
  };

  return (
    <div className="mx-auto max-w-[1360px] space-y-10 px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
          Architecture, evaluation &amp; reliability
        </h1>
        <p className="mt-1 max-w-2xl text-[15px] text-ink-secondary">
          Tune the relevance cutoff below and watch the golden evaluation suite re-score accuracy,
          ranking, and refusal behavior in real time.
        </p>
      </div>

      {/* 6-step pipeline */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PIPELINE_STEPS.map((step) => (
          <div key={step.index} className="rounded-xl border border-line bg-surface p-5">
            <span className="font-mono text-xs text-spruce tabular-nums">{step.index}</span>
            <h2 className="mt-1 font-display text-lg font-medium text-ink">{step.title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">{step.detail}</p>
          </div>
        ))}
      </section>

      {/* Interactive threshold playground */}
      <section className="rounded-xl border border-line bg-surface p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl flex-1">
            <h2 className="text-base font-semibold text-ink">Live relevance threshold tuner</h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Changes made here immediately affect answers in Ask and the benchmark below.
            </p>
            <label htmlFor="probe-query" className="mt-4 block text-xs font-medium text-ink">
              Test query
            </label>
            <input
              id="probe-query"
              type="text"
              value={probeQuery}
              onChange={(e) => setProbeQuery(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
            />
          </div>

          <div className="w-full max-w-xs">
            <div className="flex items-center justify-between text-xs font-medium text-ink tabular-nums">
              <label htmlFor="relevance-slider">MIN_RELEVANCE cutoff</label>
              <span className="font-mono text-spruce">{minRelevance.toFixed(2)}</span>
            </div>
            <input
              id="relevance-slider"
              type="range"
              min={0.05}
              max={0.75}
              step={0.01}
              value={minRelevance}
              onChange={(e) => onChangeMinRelevance(Number(e.target.value))}
              className="mt-2 w-full cursor-pointer accent-spruce"
            />
            <div className="mt-1 flex justify-between font-mono text-[11px] text-ink-muted tabular-nums">
              <span>0.05 (permissive)</span>
              <span>0.75 (strict)</span>
            </div>
          </div>
        </div>

        <div className="mt-6 overflow-x-auto border-t border-line pt-4">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs font-medium text-ink-muted">
                <th className="py-2 pr-4">Passage</th>
                <th className="px-3 py-2">Page</th>
                <th className="px-3 py-2 text-right">Cosine (0.6)</th>
                <th className="px-3 py-2 text-right">BM25 (0.4)</th>
                <th className="px-3 py-2 text-right">Combined</th>
                <th className="py-2 pl-3 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {probeResults.allScored.map((p) => {
                const passes = p.score >= minRelevance;
                return (
                  <tr key={p.id}>
                    <td className="max-w-[420px] truncate py-2.5 pr-4 text-ink-secondary">
                      <span className="font-medium text-ink">{p.docTitle}:</span> {p.text}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-ink-muted tabular-nums">
                      p. {p.pageNumber}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs text-ink-secondary tabular-nums">
                      {p.cosine.toFixed(3)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs text-ink-secondary tabular-nums">
                      {p.bm25.toFixed(3)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs font-medium text-ink tabular-nums">
                      {p.score.toFixed(3)}
                    </td>
                    <td className="py-2.5 pl-3 text-right text-xs font-medium">
                      <span className={passes ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-800 dark:text-red-300'}>
                        {passes ? 'Cite' : 'Drop'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {probeResults.allScored.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-sm text-ink-muted">
                    Enter a query or enable documents to inspect live retrieval scores.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Automated Retrieval Evaluation Benchmark */}
      <section className="rounded-xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-line pb-4">
          <div>
            <h2 className="text-base font-semibold text-ink">Golden retrieval evaluation suite</h2>
            <p className="mt-0.5 text-sm text-ink-secondary">
              Runs {evalReport.totalCount} benchmark queries against the sample notes whenever the
              relevance cutoff moves.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
            <span className="text-ink-secondary">
              Pass rate:{' '}
              <strong className="font-mono text-ink">
                {evalReport.passCount}/{evalReport.totalCount}
              </strong>
            </span>
            <span className="text-ink-secondary">
              MRR: <strong className="font-mono text-ink">{evalReport.mrr.toFixed(2)}</strong>
            </span>
            <span className="text-ink-secondary">
              Refusal accuracy:{' '}
              <strong className="font-mono text-ink">
                {Math.round(evalReport.refusalAccuracy * 100)}%
              </strong>
            </span>
            <button
              type="button"
              onClick={handleExportEval}
              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>Export JSON</span>
            </button>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs font-medium text-ink-muted">
                <th className="py-2 pr-3">Result</th>
                <th className="px-3 py-2">Query</th>
                <th className="px-3 py-2">Expected</th>
                <th className="px-3 py-2 text-right">Top score</th>
                <th className="py-2 pl-3 text-right">Status</th>
                <th className="w-8 py-2 pl-2" aria-label="Row actions" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {evalReport.results.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3">
                    {r.passed ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Pass
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-800 dark:text-red-300">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Fail
                      </span>
                    )}
                  </td>
                  <td className="max-w-[380px] truncate px-3 py-2.5 text-ink">{r.question}</td>
                  <td className="px-3 py-2.5 font-mono text-xs text-ink-muted tabular-nums">
                    {r.expectedDocId === null
                      ? 'Refusal (0 citations)'
                      : `p. ${r.expectedPage}${r.expectedKeyword ? ` · ${r.expectedKeyword}` : ''}`}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-xs text-ink-secondary tabular-nums">
                    {r.topScore.toFixed(3)}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-xs text-ink-secondary whitespace-nowrap">
                    {r.actualStatus === 'refused' ? 'Refused' : `Cited p. ${r.topPage}`}
                  </td>
                  <td className="w-8 py-2.5 pl-2 text-right">
                    {r.isCustom && (
                      <button
                        type="button"
                        onClick={() => onDeleteCustomEval(r.id)}
                        aria-label={`Remove custom check ${r.question}`}
                        className="rounded p-1 text-ink-muted hover:text-red-700 dark:hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Add custom evaluation case */}
        <form
          onSubmit={handleAddEval}
          className="mt-4 flex flex-col gap-3 border-t border-line pt-4 lg:flex-row lg:items-end"
        >
          <div className="min-w-0 flex-1">
            <label htmlFor="custom-eval-q" className="mb-1 block text-xs font-medium text-ink">
              Add custom test case
            </label>
            <input
              id="custom-eval-q"
              type="text"
              value={newEvalQuestion}
              onChange={(e) => {
                setNewEvalQuestion(e.target.value);
                if (evalError) setEvalError('');
              }}
              placeholder="e.g. Who invented the printing press?"
              className="w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
            />
          </div>
          <div>
            <label htmlFor="custom-eval-type" className="mb-1 block text-xs font-medium text-ink">
              Expectation
            </label>
            <select
              id="custom-eval-type"
              value={newEvalExpectation}
              onChange={(e) => setNewEvalExpectation(e.target.value as 'refusal' | 'page')}
              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink focus:border-spruce focus:outline-none"
            >
              <option value="refusal">Expect refusal</option>
              <option value="page">Expect sample page</option>
            </select>
          </div>
          {newEvalExpectation === 'page' && (
            <>
              <div>
                <label htmlFor="custom-eval-doc" className="mb-1 block text-xs font-medium text-ink">
                  Document
                </label>
                <select
                  id="custom-eval-doc"
                  value={newEvalDoc}
                  onChange={(e) => setNewEvalDoc(e.target.value)}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink"
                >
                  {SAMPLE_DOCUMENTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.filename}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-20">
                <label htmlFor="custom-eval-page" className="mb-1 block text-xs font-medium text-ink">
                  Page
                </label>
                <input
                  id="custom-eval-page"
                  type="number"
                  min={1}
                  max={10}
                  value={newEvalPage}
                  onChange={(e) => setNewEvalPage(Number(e.target.value))}
                  className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-sm text-ink tabular-nums"
                />
              </div>
              <div className="w-36">
                <label htmlFor="custom-eval-kw" className="mb-1 block text-xs font-medium text-ink">
                  Keyword (opt.)
                </label>
                <input
                  id="custom-eval-kw"
                  type="text"
                  value={newEvalKeyword}
                  onChange={(e) => setNewEvalKeyword(e.target.value)}
                  placeholder="ATP"
                  className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink"
                />
              </div>
            </>
          )}
          <button
            type="submit"
            className="inline-flex h-[34px] shrink-0 items-center gap-1 rounded-lg bg-spruce px-3.5 text-xs font-medium text-white hover:bg-spruce-hover"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add case</span>
          </button>
        </form>
        {evalError && (
          <p role="alert" className="mt-2 text-xs font-medium text-red-700 dark:text-red-300">
            {evalError}
          </p>
        )}
      </section>

      {/* Bottom split: Service readiness & metrics + In-App Feedback */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div className="space-y-6">
          <section className="rounded-xl border border-line bg-surface p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-ink">Server metrics &amp; guardrails</h2>
              <button
                type="button"
                onClick={loadMetrics}
                className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs font-medium text-ink-secondary hover:text-ink"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              Live counters from <code className="font-mono">/api/metrics</code> (Prometheus text
              format also supported).
            </p>
            {metricsError ? (
              <p className="mt-4 text-sm text-amber-800 dark:text-amber-300">Metrics endpoint currently unreachable.</p>
            ) : serverMetrics ? (
              <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 text-xs sm:grid-cols-3">
                <div>
                  <dt className="text-ink-muted">HTTP requests</dt>
                  <dd className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                    {serverMetrics.requestsTotal}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">LLM calls</dt>
                  <dd className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                    {serverMetrics.askRequestsTotal}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Rate limited</dt>
                  <dd className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                    {serverMetrics.rateLimitedTotal}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Avg latency</dt>
                  <dd className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                    {serverMetrics.avgAskLatencyMs} ms
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Rate limit</dt>
                  <dd className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                    {serverMetrics.rateLimitPerMinute}/min
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-muted">Uptime</dt>
                  <dd className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
                    {formatDuration(serverMetrics.uptimeSeconds)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-4 text-xs text-ink-muted">Loading server metrics...</p>
            )}
          </section>

          <section className="rounded-xl border border-line bg-surface p-6">
            <h2 className="text-base font-semibold text-ink">Production readiness status</h2>
            <ul className="mt-3 divide-y divide-line border-t border-line">
              {HARDENED_ITEMS.map((item) => (
                <li key={item.label} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm">
                  <span className="font-medium text-ink">{item.label}</span>
                  <span className="font-mono text-[11px] text-ink-muted">{item.status}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="self-start rounded-xl border border-line bg-surface p-6">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-spruce" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink">In-app feedback</h2>
          </div>
          <p className="mt-1 text-sm text-ink-secondary">
            Stored locally in this preview rather than sent to a third-party form.
          </p>

          <form onSubmit={handleFeedback} className="mt-4 space-y-3">
            <div>
              <label htmlFor="fb-category" className="mb-1 block text-xs font-medium text-ink">
                Category
              </label>
              <select
                id="fb-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as AppFeedback['category'])}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
              >
                <option value="answer-quality">Answer quality &amp; citations</option>
                <option value="missing-feature">Missing feature</option>
                <option value="bug">Bug report</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="fb-comment" className="mb-1 block text-xs font-medium text-ink">
                Comment
              </label>
              <textarea
                id="fb-comment"
                rows={3}
                value={comment}
                onChange={(e) => {
                  setComment(e.target.value);
                  if (feedbackError) setFeedbackError('');
                  if (feedbackSent) setFeedbackSent(false);
                }}
                placeholder="Share what worked or what felt off..."
                className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
              />
            </div>
            {feedbackError && (
              <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-300">
                {feedbackError}
              </p>
            )}
            {feedbackSent && (
              <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Feedback saved locally.
              </p>
            )}
            <div>
              <button
                type="submit"
                className="rounded-lg bg-spruce px-4 py-2 text-sm font-medium text-white hover:bg-spruce-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
              >
                Save feedback
              </button>
            </div>
          </form>

          {feedbackList.length > 0 && (
            <ul className="mt-5 divide-y divide-line border-t border-line">
              {feedbackList.map((entry) => (
                <li key={entry.id} className="py-3 text-xs">
                  <div className="flex items-center justify-between text-ink-muted">
                    <span className="font-medium text-ink">
                      {entry.category.replace('-', ' ')}
                    </span>
                    <span className="tabular-nums">{formatRelativeDate(entry.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm text-ink-secondary">{entry.comment}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
