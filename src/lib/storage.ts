export type StorageWriteResult = { ok: true } | { ok: false; reason: string; key: string };

export function safeLocalStorageSet(key: string, value: string): StorageWriteResult {
  try {
    window.localStorage.setItem(key, value);
    return { ok: true };
  } catch (err: unknown) {
    const isQuota =
      (err instanceof DOMException &&
        (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')) ||
      (typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: unknown }).code === 22);
    return {
      ok: false,
      key,
      reason: isQuota
        ? 'Browser storage is full. Older or large notes cannot be cached locally on this device.'
        : 'Browser storage is unavailable or blocked in this window.',
    };
  }
}
