import type {
  AnswerRecord,
  AppFeedback,
  DailyUsage,
  MemoryCard,
  ProviderId,
  QuizCard,
  StudyDocument,
  StudyGroup,
} from '../types';
import { mergeGroups } from './groups';
import type { MindMapData } from './mindMap';

export const APP_DATA_FILE_NAME = 'studysage-workspace-v1.json';

export type DriveSyncState =
  | 'idle'
  | 'needs-reconnect'
  | 'connecting'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error';

export interface DriveQuotaInfo {
  usageBytes: number;
  limitBytes: number | null;
}

export interface DriveWorkspaceBundle {
  schemaVersion: 1;
  updatedAt: string;
  theme: 'light' | 'dark';
  selectedProvider: ProviderId;
  minRelevance: number;
  usage: DailyUsage;
  activityLog: Record<string, number>;
  documents: StudyDocument[];
  history: AnswerRecord[];
  memoryCards: MemoryCard[];
  customCards: QuizCard[];
  feedback: AppFeedback[];
  mindMaps: Record<string, MindMapData>;
  groups?: StudyGroup[];
}

export interface DriveFileMeta {
  id: string;
  modifiedTime?: string;
  size?: number;
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Your Google Drive session expired. Reconnect to resume syncing.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return idx === 0 ? `${Math.round(val)} ${units[idx]}` : `${val.toFixed(val >= 10 ? 0 : 1)} ${units[idx]}`;
}

export function stripAnswerEmbeddings(history: AnswerRecord[]): AnswerRecord[] {
  return history.map((item) => ({
    ...item,
    citations: (item.citations ?? []).map((c) => ({
      ...c,
      embedding: [],
    })),
  }));
}

function coerceProvider(value: unknown): ProviderId {
  return value === 'ollama' ? 'ollama' : 'extractive';
}

export function buildDriveBundle(input: Omit<DriveWorkspaceBundle, 'schemaVersion' | 'updatedAt'>): DriveWorkspaceBundle {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    theme: input.theme === 'dark' ? 'dark' : 'light',
    selectedProvider: coerceProvider(input.selectedProvider),
    minRelevance: Number.isFinite(input.minRelevance) ? Math.min(1, Math.max(0, input.minRelevance)) : 0.16,
    usage: input.usage,
    activityLog: input.activityLog,
    documents: input.documents,
    history: stripAnswerEmbeddings(input.history),
    memoryCards: input.memoryCards,
    customCards: input.customCards,
    feedback: input.feedback,
    mindMaps: input.mindMaps,
    groups: input.groups ?? [],
  };
}

export function mergeDriveBundles(
  local: DriveWorkspaceBundle,
  remote: DriveWorkspaceBundle,
): DriveWorkspaceBundle {
  const remoteDocIds = new Set(remote.documents.map((d) => d.id));
  const localOnlyDocs = local.documents.filter((d) => !d.isSample && !remoteDocIds.has(d.id));
  const documents = [...localOnlyDocs, ...remote.documents].sort((a, b) =>
    b.uploadedAt.localeCompare(a.uploadedAt),
  );

  const remoteHistoryIds = new Set(remote.history.map((h) => h.id));
  const localOnlyHistory = local.history.filter(
    (h) => !remoteHistoryIds.has(h.id) && !h.id.startsWith('ans-sample-'),
  );
  const history = stripAnswerEmbeddings([...localOnlyHistory, ...remote.history]).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  const remoteMemIds = new Set(remote.memoryCards.map((c) => c.id));
  const localOnlyMem = local.memoryCards.filter(
    (c) => !remoteMemIds.has(c.id) && !c.id.startsWith('mc-sample-'),
  );
  const memoryCards = [...localOnlyMem, ...remote.memoryCards].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  const remoteQuizIds = new Set(remote.customCards.map((c) => c.id));
  const localOnlyQuiz = local.customCards.filter((c) => !remoteQuizIds.has(c.id));
  const customCards = [...localOnlyQuiz, ...remote.customCards];

  const remoteFbIds = new Set(remote.feedback.map((f) => f.id));
  const localOnlyFb = local.feedback.filter((f) => !remoteFbIds.has(f.id));
  const feedback = [...localOnlyFb, ...remote.feedback].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  const activityLog: Record<string, number> = { ...remote.activityLog };
  for (const [date, secs] of Object.entries(local.activityLog)) {
    if (typeof secs === 'number' && Number.isFinite(secs) && secs > 0) {
      activityLog[date] = Math.max(activityLog[date] ?? 0, secs);
    }
  }

  const mindMaps: Record<string, MindMapData> = {
    ...local.mindMaps,
    ...remote.mindMaps,
  };

  const today = new Date().toISOString().slice(0, 10);
  const usage: DailyUsage = {
    date: today,
    uploads: Math.max(
      local.usage?.date === today ? local.usage.uploads : 0,
      remote.usage?.date === today ? remote.usage.uploads : 0,
    ),
    questions: Math.max(
      local.usage?.date === today ? local.usage.questions : 0,
      remote.usage?.date === today ? remote.usage.questions : 0,
    ),
  };

  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    theme: remote.theme,
    selectedProvider: coerceProvider(remote.selectedProvider),
    minRelevance: remote.minRelevance,
    usage,
    activityLog,
    documents,
    history,
    memoryCards,
    customCards,
    feedback,
    mindMaps,
    groups: mergeGroups(local.groups ?? [], remote.groups ?? []),
  };
}

export function isValidDriveBundle(value: unknown): value is DriveWorkspaceBundle {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<DriveWorkspaceBundle>;
  return (
    v.schemaVersion === 1 &&
    Array.isArray(v.documents) &&
    Array.isArray(v.history) &&
    Array.isArray(v.memoryCards)
  );
}

function assertOkOrThrow(res: Response, action: string): void {
  if (res.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!res.ok) {
    throw new Error(`Google Drive ${action} failed (HTTP ${res.status}).`);
  }
}

export async function findAppDataFile(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<DriveFileMeta | null> {
  const q = encodeURIComponent(`name = '${APP_DATA_FILE_NAME}' and trashed = false`);
  const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime,size)&pageSize=5&orderBy=modifiedTime%20desc`;
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  assertOkOrThrow(res, 'search');
  const data = (await res.json()) as { files?: Array<{ id?: string; modifiedTime?: string; size?: string }> };
  const first = data.files?.[0];
  if (!first?.id) return null;
  return {
    id: first.id,
    modifiedTime: first.modifiedTime,
    size: first.size ? Number(first.size) : undefined,
  };
}

export async function downloadAppDataFile(
  accessToken: string,
  fileId: string,
  fetchFn: typeof fetch = fetch,
): Promise<DriveWorkspaceBundle | null> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await fetchFn(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return null;
  assertOkOrThrow(res, 'download');
  const json = (await res.json()) as unknown;
  return isValidDriveBundle(json) ? json : null;
}

export async function uploadAppDataFile(
  accessToken: string,
  bundle: DriveWorkspaceBundle,
  existingFileId: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<DriveFileMeta> {
  const bodyJson = JSON.stringify(bundle);
  if (existingFileId) {
    const url = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=media&fields=id,modifiedTime,size`;
    const res = await fetchFn(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: bodyJson,
    });
    assertOkOrThrow(res, 'update');
    const data = (await res.json()) as { id: string; modifiedTime?: string; size?: string };
    return {
      id: data.id || existingFileId,
      modifiedTime: data.modifiedTime,
      size: data.size ? Number(data.size) : bodyJson.length,
    };
  }

  const boundary = `studysage_${Date.now().toString(36)}`;
  const metadata = {
    name: APP_DATA_FILE_NAME,
    parents: ['appDataFolder'],
    mimeType: 'application/json',
  };
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${bodyJson}\r\n` +
    `--${boundary}--`;

  const url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime,size';
  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });
  assertOkOrThrow(res, 'upload');
  const data = (await res.json()) as { id: string; modifiedTime?: string; size?: string };
  return {
    id: data.id,
    modifiedTime: data.modifiedTime,
    size: data.size ? Number(data.size) : bodyJson.length,
  };
}

export async function deleteAppDataFile(
  accessToken: string,
  fileId: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const res = await fetchFn(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 404) return;
  assertOkOrThrow(res, 'delete');
}

export async function fetchDriveQuota(
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<DriveQuotaInfo | null> {
  try {
    const res = await fetchFn('https://www.googleapis.com/drive/v3/about?fields=storageQuota(usage,limit)', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { storageQuota?: { usage?: string; limit?: string } };
    const usageBytes = data.storageQuota?.usage ? Number(data.storageQuota.usage) : 0;
    const limitBytes = data.storageQuota?.limit ? Number(data.storageQuota.limit) : null;
    if (!Number.isFinite(usageBytes)) return null;
    return {
      usageBytes,
      limitBytes: limitBytes !== null && Number.isFinite(limitBytes) && limitBytes > 0 ? limitBytes : null,
    };
  } catch {
    return null;
  }
}

export interface DriveSyncCallbacks {
  onStatusChange: (status: DriveSyncState, message?: string) => void;
  onQuota: (quota: DriveQuotaInfo | null) => void;
  onTokenExpired: () => void;
  onRemoteBundle: (bundle: DriveWorkspaceBundle) => void;
}

export class DriveSyncController {
  private accessToken: string;
  private fileId: string | null = null;
  private lastSyncedFingerprint = '';
  private saveTimer: number | null = null;
  private disposed = false;
  private readonly callbacks: DriveSyncCallbacks;

  constructor(accessToken: string, callbacks: DriveSyncCallbacks) {
    this.accessToken = accessToken;
    this.callbacks = callbacks;
  }

  private fingerprint(bundle: DriveWorkspaceBundle): string {
    const { updatedAt: _u, ...rest } = bundle;
    void _u;
    return JSON.stringify(rest);
  }

  async connect(localBundle: DriveWorkspaceBundle): Promise<void> {
    this.callbacks.onStatusChange('connecting', 'Checking your Google Drive...');
    try {
      const [meta, quota] = await Promise.all([
        findAppDataFile(this.accessToken),
        fetchDriveQuota(this.accessToken),
      ]);
      if (this.disposed) return;
      this.callbacks.onQuota(quota);

      if (!meta) {
        this.callbacks.onStatusChange('syncing', 'Saving to your Google Drive...');
        const created = await uploadAppDataFile(this.accessToken, localBundle, null);
        if (this.disposed) return;
        this.fileId = created.id;
        this.lastSyncedFingerprint = this.fingerprint(localBundle);
        this.callbacks.onStatusChange(
          'synced',
          `Synced to your Google Drive (${formatBytes(created.size ?? JSON.stringify(localBundle).length)})`,
        );
        return;
      }

      this.fileId = meta.id;
      const remote = await downloadAppDataFile(this.accessToken, meta.id);
      if (this.disposed) return;

      if (!remote) {
        const updated = await uploadAppDataFile(this.accessToken, localBundle, meta.id);
        if (this.disposed) return;
        this.lastSyncedFingerprint = this.fingerprint(localBundle);
        this.callbacks.onStatusChange(
          'synced',
          `Synced to your Google Drive (${formatBytes(updated.size ?? JSON.stringify(localBundle).length)})`,
        );
        return;
      }

      const merged = mergeDriveBundles(localBundle, remote);
      const remoteFp = this.fingerprint(remote);
      const mergedFp = this.fingerprint(merged);
      this.callbacks.onRemoteBundle(merged);
      this.lastSyncedFingerprint = mergedFp;

      if (mergedFp !== remoteFp) {
        this.callbacks.onStatusChange('syncing', 'Merging offline notes into Google Drive...');
        const updated = await uploadAppDataFile(this.accessToken, merged, meta.id);
        if (this.disposed) return;
        this.callbacks.onStatusChange(
          'synced',
          `Synced to your Google Drive (${formatBytes(updated.size ?? JSON.stringify(merged).length)})`,
        );
      } else {
        this.callbacks.onStatusChange(
          'synced',
          `Synced to your Google Drive (${formatBytes(meta.size ?? JSON.stringify(remote).length)})`,
        );
      }
    } catch (err) {
      if (this.disposed) return;
      if (err instanceof DriveAuthExpiredError) {
        this.callbacks.onStatusChange('needs-reconnect', 'Reconnect Google Drive to sync');
        this.callbacks.onTokenExpired();
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('failed to fetch')) {
        this.callbacks.onStatusChange('offline', 'Offline — saved on this device.');
      } else {
        this.callbacks.onStatusChange('error', 'Could not reach Google Drive — saved locally.');
      }
    }
  }

  scheduleSave(bundle: DriveWorkspaceBundle, delayMs = 2000): void {
    const fp = this.fingerprint(bundle);
    if (fp === this.lastSyncedFingerprint) return;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      if (this.disposed) return;
      void this.flushSave(bundle);
    }, delayMs);
  }

  async flushSave(bundle: DriveWorkspaceBundle): Promise<void> {
    if (this.disposed) return;
    const fp = this.fingerprint(bundle);
    if (fp === this.lastSyncedFingerprint) return;
    this.callbacks.onStatusChange('syncing', 'Saving to your Google Drive...');
    try {
      const res = await uploadAppDataFile(this.accessToken, bundle, this.fileId);
      if (this.disposed) return;
      this.fileId = res.id;
      this.lastSyncedFingerprint = fp;
      this.callbacks.onStatusChange(
        'synced',
        `Synced to your Google Drive (${formatBytes(res.size ?? JSON.stringify(bundle).length)})`,
      );
    } catch (err) {
      if (this.disposed) return;
      if (err instanceof DriveAuthExpiredError) {
        this.callbacks.onStatusChange('needs-reconnect', 'Reconnect Google Drive to sync');
        this.callbacks.onTokenExpired();
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('network') || msg.toLowerCase().includes('failed to fetch')) {
        this.callbacks.onStatusChange('offline', 'Offline — saved on this device.');
      } else {
        this.callbacks.onStatusChange('error', 'Could not save to Google Drive — saved locally.');
      }
    }
  }

  async deleteCloudFile(): Promise<boolean> {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      let targetId = this.fileId;
      if (!targetId) {
        const meta = await findAppDataFile(this.accessToken);
        targetId = meta?.id ?? null;
      }
      if (targetId) {
        await deleteAppDataFile(this.accessToken, targetId);
      }
      this.fileId = null;
      this.lastSyncedFingerprint = '';
      this.callbacks.onStatusChange('synced', 'Google Drive app backup deleted');
      return true;
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        this.callbacks.onStatusChange('needs-reconnect', 'Reconnect Google Drive to delete cloud backup');
        this.callbacks.onTokenExpired();
        return false;
      }
      this.callbacks.onStatusChange('error', 'Could not delete Google Drive backup.');
      return false;
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }
}
