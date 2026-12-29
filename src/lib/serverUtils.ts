export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxRequests: number;

  constructor(maxRequests: number, windowMs = 60_000) {
    this.maxRequests = Math.max(1, maxRequests);
    this.windowMs = windowMs;
  }

  check(key: string, now: number = Date.now()): RateLimitDecision {
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? now;
      return {
        allowed: false,
        remaining: 0,
        resetAtMs: oldest + this.windowMs,
      };
    }

    recent.push(now);
    this.hits.set(key, recent);

    // Light periodic sweep so stale IP keys cannot grow unboundedly
    if (this.hits.size > 2000) {
      for (const [k, list] of this.hits.entries()) {
        if (list.every((ts) => ts <= cutoff)) {
          this.hits.delete(k);
        }
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      resetAtMs: now + this.windowMs,
    };
  }
}

export interface DailyQuotaDecision {
  allowed: boolean;
  reason?: 'global' | 'ip';
  globalRemaining: number;
  ipRemaining: number;
}

/**
 * Enforces both a global daily cap across ALL users combined and a per-IP daily cap.
 * Resets automatically on UTC date rollover to keep cloud API usage strictly bounded.
 */
export class DailyQuotaGuard {
  private dayKey = '';
  private globalUsed = 0;
  private readonly perIpUsed = new Map<string, number>();
  private readonly maxGlobalPerDay: number;
  private readonly maxPerIpPerDay: number;

  constructor(maxGlobalPerDay: number, maxPerIpPerDay: number) {
    this.maxGlobalPerDay = Math.max(0, maxGlobalPerDay);
    this.maxPerIpPerDay = Math.max(0, maxPerIpPerDay);
  }

  private ensureDay(now: number): void {
    const today = new Date(now).toISOString().slice(0, 10);
    if (today !== this.dayKey) {
      this.dayKey = today;
      this.globalUsed = 0;
      this.perIpUsed.clear();
    }
  }

  check(ip: string, now: number = Date.now()): DailyQuotaDecision {
    this.ensureDay(now);
    const ipCount = this.perIpUsed.get(ip) ?? 0;

    if (this.globalUsed >= this.maxGlobalPerDay) {
      return {
        allowed: false,
        reason: 'global',
        globalRemaining: 0,
        ipRemaining: Math.max(0, this.maxPerIpPerDay - ipCount),
      };
    }

    if (ipCount >= this.maxPerIpPerDay) {
      return {
        allowed: false,
        reason: 'ip',
        globalRemaining: Math.max(0, this.maxGlobalPerDay - this.globalUsed),
        ipRemaining: 0,
      };
    }

    this.globalUsed += 1;
    this.perIpUsed.set(ip, ipCount + 1);
    if (this.perIpUsed.size > 5000) {
      this.perIpUsed.clear();
    }

    return {
      allowed: true,
      globalRemaining: Math.max(0, this.maxGlobalPerDay - this.globalUsed),
      ipRemaining: Math.max(0, this.maxPerIpPerDay - (ipCount + 1)),
    };
  }
}

export interface ValidatedPassageInput {
  citationIndex: number;
  docTitle: string;
  pageNumber: number;
  text: string;
}

export function validateAskPayload(raw: unknown):
  | { ok: true; question: string; provider: 'ollama'; passages: ValidatedPassageInput[] }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const body = raw as Record<string, unknown>;
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) {
    return { ok: false, error: 'Question is required.' };
  }
  if (question.length > 600) {
    return { ok: false, error: 'Question must be 600 characters or fewer.' };
  }

  const provider = body.provider;
  if (provider !== 'ollama') {
    return { ok: false, error: 'Only local Ollama is supported by the server proxy. Cloud AI APIs are disabled.' };
  }

  if (body.passages !== undefined && !Array.isArray(body.passages)) {
    return { ok: false, error: 'Passages must be an array.' };
  }
  const rawPassages = Array.isArray(body.passages) ? body.passages : [];
  if (rawPassages.length > 8) {
    return { ok: false, error: 'Maximum of 8 passages allowed per request.' };
  }

  const passages: ValidatedPassageInput[] = [];
  for (let i = 0; i < rawPassages.length; i++) {
    const item = rawPassages[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `Passage ${i + 1} is invalid.` };
    }
    const text = typeof item.text === 'string' ? item.text.trim().slice(0, 2000) : '';
    const docTitle = typeof item.docTitle === 'string' ? item.docTitle.trim().slice(0, 160) : 'Untitled';
    const pageNumber = Number.isInteger(item.pageNumber) && (item.pageNumber as number) > 0
      ? (item.pageNumber as number)
      : 1;
    const citationIndex = Number.isInteger(item.citationIndex) && (item.citationIndex as number) > 0
      ? (item.citationIndex as number)
      : i + 1;

    if (!text) {
      return { ok: false, error: `Passage ${i + 1} text cannot be empty.` };
    }
    passages.push({ citationIndex, docTitle, pageNumber, text });
  }

  return { ok: true, question, provider, passages };
}

export function extractCited(answerText: string, maxCitation: number): number[] {
  const found = new Set<number>();
  const regex = /\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(answerText)) !== null) {
    const n = Number(match[1]);
    if (n >= 1 && n <= maxCitation) found.add(n);
  }
  return Array.from(found).sort((a, b) => a - b);
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  attempts = 2,
  baseDelayMs = 250,
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const retryable =
        msg.includes('timeout') ||
        msg.includes('503') ||
        msg.includes('502') ||
        msg.includes('network') ||
        msg.includes('fetch failed');
      if (!retryable || i === attempts - 1) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (i + 1)));
    }
  }
  throw lastError;
}

export type EnhanceMode = 'polish' | 'exam-notes' | 'simplify' | 'custom';

export function validateEnhancePayload(raw: unknown):
  | {
      ok: true;
      title: string;
      content: string;
      mode: EnhanceMode;
      instruction: string;
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const body = raw as Record<string, unknown>;
  const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
  const title = (rawTitle || 'Untitled Notes').slice(0, 160);

  const rawContent = typeof body.content === 'string' ? body.content.trim() : '';
  if (rawContent.length < 20) {
    return {
      ok: false,
      error: 'Provide at least 20 characters of document text to enhance.',
    };
  }
  const content = rawContent.slice(0, 20_000);

  const mode = body.mode;
  if (mode !== 'polish' && mode !== 'exam-notes' && mode !== 'simplify' && mode !== 'custom') {
    return { ok: false, error: 'Unsupported enhancement mode.' };
  }

  const instruction =
    typeof body.instruction === 'string' ? body.instruction.trim().slice(0, 600) : '';
  if (mode === 'custom' && instruction.length < 4) {
    return {
      ok: false,
      error: 'Enter an editing instruction (at least 4 characters) for custom mode.',
    };
  }

  return { ok: true, title, content, mode, instruction };
}

export type MindMapStyle = 'overview' | 'exam-prep' | 'process';

export function validateMindMapPayload(raw: unknown):
  | {
      ok: true;
      title: string;
      content: string;
      style: MindMapStyle;
      focus: string;
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const body = raw as Record<string, unknown>;
  const rawTitle = typeof body.title === 'string' ? body.title.trim() : '';
  const title = (rawTitle || 'Untitled Notes').slice(0, 160);

  const rawContent = typeof body.content === 'string' ? body.content.trim() : '';
  if (rawContent.length < 20) {
    return {
      ok: false,
      error: 'Provide at least 20 characters of document text to build a mind map.',
    };
  }
  const content = rawContent.slice(0, 20_000);

  const rawStyle = body.style ?? 'overview';
  if (rawStyle !== 'overview' && rawStyle !== 'exam-prep' && rawStyle !== 'process') {
    return { ok: false, error: 'Unsupported mind map style.' };
  }

  const focus = typeof body.focus === 'string' ? body.focus.trim().slice(0, 300) : '';
  return { ok: true, title, content, style: rawStyle, focus };
}

export function parseOcrPages(
  ocrText: string,
  expectedPages = 1,
  safeFilename = 'document.pdf',
): Array<{ pageNumber: number; text: string }> {
  if (!ocrText || !ocrText.trim()) {
    return Array.from({ length: Math.max(1, expectedPages) }, (_, i) => ({
      pageNumber: i + 1,
      text: `[Page ${i + 1} · Scanned content from "${safeFilename}"]`,
    }));
  }

  const pageRegex = /---\s*Page\s*(\d+)\s*---/gi;
  const matches = [...ocrText.matchAll(pageRegex)];
  if (matches.length === 0) {
    return [{ pageNumber: 1, text: ocrText.trim() }];
  }

  const pages: Array<{ pageNumber: number; text: string }> = [];
  for (let i = 0; i < matches.length; i++) {
    const pageNum = parseInt(matches[i][1], 10) || i + 1;
    const startIndex = (matches[i].index ?? 0) + matches[i][0].length;
    const endIndex = i + 1 < matches.length ? (matches[i + 1].index ?? ocrText.length) : ocrText.length;
    const pageContent = ocrText.slice(startIndex, endIndex).trim();
    if (pageContent) {
      pages.push({ pageNumber: pageNum, text: pageContent });
    }
  }

  return pages.length > 0 ? pages : [{ pageNumber: 1, text: ocrText.trim() }];
}
