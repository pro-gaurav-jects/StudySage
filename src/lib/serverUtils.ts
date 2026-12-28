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

export interface ValidatedPassageInput {
  citationIndex: number;
  docTitle: string;
  pageNumber: number;
  text: string;
}

export function validateAskPayload(raw: unknown):
  | { ok: true; question: string; provider: 'gemini' | 'groq' | 'ollama'; passages: ValidatedPassageInput[] }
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
  if (provider !== 'gemini' && provider !== 'groq' && provider !== 'ollama') {
    return { ok: false, error: 'Unsupported server provider requested.' };
  }

  if (!Array.isArray(body.passages) || body.passages.length === 0) {
    return { ok: false, error: 'At least one retrieved passage is required.' };
  }
  if (body.passages.length > 8) {
    return { ok: false, error: 'Maximum of 8 passages allowed per request.' };
  }

  const passages: ValidatedPassageInput[] = [];
  for (let i = 0; i < body.passages.length; i++) {
    const item = body.passages[i] as Record<string, unknown>;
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
