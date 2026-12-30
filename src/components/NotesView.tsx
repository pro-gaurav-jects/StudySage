import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FilePlus2,
  Globe,
  Loader2,
  Network,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { MindMapCanvas } from './MindMapCanvas';
import { buildLocalEnhancedNotes, buildLocalMindMap } from '../lib/localStudyGenerators';
import { safeLocalStorageSet } from '../lib/storage';
import type { MindMapData } from '../lib/mindMap';
import { downloadEnhancedPdf } from '../lib/pdfExport';
import { detectOfficeFormat, extractOfficePages } from '../lib/officeExtract';
import { extractPdfPages } from '../lib/pdfExtract';
import type { EnhanceMode, MindMapStyle } from '../lib/serverUtils';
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
import type { DailyUsage, DocumentFormat, DocumentPage, StudyDocument } from '../types';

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
    format: DocumentFormat,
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
  onStorageWarning?: (message: string) => void;
  onMindMapSaved?: (docId: string, map: MindMapData) => void;
  remoteMindMaps?: Record<string, MindMapData>;
  embedded?: boolean;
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
  onStorageWarning,
  onMindMapSaved,
  remoteMindMaps,
  embedded = false,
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
  const [inspectorTab, setInspectorTab] = useState<'chunks' | 'summary' | 'enhance' | 'mindmap'>('chunks');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const [enhanceMode, setEnhanceMode] = useState<EnhanceMode>('polish');
  const [enhanceInstruction, setEnhanceInstruction] = useState('');
  const [editedTitle, setEditedTitle] = useState('');
  const [editedBody, setEditedBody] = useState('');
  const [enhanceSummary, setEnhanceSummary] = useState('');
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [enhanceError, setEnhanceError] = useState('');
  const [enhanceStatus, setEnhanceStatus] = useState('');
  const [copiedNotePrompt, setCopiedNotePrompt] = useState(false);

  const [mindMapStyle, setMindMapStyle] = useState<MindMapStyle>('overview');
  const [mindMapFocus, setMindMapFocus] = useState('');
  const [mindMapsByDoc, setMindMapsByDoc] = useState<Record<string, MindMapData>>(() => {
    try {
      const raw = localStorage.getItem('studysage_mindmaps_v1');
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, MindMapData>)
        : {};
    } catch {
      return {};
    }
  });
  const [isGeneratingMindMap, setIsGeneratingMindMap] = useState(false);
  const [mindMapError, setMindMapError] = useState('');

  const inspectedDoc =
    documents.find((d) => d.id === inspectedDocId) ?? documents[0] ?? null;

  useEffect(() => {
    const res = safeLocalStorageSet('studysage_mindmaps_v1', JSON.stringify(mindMapsByDoc));
    if (!res.ok) {
      onStorageWarning?.(res.reason);
    }
  }, [mindMapsByDoc, onStorageWarning]);

  useEffect(() => {
    if (!remoteMindMaps || Object.keys(remoteMindMaps).length === 0) return;
    setMindMapsByDoc((prev) => ({ ...prev, ...remoteMindMaps }));
  }, [remoteMindMaps]);

  useEffect(() => {
    if (!inspectedDoc) {
      setEditedTitle('');
      setEditedBody('');
      setEnhanceSummary('');
      return;
    }
    setEditedTitle(inspectedDoc.title);
    setEditedBody(inspectedDoc.pages.map((p) => p.text).join('\n\n'));
    setEnhanceSummary('');
    setEnhanceError('');
    setEnhanceStatus('');
    setMindMapError('');
  }, [inspectedDoc?.id]);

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

  const handleEnhanceLocally = () => {
    if (!inspectedDoc) return;
    const bodyText = editedBody.trim();
    if (bodyText.length < 20) {
      setEnhanceError('Add or keep at least 20 characters of text to format.');
      return;
    }

    setEnhanceError('');
    setEnhanceStatus('');
    setIsEnhancing(true);

    try {
      const local = buildLocalEnhancedNotes(
        editedTitle.trim() || inspectedDoc.title,
        bodyText,
        enhanceMode,
      );
      setEditedTitle(local.enhancedTitle);
      setEnhanceSummary(local.summary);
      setEditedBody(local.editedText);
      setEnhanceStatus(
        'Formatted locally in your browser (zero server or API cost). Review below, then export your PDF.',
      );
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleCopyNotesForExternalAi = async () => {
    if (!inspectedDoc) return;
    const noteTitle = editedTitle.trim() || inspectedDoc.title;
    const bodyText = editedBody.trim() || inspectedDoc.pages.map((p) => p.text).join('\n\n').trim();
    const goal =
      enhanceMode === 'exam-notes'
        ? 'Turn these into high-yield exam revision notes with key terms and concise bullet takeaways.'
        : enhanceMode === 'simplify'
          ? 'Rewrite these notes in clear, plain English for fast study review.'
          : enhanceMode === 'custom' && enhanceInstruction.trim()
            ? enhanceInstruction.trim()
            : 'Polish grammar and organize these notes into clear headings and bullet points.';
    const prompt = `${goal}\n\nTitle: ${noteTitle}\n\n${bodyText.slice(0, 16_000)}`;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedNotePrompt(true);
      setEnhanceStatus('Copied prompt to clipboard. Open Gemini or ChatGPT in your own account to paste it.');
      setTimeout(() => setCopiedNotePrompt(false), 2000);
    } catch {
      setEnhanceError('Clipboard access was blocked by your browser.');
    }
  };

  const handleDownloadEnhancedPdf = async () => {
    if (!editedBody.trim()) {
      setEnhanceError('Nothing to export yet — add or enhance document text first.');
      return;
    }
    setEnhanceError('');
    setIsExportingPdf(true);
    try {
      await downloadEnhancedPdf({
        title: editedTitle.trim() || inspectedDoc?.title || 'Enhanced Study Notes',
        summary: enhanceSummary.trim() || undefined,
        bodyText: editedBody,
      });
      setEnhanceStatus('Downloaded enhanced PDF.');
    } catch {
      setEnhanceError('Could not generate the PDF file in this browser.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleSaveEnhancedAsNote = () => {
    const cleanTitle = (editedTitle.trim() || 'Enhanced Study Notes').slice(0, 120);
    const cleanBody = editedBody.trim();
    if (cleanBody.length < 30) {
      setEnhanceError('Document text must be at least 30 characters to save into your library.');
      return;
    }
    const slug =
      cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'enhanced-notes';
    const err = onAddDocument(cleanTitle, `${slug}-enhanced.md`, 'md', cleanBody);
    if (err) {
      setEnhanceError(err);
      return;
    }
    setEnhanceError('');
    setEnhanceStatus(`Saved "${cleanTitle}" as a new indexed note.`);
  };

  const handleGenerateMindMap = () => {
    if (!inspectedDoc) return;
    const rawContent = inspectedDoc.pages.map((p) => p.text).join('\n\n').trim();
    if (rawContent.length < 20) {
      setMindMapError('This document does not have enough text to map into concepts.');
      return;
    }

    setMindMapError('');
    setIsGeneratingMindMap(true);

    try {
      const localMap = buildLocalMindMap(inspectedDoc.title, rawContent, mindMapStyle);
      setMindMapsByDoc((prev) => ({
        ...prev,
        [inspectedDoc.id]: localMap,
      }));
      onMindMapSaved?.(inspectedDoc.id, localMap);
    } catch {
      setMindMapError('Could not build a local mind map for this note.');
    } finally {
      setIsGeneratingMindMap(false);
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
          result.wasOcrTranscribed
            ? `Extracted and transcribed ${result.pages.length} pages with free browser OCR (Tesseract) from "${file.name}".`
            : result.truncated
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

    const officeFormat = detectOfficeFormat(file.name);
    if (officeFormat) {
      setIsExtractingPdf(true);
      try {
        const result = await extractOfficePages(file);
        const docTitle = file.name.replace(/\.(docx?|pptx)$/i, '').replace(/[-_]+/g, ' ');
        const err = onAddDocument(docTitle, file.name, result.format, result.pages);
        if (err) {
          setFormError(err);
          return;
        }
        const unit = result.format === 'pptx' ? 'slide' : 'page';
        const unitPlural = result.format === 'pptx' ? 'slides' : 'pages';
        setFormSuccess(
          result.truncated
            ? `Extracted first ${result.pages.length} of ${result.totalPagesInFile} ${unitPlural} from "${file.name}".`
            : `Extracted and indexed ${result.pages.length} ${result.pages.length === 1 ? unit : unitPlural} from "${file.name}".`,
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Could not read that Word or PowerPoint file.';
        setFormError(msg);
      } finally {
        setIsExtractingPdf(false);
      }
      return;
    }

    if (!lower.endsWith('.txt') && !lower.endsWith('.md')) {
      setFormError('Supported upload formats are .pdf, .doc, .docx, .pptx, .txt, and .md.');
      return;
    }

    const raw = await file.text();
    if (raw.trim().length < 20) {
      setFormError(`"${file.name}" appears empty. No document was indexed.`);
      return;
    }

    const docTitle = file.name.replace(/\.(txt|md)$/i, '').replace(/[-_]+/g, ' ');
    const format: DocumentFormat = lower.endsWith('.md') ? 'md' : 'txt';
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
    <div className={embedded ? 'space-y-6' : 'mx-auto max-w-[1360px] space-y-8 px-4 py-8 sm:px-6 lg:px-8'}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {embedded ? (
            <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
              Upload &amp; manage notes
            </h2>
          ) : (
            <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
              Notes &amp; passage index
            </h1>
          )}
          <p className="mt-1 max-w-2xl text-sm text-ink-secondary">
            Upload PDF, Word (.doc/.docx), PowerPoint (.pptx), Markdown, or plain text files right
            in the browser, or paste excerpts separated by{' '}
            <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-xs">---</code> for page breaks.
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

      <div
        className={
          embedded
            ? 'grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]'
            : 'grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]'
        }
      >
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
                  PDF, Word (.doc/.docx), PowerPoint (.pptx), Markdown, or text files
                </span>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.pptx,.txt,.md,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    onChange={(e) => void handleFileChange(e)}
                    className="sr-only"
                    aria-label="Upload PDF, Word, PowerPoint, text, or markdown note file"
                  />
                  <button
                    type="button"
                    disabled={isExtractingPdf}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-spruce-border bg-spruce-soft px-3 py-1.5 text-xs font-medium text-spruce hover:bg-spruce hover:text-white disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isExtractingPdf ? 'Reading file...' : 'Choose file'}</span>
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
                  ? 'Extracting text locally in your browser (stays on your device)...'
                  : 'Drag and drop a .pdf, .doc, .docx, .pptx, .md, or .txt file here (up to 25 MB / 150 pages). Scanned PDFs use free browser OCR (first 15 pages).'}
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
            <span className="text-ink-muted">
              {confirmClearAll
                ? 'Delete all local data and your StudySage Google Drive app backup file? This cannot be undone.'
                : 'Local & Google Drive data lifecycle'}
            </span>
            {confirmClearAll ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAllData();
                    setMindMapsByDoc({});
                    try {
                      localStorage.removeItem('studysage_mindmaps_v1');
                    } catch {
                      // ignore
                    }
                    setConfirmClearAll(false);
                    setFormSuccess('Deleted all local data and requested deletion of your Google Drive app backup.');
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
                                  setInspectedDocId(doc.id);
                                  setInspectorTab('mindmap');
                                }}
                                aria-label={`Create mind map for ${doc.title}`}
                                title="Create AI concept mind map"
                                className="rounded p-1.5 text-spruce hover:bg-spruce-soft"
                              >
                                <Network className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setInspectedDocId(doc.id);
                                  setInspectorTab('enhance');
                                }}
                                aria-label={`Format ${doc.title} locally`}
                                title="Format & export PDF locally"
                                className="rounded p-1.5 text-spruce hover:bg-spruce-soft"
                              >
                                <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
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
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-surface-subtle p-1">
                  <button
                    type="button"
                    onClick={() => setInspectorTab('chunks')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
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
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                      inspectorTab === 'summary'
                        ? 'bg-surface text-ink shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Study guide
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorTab('mindmap')}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                      inspectorTab === 'mindmap'
                        ? 'bg-surface text-spruce shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Network className="h-3 w-3" aria-hidden="true" />
                    <span>Mind map</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorTab('enhance')}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                      inspectorTab === 'enhance'
                        ? 'bg-surface text-spruce shadow-sm'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Wand2 className="h-3 w-3" aria-hidden="true" />
                    <span>PDF Editor</span>
                  </button>
                </div>
              </div>

              {inspectorTab === 'mindmap' ? (
                <div className="mt-4 space-y-4">
                  <div className="rounded-lg border border-spruce-border bg-spruce-soft/45 p-3.5">
                    <div>
                      <h4 className="text-xs font-semibold text-ink">
                        Local Concept Mind Map
                      </h4>
                      <p className="text-[11px] text-ink-secondary">
                        Runs 100% in your browser with zero API cost. Turns your notes into a visual concept tree of core ideas and sub-concepts.
                      </p>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                      {(
                        [
                          { id: 'overview', label: 'Concept overview' },
                          { id: 'exam-prep', label: 'Exam revision' },
                          { id: 'process', label: 'Cause & process' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setMindMapStyle(opt.id);
                            if (mindMapError) setMindMapError('');
                          }}
                          className={`rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                            mindMapStyle === opt.id
                              ? 'border-spruce bg-spruce text-white'
                              : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={mindMapFocus}
                        onChange={(e) => {
                          setMindMapFocus(e.target.value);
                          if (mindMapError) setMindMapError('');
                        }}
                        placeholder="Optional note label (stored locally)..."
                        aria-label="Optional mind map focus"
                        maxLength={300}
                        className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                      />
                      <button
                        type="button"
                        onClick={handleGenerateMindMap}
                        disabled={isGeneratingMindMap}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-spruce px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-spruce-hover disabled:opacity-60"
                      >
                        {isGeneratingMindMap ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>Mapping concepts...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {mindMapsByDoc[inspectedDoc.id]
                                ? 'Regenerate Mind Map'
                                : 'Generate Mind Map'}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {mindMapError && (
                    <p
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300"
                    >
                      {mindMapError}
                    </p>
                  )}

                  {mindMapsByDoc[inspectedDoc.id] ? (
                    <MindMapCanvas
                      data={mindMapsByDoc[inspectedDoc.id]}
                      onAskQuestion={onAskQuestion}
                    />
                  ) : (
                    <div className="rounded-xl border border-dashed border-line-strong bg-surface-subtle/40 px-5 py-10 text-center">
                      <Network className="mx-auto h-7 w-7 text-spruce" aria-hidden="true" />
                      <h5 className="mt-2.5 text-sm font-semibold text-ink">
                        No mind map built for this note yet
                      </h5>
                      <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">
                        Click <strong>Generate Mind Map</strong> above to break &ldquo;{inspectedDoc.title}&rdquo; into a visual tree of core pillars and clickable sub-concepts you can zoom, fold, export as PNG/SVG, or query in Ask.
                      </p>
                    </div>
                  )}
                </div>
              ) : inspectorTab === 'enhance' ? (
                <div className="mt-4 space-y-4">
                  <div className="rounded-lg border border-spruce-border bg-spruce-soft/45 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-ink">
                          Local note formatter &amp; PDF editor
                        </h4>
                        <p className="text-[11px] text-ink-secondary">
                          Formats notes 100% in your browser (zero API calls), or copy a prompt to rewrite in your own Gemini or ChatGPT account.
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {(
                        [
                          { id: 'polish', label: 'Polish & structure' },
                          { id: 'exam-notes', label: 'Exam study guide' },
                          { id: 'simplify', label: 'Simplify & clarify' },
                          { id: 'custom', label: 'Custom prompt' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setEnhanceMode(opt.id);
                            if (enhanceError) setEnhanceError('');
                          }}
                          className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            enhanceMode === opt.id
                              ? 'border-spruce bg-spruce text-white'
                              : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={enhanceInstruction}
                        onChange={(e) => {
                          setEnhanceInstruction(e.target.value);
                          if (enhanceError) setEnhanceError('');
                        }}
                        placeholder="Optional instruction when copying prompt to Gemini / ChatGPT..."
                        aria-label="Prompt instruction for personal AI account"
                        maxLength={600}
                        className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                      />
                      <button
                        type="button"
                        onClick={handleEnhanceLocally}
                        disabled={isEnhancing}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-spruce px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-spruce-hover disabled:opacity-60"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Format locally</span>
                      </button>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-spruce-border/60 pt-2.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyNotesForExternalAi()}
                        className="inline-flex items-center gap-1 rounded-md border border-spruce-border bg-surface px-2.5 py-1 text-[11px] font-medium text-spruce hover:bg-spruce hover:text-white"
                      >
                        {copiedNotePrompt ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                        <span>{copiedNotePrompt ? 'Prompt copied' : 'Copy prompt'}</span>
                      </button>
                      <a
                        href="https://gemini.google.com/app"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:border-spruce-border hover:text-spruce"
                      >
                        <span>Open Gemini</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      <a
                        href="https://chatgpt.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:border-spruce-border hover:text-spruce"
                      >
                        <span>Open ChatGPT</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>

                  {enhanceError && (
                    <p
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300"
                    >
                      {enhanceError}
                    </p>
                  )}

                  {enhanceStatus && (
                    <p
                      role="status"
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      {enhanceStatus}
                    </p>
                  )}

                  <div className="space-y-3">
                    <div>
                      <label htmlFor="enhanced-pdf-title" className="mb-1 block text-xs font-medium text-ink">
                        PDF title
                      </label>
                      <input
                        id="enhanced-pdf-title"
                        type="text"
                        value={editedTitle}
                        onChange={(e) => setEditedTitle(e.target.value)}
                        maxLength={160}
                        className="w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium text-ink focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                      />
                    </div>

                    {enhanceSummary && (
                      <div className="rounded-lg border border-line bg-surface-subtle/60 px-3 py-2.5">
                        <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-spruce">
                          AI edit summary
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                          {enhanceSummary}
                        </p>
                      </div>
                    )}

                    <div>
                      <label htmlFor="enhanced-pdf-body" className="mb-1 block text-xs font-medium text-ink">
                        Editable PDF content (supports # headings and - bullet points)
                      </label>
                      <textarea
                        id="enhanced-pdf-body"
                        rows={11}
                        value={editedBody}
                        onChange={(e) => setEditedBody(e.target.value)}
                        className="w-full rounded-lg border border-line bg-surface p-3 font-mono text-xs leading-relaxed text-ink focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleDownloadEnhancedPdf()}
                          disabled={isExportingPdf || !editedBody.trim()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-spruce px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-spruce-hover disabled:opacity-60"
                        >
                          <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isExportingPdf ? 'Building PDF...' : 'Download Enhanced PDF'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveEnhancedAsNote}
                          disabled={!editedBody.trim()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
                        >
                          <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Save as new note</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditedTitle(inspectedDoc.title);
                          setEditedBody(inspectedDoc.pages.map((p) => p.text).join('\n\n'));
                          setEnhanceSummary('');
                          setEnhanceError('');
                          setEnhanceStatus('Restored original document text.');
                        }}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Reset original</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : inspectorTab === 'chunks' ? (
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
