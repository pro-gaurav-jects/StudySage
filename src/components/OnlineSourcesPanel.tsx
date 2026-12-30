import React, { useCallback, useEffect, useState } from 'react';
import {
  Cloud,
  FileText,
  Globe,
  Link2,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { extractOfficePages, detectOfficeFormat } from '../lib/officeExtract';
import { extractPdfPages } from '../lib/pdfExtract';
import {
  buildDriveFilesQuery,
  formatDriveMimeLabel,
  formatWithSectionBreaks,
  isDriveExportableDoc,
  type DriveFileItem,
} from '../lib/onlineImport';
import type { DocumentFormat, DocumentPage } from '../types';

interface OnlineSourcesPanelProps {
  mode: 'drive' | 'url';
  accessToken: string | null;
  onRequestDriveAccess: () => Promise<string | null>;
  onTokenExpired: () => void;
  onAddDocument: (
    title: string,
    filename: string,
    format: DocumentFormat,
    textOrPages: string | DocumentPage[],
  ) => string | null;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = window.atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function formatDriveDate(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function OnlineSourcesPanel({
  mode,
  accessToken,
  onRequestDriveAccess,
  onTokenExpired,
  onAddDocument,
  onSuccess,
  onError,
}: OnlineSourcesPanelProps) {
  const [driveQuery, setDriveQuery] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [driveNotice, setDriveNotice] = useState<string | null>(null);
  const [importingFileId, setImportingFileId] = useState<string | null>(null);
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);

  const [sourceUrl, setSourceUrl] = useState('');
  const [isImportingUrl, setIsImportingUrl] = useState(false);

  const fetchDriveFiles = useCallback(
    async (token: string, query: string) => {
      setIsLoadingDrive(true);
      setDriveNotice(null);
      try {
        const q = encodeURIComponent(buildDriveFilesQuery(query));
        const fields = encodeURIComponent('files(id,name,mimeType,modifiedTime,size)');
        const endpoint = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&pageSize=20&orderBy=modifiedTime desc&supportsAllDrives=true&includeItemsFromAllDrives=true`;
        const res = await fetch(endpoint, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          onTokenExpired();
          setDriveFiles([]);
          setDriveNotice('Your Google Drive session expired. Reconnect below to browse files.');
          return;
        }
        if (!res.ok) {
          setDriveNotice('Could not load files from Google Drive. Try refreshing in a moment.');
          return;
        }
        const data = (await res.json()) as { files?: DriveFileItem[] };
        setDriveFiles(Array.isArray(data.files) ? data.files : []);
      } catch {
        setDriveNotice('Network error while contacting Google Drive.');
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [onTokenExpired],
  );

  useEffect(() => {
    if (mode === 'drive' && accessToken) {
      void fetchDriveFiles(accessToken, '');
    }
  }, [mode, accessToken, fetchDriveFiles]);

  const handleConnectDrive = async () => {
    onError('');
    setDriveNotice(null);
    setIsConnectingDrive(true);
    try {
      const token = await onRequestDriveAccess();
      if (!token) {
        setDriveNotice('Google Drive permission was not granted.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to connect Google Drive.';
      onError(msg);
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleImportDriveFile = async (file: DriveFileItem) => {
    if (!accessToken) {
      onTokenExpired();
      return;
    }
    onError('');
    onSuccess('');
    setImportingFileId(file.id);

    try {
      const isExportDoc = isDriveExportableDoc(file.mimeType);
      const url = isExportDoc
        ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=text/plain`
        : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`;

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (res.status === 401) {
        onTokenExpired();
        setDriveNotice('Your Google Drive session expired. Reconnect to import this file.');
        return;
      }
      if (!res.ok) {
        onError(`Could not download "${file.name}" from Google Drive (HTTP ${res.status}).`);
        return;
      }

      if (file.mimeType === 'application/pdf') {
        const blob = await res.blob();
        const pdfFilename = file.name.toLowerCase().endsWith('.pdf') ? file.name : `${file.name}.pdf`;
        const pdfFile = new File([blob], pdfFilename, { type: 'application/pdf' });
        const extracted = await extractPdfPages(pdfFile);
        const cleanTitle = file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ');
        const err = onAddDocument(cleanTitle, pdfFilename, 'pdf', extracted.pages);
        if (err) {
          onError(err);
          return;
        }
        onSuccess(
          `Imported ${extracted.pages.length} ${extracted.pages.length === 1 ? 'page' : 'pages'} from Google Drive ("${file.name}").`,
        );
        return;
      }

      const officeFormat = detectOfficeFormat(file.name);
      if (officeFormat) {
        const blob = await res.blob();
        const officeFile = new File([blob], file.name, { type: file.mimeType });
        const extracted = await extractOfficePages(officeFile);
        const cleanTitle = file.name.replace(/\.(docx?|pptx)$/i, '').replace(/[-_]+/g, ' ');
        const err = onAddDocument(cleanTitle, file.name, extracted.format, extracted.pages);
        if (err) {
          onError(err);
          return;
        }
        onSuccess(
          `Imported ${extracted.pages.length} ${extracted.pages.length === 1 ? 'page' : 'pages'} from Google Drive ("${file.name}").`,
        );
        return;
      }

      const rawText = await res.text();
      const formatted = formatWithSectionBreaks(rawText);
      if (formatted.trim().length < 20) {
        onError(`"${file.name}" has too little text to index.`);
        return;
      }

      const isMd = file.name.toLowerCase().endsWith('.md') || file.mimeType === 'text/markdown';
      const cleanTitle = file.name.replace(/\.(md|txt)$/i, '').replace(/[-_]+/g, ' ');
      const safeFilename =
        file.name.toLowerCase().endsWith('.md') || file.name.toLowerCase().endsWith('.txt')
          ? file.name
          : `${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'drive-note'}.txt`;

      const err = onAddDocument(cleanTitle, safeFilename, isMd ? 'md' : 'txt', formatted);
      if (err) {
        onError(err);
        return;
      }
      onSuccess(`Imported "${file.name}" from Google Drive.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : `Failed to import "${file.name}".`;
      onError(msg);
    } finally {
      setImportingFileId(null);
    }
  };

  const handleImportUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    onSuccess('');
    const trimmed = sourceUrl.trim();
    if (!trimmed) {
      onError('Paste a public web article, Wikipedia, arXiv, GitHub, or YouTube URL.');
      return;
    }

    setIsImportingUrl(true);
    try {
      const res = await fetch('/api/import-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        kind?: 'pdf' | 'text';
        title?: string;
        filename?: string;
        format?: 'md' | 'txt';
        text?: string;
        base64?: string;
      };

      if (!res.ok) {
        onError(payload.error ?? 'Could not import notes from that URL.');
        return;
      }

      if (payload.kind === 'pdf' && payload.base64) {
        const bytes = base64ToUint8Array(payload.base64);
        const filename = payload.filename ?? 'online-paper.pdf';
        const pdfFile = new File([bytes], filename, { type: 'application/pdf' });
        const extracted = await extractPdfPages(pdfFile);
        const err = onAddDocument(
          payload.title ?? filename.replace(/\.pdf$/i, ''),
          filename,
          'pdf',
          extracted.pages,
        );
        if (err) {
          onError(err);
          return;
        }
        setSourceUrl('');
        onSuccess(
          `Imported ${extracted.pages.length} ${extracted.pages.length === 1 ? 'page' : 'pages'} from "${payload.title ?? filename}".`,
        );
        return;
      }

      if (payload.kind === 'text' && payload.text) {
        const title = payload.title ?? 'Online Study Notes';
        const filename = payload.filename ?? 'online-notes.md';
        const format = payload.format === 'md' ? 'md' : 'txt';
        const err = onAddDocument(title, filename, format, payload.text);
        if (err) {
          onError(err);
          return;
        }
        setSourceUrl('');
        onSuccess(`Imported "${title}" from online source.`);
        return;
      }

      onError('Could not extract readable study text from that URL.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error while importing that URL.';
      onError(msg);
    } finally {
      setIsImportingUrl(false);
    }
  };

  if (mode === 'drive') {
    return (
      <div className="mt-4 space-y-4">
        {!accessToken ? (
          <div className="rounded-lg border border-line bg-surface-subtle/60 p-5 text-center">
            <Cloud className="mx-auto h-7 w-7 text-spruce" aria-hidden="true" />
            <h3 className="mt-2.5 text-sm font-semibold text-ink">Connect Google Drive</h3>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-ink-muted">
              {driveNotice ??
                'Browse your Google Docs, Slides, PDFs, Markdown, and text notes directly. Access stays in memory for this session only.'}
            </p>
            <button
              type="button"
              disabled={isConnectingDrive}
              onClick={() => void handleConnectDrive()}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-spruce px-4 py-2 text-xs font-medium text-white hover:bg-spruce-hover disabled:opacity-60"
            >
              {isConnectingDrive ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isConnectingDrive ? 'Connecting...' : 'Browse Google Drive files'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void fetchDriveFiles(accessToken, driveQuery);
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={driveQuery}
                  onChange={(e) => setDriveQuery(e.target.value)}
                  placeholder="Search Docs, Slides, PDFs, .md..."
                  aria-label="Search Google Drive files"
                  className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                />
              </div>
              <button
                type="submit"
                disabled={isLoadingDrive}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingDrive ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Search</span>
              </button>
            </form>

            {driveNotice && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                {driveNotice}
              </p>
            )}

            {isLoadingDrive ? (
              <div className="space-y-2" aria-label="Loading Google Drive files">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-12 animate-pulse rounded-lg border border-line bg-surface-subtle/60"
                  />
                ))}
              </div>
            ) : driveFiles.length === 0 ? (
              <div className="rounded-lg border border-line bg-surface-subtle/60 p-5 text-center text-xs text-ink-muted">
                No matching Google Docs, Slides, PDFs, or Markdown/text files found in your Google
                Drive.
              </div>
            ) : (
              <ul className="max-h-[290px] divide-y divide-line overflow-y-auto rounded-lg border border-line">
                {driveFiles.map((file) => {
                  const isImporting = importingFileId === file.id;
                  return (
                    <li
                      key={file.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-surface-subtle/50"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink">{file.name}</p>
                        <p className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-ink-muted">
                          <span>{formatDriveMimeLabel(file.mimeType)}</span>
                          {file.modifiedTime && <span>· {formatDriveDate(file.modifiedTime)}</span>}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={importingFileId !== null}
                        onClick={() => void handleImportDriveFile(file)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-spruce-border bg-spruce-soft px-2.5 py-1 text-xs font-medium text-spruce hover:bg-spruce hover:text-white disabled:opacity-50"
                      >
                        {isImporting ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <FileText className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{isImporting ? 'Importing...' : 'Import'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleImportUrlSubmit(e)} className="mt-4 space-y-4">
      <div>
        <label htmlFor="online-source-url" className="mb-1.5 block text-xs font-medium text-ink">
          Online source URL
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Link2
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              id="online-source-url"
              type="url"
              value={sourceUrl}
              onChange={(e) => {
                setSourceUrl(e.target.value);
                onError('');
              }}
              placeholder="https://en.wikipedia.org/wiki/... or arxiv.org/abs/..."
              className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
            />
          </div>
          <button
            type="submit"
            disabled={isImportingUrl}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-spruce px-4 py-2 text-sm font-medium text-white hover:bg-spruce-hover disabled:opacity-60"
          >
            {isImportingUrl ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Globe className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isImportingUrl ? 'Importing...' : 'Fetch & index'}</span>
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-line bg-surface-subtle/60 p-3.5 text-xs text-ink-secondary">
        <p className="font-medium text-ink">Supported online study sources</p>
        <ul className="mt-1.5 grid grid-cols-1 gap-1 text-[11px] text-ink-muted sm:grid-cols-2">
          <li>· Wikipedia &amp; web articles</li>
          <li>· arXiv research papers (.pdf / abs)</li>
          <li>· GitHub &amp; Gist Markdown files</li>
          <li>· Public Google Docs &amp; Slides links</li>
          <li>· Direct public PDF / .md / .txt URLs</li>
          <li>· YouTube videos (public captions)</li>
        </ul>
      </div>
    </form>
  );
}
