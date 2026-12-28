import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Cloud,
  Copy,
  Download,
  FilePlus2,
  Globe,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { extractPdfPages } from '../lib/pdfExtract';
import {
  buildDocumentSummary,
  buildStudyGuideQuestions,
  chunkDocument,
  DAILY_UPLOAD_LIMIT,
  extractKeyTerms,
  formatRelativeDate,
  validateWorkspaceBackup,
} from '../lib/rag';
import {
  buildCornellNotes,
  estimateReadingMinutes,
  formatCornellMarkdown,
} from '../lib/studyTools';
import { OnlineSourcesPanel } from './OnlineSourcesPanel';
import type { DailyUsage, DocumentPage, StudyDocument } from '../types';

interface NotesViewProps {
  documents: StudyDocument[];
  usage: DailyUsage;
  unlimited?: boolean;
  accessToken: string | null;
  onRequestDriveAccess: () => Promise<string | null>;
  onTokenExpired: () => void;
  onAddDocument: (
    title: string,
    filename: string,
    format: 'pdf' | 'md' | 'txt',
    textOrPages: string | DocumentPage[],
  ) => string | null;
  onToggleDocument: (docId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onRenameDocument: (docId: string, newTitle: string) => void;
  onAskQuestion: (question: string) => void;
  onResetSamples: () => void;
  onExportBackup: () => void;
  onImportBackup: (documents: StudyDocument[], minRelevance?: number) => void;
  onDeleteAllData: () => void;
}

export function NotesView({
  documents,
  usage,
  unlimited = false,
  accessToken,
  onRequestDriveAccess,
  onTokenExpired,
  onAddDocument,
  onToggleDocument,
  onDeleteDocument,
  onRenameDocument,
  onAskQuestion,
  onResetSamples,
  onExportBackup,
  onImportBackup,
  onDeleteAllData,
}: NotesViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [addMode, setAddMode] = useState<'local' | 'drive' | 'url'>('local');

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [isExtractingPdf, setIsExtractingPdf] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [chunkQuery, setChunkQuery] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [inspectedDocId, setInspectedDocId] = useState<string>(documents[0]?.id ?? '');
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [inspectorTab, setInspectorTab] = useState<'chunks' | 'summary'>('chunks');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const inspectedDoc =
    documents.find((d) => d.id === inspectedDocId) ?? documents[0] ?? null;

  const inspectedChunks = useMemo(
    () => (inspectedDoc ? chunkDocument(inspectedDoc) : []),
    [inspectedDoc],
  );

  const filteredChunks = useMemo(() => {
    const q = chunkQuery.trim().toLowerCase();
    if (!q) return inspectedChunks;
    return inspectedChunks.filter(
      (chunk) =>
        chunk.text.toLowerCase().includes(q) || `page ${chunk.pageNumber}`.includes(q),
    );
  }, [inspectedChunks, chunkQuery]);

  const keyTerms = useMemo(
    () => (inspectedDoc ? extractKeyTerms(inspectedDoc, 10) : []),
    [inspectedDoc],
  );

  const docSummary = useMemo(
    () => (inspectedDoc ? buildDocumentSummary(inspectedDoc, 4) : []),
    [inspectedDoc],
  );

  const studyQuestions = useMemo(
    () => (inspectedDoc ? buildStudyGuideQuestions(inspectedDoc, 4) : []),
    [inspectedDoc],
  );

  const cornellNotes = useMemo(
    () => (inspectedDoc ? buildCornellNotes(inspectedDoc, 5) : null),
    [inspectedDoc],
  );

  const handleCopyCornell = async () => {
    if (!inspectedDoc || !cornellNotes) return;
    try {
      await navigator.clipboard.writeText(formatCornellMarkdown(inspectedDoc.title, cornellNotes));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormSuccess('');
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle) {
      setFormError('Give your note a clear title.');
      return;
    }
    if (trimmedContent.length < 30) {
      setFormError('Paste at least a sentence or two (30+ characters) so StudySage can index it.');
      return;
    }
    const safeFilename = `${trimmedTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'notes'}.md`;

    const err = onAddDocument(trimmedTitle, safeFilename, 'md', trimmedContent);
    if (err) {
      setFormError(err);
      return;
    }
    setFormError('');
    setTitle('');
    setContent('');
    setFormSuccess(`Indexed "${trimmedTitle}" and added it to your active notes.`);
  };

  const processUploadedFile = async (file: File) => {
    setFormError('');
    setFormSuccess('');
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.pdf')) {
      setIsExtractingPdf(true);
      try {
        const result = await extractPdfPages(file);
        const docTitle = file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ');
        const err = onAddDocument(docTitle, file.name, 'pdf', result.pages);
        if (err) {
          setFormError(err);
          return;
        }
        setFormSuccess(
          result.truncated
            ? `Extracted first ${result.pages.length} of ${result.totalPagesInFile} pages from "${file.name}".`
            : `Extracted and indexed ${result.pages.length} ${result.pages.length === 1 ? 'page' : 'pages'} from "${file.name}".`,
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Could not read that PDF file.';
        setFormError(msg);
      } finally {
        setIsExtractingPdf(false);
      }
      return;
    }

    if (!lower.endsWith('.txt') && !lower.endsWith('.md')) {
      setFormError('Supported upload formats are .pdf, .txt, and .md.');
      return;
    }

    const raw = await file.text();
    if (raw.trim().length < 20) {
      setFormError(`"${file.name}" appears empty. No document was indexed.`);
      return;
    }

    const docTitle = file.name.replace(/\.(txt|md)$/i, '').replace(/[-_]+/g, ' ');
    const format: 'md' | 'txt' = lower.endsWith('.md') ? 'md' : 'txt';
    const err = onAddDocument(docTitle, file.name, format, raw);
    if (err) {
      setFormError(err);
      return;
    }
    setFormSuccess(`Uploaded and indexed "${file.name}".`);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processUploadedFile(file);
  };

  const handleDropFile = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processUploadedFile(file);
  };

  const handleCopySummary = async () => {
    if (!inspectedDoc) return;
    const lines = [
      `## Study Summary: ${inspectedDoc.title}`,
      '',
      ...docSummary.map((item) => `- ${item.text} (p. ${item.pageNumber})`),
      '',
      `Key terms: ${keyTerms.map((t) => `${t.term} (${t.count})`).join(', ')}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      // ignore clipboard errors in restricted frames
    }
  };

  const handleImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormError('');
    setFormSuccess('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const checked = validateWorkspaceBackup(parsed);
      if (!checked.ok) {
        setFormError(checked.error);
        return;
      }
      onImportBackup(checked.documents, checked.minRelevance);
      setFormSuccess(`Imported ${checked.documents.length} documents from backup.`);
    } catch {
      setFormError('Selected file is not a valid StudySage JSON backup.');
    }
  };

  return (
    <div className="mx-auto max-w-[1360px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Notes &amp; passage index
          </h1>
          <p className="mt-1 max-w-2xl text-[15px] text-ink-secondary">
            Upload real text-based PDFs, Markdown, or plain text files right in the browser, or
            paste excerpts separated by <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-xs">---</code> for page breaks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-mono text-xs text-ink-muted tabular-nums">
            {unlimited
              ? `${usage.uploads} uploaded · Unlimited (local Ollama)`
              : `${usage.uploads} / ${DAILY_UPLOAD_LIMIT} uploads today`}
          </span>
          <button
            type="button"
            onClick={onExportBackup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export JSON</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            onChange={(e) => void handleImportChange(e)}
            className="sr-only"
            aria-label="Import workspace JSON backup"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={onResetSamples}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset samples</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* Left: Upload + Online Sources + Paste form */}
        <section className="rounded-xl border border-line bg-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">Add notes</h2>
            <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1" role="tablist" aria-label="Note import source">
              <button
                type="button"
                role="tab"
                aria-selected={addMode === 'local'}
                onClick={() => {
                  setAddMode('local');
                  setFormError('');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  addMode === 'local'
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>File / Paste</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={addMode === 'drive'}
                onClick={() => {
                  setAddMode('drive');
                  setFormError('');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  addMode === 'drive'
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Google Drive</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={addMode === 'url'}
                onClick={() => {
                  setAddMode('url');
                  setFormError('');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  addMode === 'url'
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Online URL</span>
              </button>
            </div>
          </div>

          {addMode === 'local' ? (
            <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-ink-muted">
                  Text-based PDFs, Markdown, or plain text files
                </span>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md"
                    onChange={(e) => void handleFileChange(e)}
                    className="sr-only"
                    aria-label="Upload PDF, text, or markdown note file"
                  />
                  <button
                    type="button"
                    disabled={isExtractingPdf}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-spruce-border bg-spruce-soft px-3 py-1.5 text-xs font-medium text-spruce hover:bg-spruce hover:text-white disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isExtractingPdf ? 'Reading PDF...' : 'Choose .pdf / .md / .txt'}</span>
                  </button>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isDragging) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => void handleDropFile(e)}
                className={`mt-3 rounded-lg border border-dashed px-4 py-3.5 text-center text-xs transition-colors ${
                  isDragging
                    ? 'border-spruce bg-spruce-soft text-spruce'
                    : 'border-line-strong bg-surface-subtle/60 text-ink-muted'
                }`}
              >
                {isExtractingPdf
                  ? 'Extracting text from PDF...'
                  : 'Drag and drop a .pdf, .md, or .txt file here (up to 10 MB / 60 pages). Scanned image-only PDFs are rejected honestly.'}
              </div>

              <form onSubmit={handlePasteSubmit} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="note-title" className="mb-1.5 block text-xs font-medium text-ink">
                    Document title
                  </label>
                  <input
                    id="note-title"
                    type="text"
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="e.g. HTTP Caching & CDNs"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                  />
                </div>

                <div>
                  <label htmlFor="note-body" className="mb-1.5 block text-xs font-medium text-ink">
                    Note content (use <span className="font-mono">---</span> on its own line for page breaks)
                  </label>
                  <textarea
                    id="note-body"
                    rows={7}
                    value={content}
                    onChange={(e) => {
                      setContent(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="Paste your study notes here. Sentences are split into overlapping chunks with preserved page numbers."
                    className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2.5 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-lg bg-spruce px-4 py-2 text-sm font-medium text-white hover:bg-spruce-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce focus-visible:ring-offset-2"
                >
                  <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                  <span>Index note</span>
                </button>
              </form>
            </>
          ) : (
            <OnlineSourcesPanel
              mode={addMode}
              accessToken={accessToken}
              onRequestDriveAccess={onRequestDriveAccess}
              onTokenExpired={onTokenExpired}
              onAddDocument={onAddDocument}
              onSuccess={(msg) => {
                setFormSuccess(msg);
                if (msg) setFormError('');
              }}
              onError={(msg) => {
                setFormError(msg);
                if (msg) setFormSuccess('');
              }}
            />
          )}

          {formError && (
            <p role="alert" className="mt-4 text-xs font-medium text-red-700 dark:text-red-300">
              {formError}
            </p>
          )}
          {formSuccess && (
            <p role="status" className="mt-4 text-xs font-medium text-emerald-800 dark:text-emerald-300">
              {formSuccess}
            </p>
          )}

          {/* Data lifecycle / deletion */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-xs">
            <span className="text-ink-muted">Local data lifecycle</span>
            {confirmClearAll ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAllData();
                    setConfirmClearAll(false);
                    setFormSuccess('Deleted all local notes, history, and feedback.');
                  }}
                  className="rounded-md bg-red-700 px-2.5 py-1 font-medium text-white hover:bg-red-800"
                >
                  Confirm delete all
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-md border border-line px-2.5 py-1 font-medium text-ink-secondary hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="font-medium text-red-700 underline underline-offset-4 hover:text-red-800 dark:text-red-300 dark:hover:text-red-200"
              >
                Delete all local data
              </button>
            )}
          </div>
        </section>

        {/* Right: Library + Chunk & Summary Inspector */}
        <section className="space-y-6">
          <div className="rounded-xl border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <h2 className="text-base font-semibold text-ink">Indexed documents</h2>
              <span className="font-mono text-xs text-ink-muted tabular-nums">
                {documents.length} total
              </span>
            </div>

            {documents.length === 0 ? (
              <p className="p-6 text-sm text-ink-muted">No documents indexed yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs font-medium text-ink-muted">
                      <th className="py-2.5 pl-5 pr-2">Active</th>
                      <th className="px-2 py-2.5">Title</th>
                      <th className="px-2 py-2.5 text-right">Pages</th>
                      <th className="px-2 py-2.5 text-right">Chunks</th>
                      <th className="px-2 py-2.5 text-right">Added</th>
                      <th className="py-2.5 pl-2 pr-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {documents.map((doc) => {
                      const isInspected = inspectedDoc?.id === doc.id;
                      return (
                        <tr
                          key={doc.id}
                          className={`transition-colors ${
                            isInspected ? 'bg-spruce-soft/45' : 'hover:bg-surface-subtle/60'
                          }`}
                        >
                          <td className="py-3 pl-5 pr-2">
                            <input
                              type="checkbox"
                              checked={doc.enabled}
                              onChange={() => onToggleDocument(doc.id)}
                              aria-label={`Include ${doc.title} in retrieval`}
                              className="h-4 w-4 cursor-pointer rounded border-line-strong accent-spruce"
                            />
                          </td>
                          <td className="px-2 py-3">
                            {editingDocId === doc.id ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  onRenameDocument(doc.id, editingTitle);
                                  setEditingDocId(null);
                                }}
                                className="flex items-center gap-1.5"
                              >
                                <input
                                  type="text"
                                  value={editingTitle}
                                  autoFocus
                                  maxLength={120}
                                  onChange={(e) => setEditingTitle(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') setEditingDocId(null);
                                  }}
                                  aria-label="New document title"
                                  className="w-44 rounded border border-spruce bg-surface px-2 py-0.5 text-sm text-ink focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  aria-label="Save title"
                                  className="rounded p-1 text-emerald-700 hover:bg-surface-subtle dark:text-emerald-300"
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Cancel rename"
                                  onClick={() => setEditingDocId(null)}
                                  className="rounded p-1 text-ink-muted hover:bg-surface-subtle"
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setInspectedDocId(doc.id)}
                                className="block max-w-[260px] truncate text-left font-medium text-ink hover:text-spruce"
                              >
                                {doc.title}
                              </button>
                            )}
                            <span className="font-mono text-[11px] text-ink-muted">
                              {doc.filename}
                            </span>
                          </td>
                          <td className="px-2 py-3 text-right font-mono text-xs text-ink-secondary tabular-nums">
                            {doc.pages.length}
                          </td>
                          <td className="px-2 py-3 text-right font-mono text-xs text-ink-secondary tabular-nums">
                            {doc.chunkCount}
                          </td>
                          <td className="px-2 py-3 text-right text-xs text-ink-muted tabular-nums">
                            {formatRelativeDate(doc.uploadedAt)}
                          </td>
                          <td className="py-3 pl-2 pr-5 text-right">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDocId(doc.id);
                                  setEditingTitle(doc.title);
                                }}
                                aria-label={`Rename ${doc.title}`}
                                className="rounded p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteDocument(doc.id)}
                                aria-label={`Delete ${doc.title}`}
                                className="rounded p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-red-700 dark:hover:text-red-300"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {inspectedDoc && (
            <div className="animate-fade-up rounded-xl border border-line bg-surface p-5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-ink">
                    {inspectedDoc.title}
                  </h3>
                  <p className="font-mono text-xs text-ink-muted tabular-nums">
                    {inspectedChunks.length} passages · {inspectedDoc.wordCount} words · ~
                    {estimateReadingMinutes(inspectedDoc.wordCount)} min read
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1">
                  <button
                    type="button"
                    onClick={() => setInspectorTab('chunks')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                      inspectorTab === 'chunks'
                        ? 'bg-surface text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Chunks
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorTab('summary')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                      inspectorTab === 'summary'
                        ? 'bg-surface text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Study guide
                  </button>
                </div>
              </div>

              {inspectorTab === 'chunks' ? (
                <div className="mt-4 space-y-3">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={chunkQuery}
                      onChange={(e) => setChunkQuery(e.target.value)}
                      placeholder="Filter passages or page number..."
                      aria-label="Filter indexed passages"
                      className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                    />
                  </div>
                  <div className="max-h-[340px] space-y-3 overflow-y-auto pr-1">
                    {filteredChunks.length === 0 ? (
                      <p className="rounded-lg border border-line bg-surface-subtle/60 p-4 text-center text-xs text-ink-muted">
                        No passages match &ldquo;{chunkQuery}&rdquo;.
                      </p>
                    ) : (
                      filteredChunks.map((chunk) => (
                        <div
                          key={chunk.id}
                          className="rounded-lg border border-line bg-surface-subtle/60 p-3.5"
                        >
                          <div className="flex items-center justify-between text-xs text-ink-muted tabular-nums">
                            <span className="font-mono font-medium text-ink">
                              Chunk {chunk.chunkIndex + 1}
                            </span>
                            <span className="font-mono">page {chunk.pageNumber}</span>
                          </div>
                          <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                            {chunk.text}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-4 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold text-ink">Cornell study sheet</h4>
                      <p className="text-[11px] text-ink-muted">
                        Cues on the left trigger recall; page-cited notes sit on the right.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyCornell()}
                      className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
                    >
                      {copiedSummary ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                          <span>Copied Cornell .md</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Copy Cornell .md</span>
                        </>
                      )}
                    </button>
                  </div>

                  {cornellNotes && (
                    <div className="overflow-hidden rounded-lg border border-line">
                      <div className="grid grid-cols-1 divide-y divide-line md:grid-cols-[185px_1fr] md:divide-x md:divide-y-0">
                        <div className="bg-surface-subtle/50 p-3.5">
                          <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                            Cues &amp; terms
                          </p>
                          <div className="mt-2.5 space-y-2">
                            {cornellNotes.cues.map((cue) => (
                              <button
                                key={cue.term}
                                type="button"
                                onClick={() => onAskQuestion(cue.prompt)}
                                title="Click to ask about this term in Ask"
                                className="flex w-full items-center justify-between gap-2 rounded-md border border-transparent bg-surface/70 px-2.5 py-1.5 text-left text-xs font-medium text-ink transition-colors hover:border-spruce-border hover:bg-spruce-soft hover:text-spruce"
                              >
                                <span className="truncate">{cue.term}</span>
                                <span className="shrink-0 font-mono text-[10px] text-ink-muted tabular-nums">
                                  p.{cue.pageNumber}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="p-3.5">
                          <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                            Core notes
                          </p>
                          <ul className="mt-2.5 space-y-2.5">
                            {docSummary.map((item, idx) => (
                              <li
                                key={idx}
                                className="flex items-start justify-between gap-3 border-b border-line/60 pb-2.5 text-sm leading-relaxed text-ink-secondary last:border-b-0 last:pb-0"
                              >
                                <span>{item.text}</span>
                                <span className="shrink-0 font-mono text-[11px] text-ink-muted tabular-nums">
                                  p. {item.pageNumber}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {cornellNotes.summary && (
                        <div className="border-t border-line bg-spruce-soft/45 px-3.5 py-3">
                          <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-spruce">
                            Synthesis summary
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                            {cornellNotes.summary}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {keyTerms.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-ink">Top recurring terms</h4>
                      <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary tabular-nums">
                        {keyTerms.map((t, i) => (
                          <React.Fragment key={t.term}>
                            {i > 0 && <span aria-hidden="true"> · </span>}
                            <span className="font-medium text-ink">{t.term}</span>{' '}
                            <span className="font-mono text-ink-muted">({t.count})</span>
                          </React.Fragment>
                        ))}
                      </p>
                    </div>
                  )}

                  {studyQuestions.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-ink">Practice exam questions</h4>
                      <p className="mt-1 text-xs text-ink-muted">
                        Click any question to answer it directly in Ask with cited passages.
                      </p>
                      <div className="mt-2.5 space-y-2">
                        {studyQuestions.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => onAskQuestion(q)}
                            className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left text-sm text-ink transition-colors hover:border-spruce-border hover:bg-spruce-soft"
                          >
                            <span>{q}</span>
                            <ArrowUpRight className="h-4 w-4 shrink-0 text-spruce" aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
