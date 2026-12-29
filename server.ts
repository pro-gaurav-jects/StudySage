import 'dotenv/config';
import crypto from 'crypto';
import dns from 'dns/promises';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  extractReadableTextFromHtml,
  extractYouTubeCaptionUrl,
  formatWithSectionBreaks,
  isPrivateOrLocalIp,
  parseYouTubeTimedTextXml,
  rewriteOnlineSourceUrl,
  validateOnlineUrl,
} from './src/lib/onlineImport.ts';
import {
  extractCited,
  SlidingWindowRateLimiter,
  validateAskPayload,
  withRetry,
} from './src/lib/serverUtils.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const OLLAMA_BASE_URL = (process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434').trim().replace(/\/+$/, '');
const OLLAMA_MODEL = (process.env.OLLAMA_MODEL ?? 'llama3.2:3b').trim();
const RATE_LIMIT_PER_MINUTE = Math.max(
  2,
  Number.parseInt(process.env.RATE_LIMIT_PER_MINUTE ?? '10', 10) || 10,
);

const limiter = new SlidingWindowRateLimiter(RATE_LIMIT_PER_MINUTE, 60_000);
const startedAt = Date.now();

const metrics = {
  requestsTotal: 0,
  askRequestsTotal: 0,
  askErrorsTotal: 0,
  rateLimitedTotal: 0,
  askLatencyMsSum: 0,
  askLatencyCount: 0,
};

function logJson(level: 'info' | 'warn' | 'error', payload: Record<string, unknown>) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    service: 'studysage',
    ...payload,
  });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

async function isOllamaReachable(): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function getProviderStatuses() {
  const ollamaReady = await isOllamaReachable();
  return [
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
      model: OLLAMA_MODEL,
      available: ollamaReady,
      reason: ollamaReady ? undefined : 'Ollama not running locally',
      dataDestination: 'Local machine only',
      privacyNote: 'Free local AI running on your own computer. Nothing is sent to third-party APIs.',
    },
  ];
}

const SYSTEM_PROMPT =
  'You are StudySage, an expert academic study assistant. Answer the user question promptly and directly using the retrieved student notes. When relevant passages exist, cite them inline with bracketed numbers like [1] or [2]. If the answer is not in the student notes, briefly mention that the detail was not found in the notes. Keep answers direct and concise (2 to 3 sentences max).';

async function askOllama(question: string, formattedPassages: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: `Question: ${question}\n\nRetrieved passages:\n${formattedPassages}`,
          },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`Ollama returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as { message?: { content?: string } };
    const text = (data.message?.content ?? '').trim();
    if (!text) throw new Error('Ollama returned an empty response');
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '8mb' }));
  app.use(express.urlencoded({ extended: true, limit: '8mb' }));

  // Safe security headers (iframe-friendly: no X-Frame-Options) + request id + structured logs
  app.use((req: Request, res: Response, next: NextFunction) => {
    const reqId = crypto.randomUUID().slice(0, 12);
    const start = Date.now();
    res.setHeader('X-Request-Id', reqId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    metrics.requestsTotal++;

    res.on('finish', () => {
      if (req.path.startsWith('/api/')) {
        logJson(res.statusCode >= 500 ? 'error' : 'info', {
          requestId: reqId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - start,
        });
      }
    });
    next();
  });

  app.get('/favicon.ico', (_req: Request, res: Response) => {
    res.type('image/svg+xml');
    res.sendFile(path.join(__dirname, 'public', 'favicon.svg'));
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'studysage' });
  });

  app.get('/api/ready', async (_req: Request, res: Response) => {
    const statuses = await getProviderStatuses();
    res.json({
      ready: true,
      providersConfigured: statuses.filter((p) => p.available).length,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    });
  });

  app.get('/api/metrics', (req: Request, res: Response) => {
    const avgAskLatencyMs =
      metrics.askLatencyCount > 0
        ? Math.round(metrics.askLatencyMsSum / metrics.askLatencyCount)
        : 0;
    const uptimeSeconds = Math.floor((Date.now() - startedAt) / 1000);

    if (req.query.format === 'json') {
      res.json({
        requestsTotal: metrics.requestsTotal,
        askRequestsTotal: metrics.askRequestsTotal,
        askErrorsTotal: metrics.askErrorsTotal,
        rateLimitedTotal: metrics.rateLimitedTotal,
        avgAskLatencyMs,
        uptimeSeconds,
        rateLimitPerMinute: RATE_LIMIT_PER_MINUTE,
      });
      return;
    }

    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(
      [
        '# HELP studysage_requests_total Total HTTP requests handled.',
        '# TYPE studysage_requests_total counter',
        `studysage_requests_total ${metrics.requestsTotal}`,
        '# HELP studysage_ask_requests_total Total /api/ask calls.',
        '# TYPE studysage_ask_requests_total counter',
        `studysage_ask_requests_total ${metrics.askRequestsTotal}`,
        '# HELP studysage_ask_errors_total Total failed /api/ask calls.',
        '# TYPE studysage_ask_errors_total counter',
        `studysage_ask_errors_total ${metrics.askErrorsTotal}`,
        '# HELP studysage_rate_limited_total Total rate-limited requests.',
        '# TYPE studysage_rate_limited_total counter',
        `studysage_rate_limited_total ${metrics.rateLimitedTotal}`,
        '# HELP studysage_ask_latency_ms_avg Mean /api/ask latency in ms.',
        '# TYPE studysage_ask_latency_ms_avg gauge',
        `studysage_ask_latency_ms_avg ${avgAskLatencyMs}`,
        '# HELP studysage_uptime_seconds Process uptime in seconds.',
        '# TYPE studysage_uptime_seconds gauge',
        `studysage_uptime_seconds ${uptimeSeconds}`,
      ].join('\n') + '\n',
    );
  });

  app.get('/api/providers', async (_req: Request, res: Response) => {
    res.json({ providers: await getProviderStatuses() });
  });

  app.post('/api/ask', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const decision = limiter.check(clientIp);
    res.setHeader('RateLimit-Limit', String(RATE_LIMIT_PER_MINUTE));
    res.setHeader('RateLimit-Remaining', String(decision.remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil((decision.resetAtMs - Date.now()) / 1000)));
    if (!decision.allowed) {
      metrics.rateLimitedTotal++;
      res.status(429).json({
        error: `Rate limit exceeded (${RATE_LIMIT_PER_MINUTE} requests per minute). Wait a moment or use No model (Extractive).`,
      });
      return;
    }

    const validated = validateAskPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { question, provider, passages } = validated;
    const formattedPassages = passages
      .map((p) => `[${p.citationIndex}] (${p.docTitle}, page ${p.pageNumber})\n${p.text}`)
      .join('\n\n');

    metrics.askRequestsTotal++;
    const started = Date.now();

    try {
      const answerText = await withRetry(() => askOllama(question, formattedPassages), 2, 300);
      const latency = Date.now() - started;
      metrics.askLatencyMsSum += latency;
      metrics.askLatencyCount++;

      const citedIndices = extractCited(answerText, passages.length);
      res.json({
        answer: answerText,
        citedIndices,
        status: citedIndices.length > 0 ? 'grounded' : 'ungrounded',
        providerUsed: provider,
        latencyMs: latency,
      });
    } catch (err: unknown) {
      metrics.askErrorsTotal++;
      const message = err instanceof Error ? err.message : 'Unexpected upstream error';
      logJson('warn', { event: 'ollama_provider_error', provider, error: message });
      res.status(502).json({
        error: 'Local Ollama request failed. Make sure Ollama is running on your machine, or switch to No model (Extractive).',
      });
    }
  });

  app.post('/api/ask/stream', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const decision = limiter.check(clientIp);
    res.setHeader('RateLimit-Limit', String(RATE_LIMIT_PER_MINUTE));
    res.setHeader('RateLimit-Remaining', String(decision.remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil((decision.resetAtMs - Date.now()) / 1000)));
    if (!decision.allowed) {
      metrics.rateLimitedTotal++;
      res.status(429).json({
        error: `Rate limit exceeded (${RATE_LIMIT_PER_MINUTE} requests per minute). Wait a moment or use No model (Extractive).`,
      });
      return;
    }

    const validated = validateAskPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { question, provider, passages } = validated;
    const formattedPassages = passages
      .map((p) => `[${p.citationIndex}] (${p.docTitle}, page ${p.pageNumber})\n${p.text}`)
      .join('\n\n');

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      (res as unknown as { flush?: () => void }).flush?.();
    };

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) clientClosed = true;
    });

    metrics.askRequestsTotal++;
    const started = Date.now();

    try {
      const fullText = await askOllama(question, formattedPassages);
      sendEvent('delta', { text: fullText });

      if (!clientClosed) {
        const latencyMs = Date.now() - started;
        metrics.askLatencyMsSum += latencyMs;
        metrics.askLatencyCount++;
        const finalAnswer = fullText.trim();
        if (!finalAnswer) {
          metrics.askErrorsTotal++;
          sendEvent('error', { message: 'Local Ollama returned an empty response.' });
        } else {
          const citedIndices = extractCited(finalAnswer, passages.length);
          sendEvent('done', {
            answer: finalAnswer,
            citedIndices,
            status: citedIndices.length > 0 ? 'grounded' : 'ungrounded',
            providerUsed: provider,
            latencyMs,
          });
        }
      }
    } catch (err: unknown) {
      metrics.askErrorsTotal++;
      const message = err instanceof Error ? err.message : 'Streaming failed';
      logJson('warn', { event: 'ollama_stream_error', provider, error: message });
      if (!clientClosed) {
        sendEvent('error', {
          message: 'Local Ollama stream interrupted. Make sure Ollama is running, or switch to No model (Extractive).',
        });
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  });

  async function fetchSafeExternal(
    rawUrl: string,
    maxBytes: number,
    redirectsLeft = 3,
  ): Promise<{ finalUrl: string; contentType: string; buffer: Buffer; status: number }> {
    const checked = validateOnlineUrl(rawUrl);
    if (!checked.ok) {
      throw new Error(checked.error);
    }

    const records = await dns.lookup(checked.url.hostname, { all: true }).catch(() => []);
    if (records.length === 0) {
      throw new Error('Could not resolve that domain name.');
    }
    for (const record of records) {
      if (isPrivateOrLocalIp(record.address)) {
        throw new Error('Local or private network addresses cannot be imported.');
      }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const upstream = await fetch(checked.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'StudySage-Importer/1.0',
          Accept: 'text/html,application/pdf,text/plain,text/markdown,*/*;q=0.8',
        },
      });

      if (
        upstream.status === 301 ||
        upstream.status === 302 ||
        upstream.status === 303 ||
        upstream.status === 307 ||
        upstream.status === 308
      ) {
        const location = upstream.headers.get('location');
        if (!location) {
          throw new Error('Upstream redirect had no destination.');
        }
        if (redirectsLeft <= 0) {
          throw new Error('Too many redirects while fetching that URL.');
        }
        const nextUrl = new URL(location, checked.url).toString();
        return fetchSafeExternal(nextUrl, maxBytes, redirectsLeft - 1);
      }

      if (!upstream.ok) {
        return {
          finalUrl: checked.url.toString(),
          contentType: upstream.headers.get('content-type') ?? '',
          buffer: Buffer.alloc(0),
          status: upstream.status,
        };
      }

      const contentLength = Number(upstream.headers.get('content-length') ?? 0);
      if (contentLength > maxBytes) {
        throw new Error(`Remote file exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
      }

      const reader = upstream.body?.getReader();
      if (!reader) {
        throw new Error('Upstream returned an empty response body.');
      }

      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(`Remote file exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
        }
        chunks.push(Buffer.from(value));
      }

      return {
        finalUrl: checked.url.toString(),
        contentType: (upstream.headers.get('content-type') ?? '').toLowerCase(),
        buffer: Buffer.concat(chunks),
        status: upstream.status,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  app.post('/api/import-url', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const decision = limiter.check(clientIp);
    if (!decision.allowed) {
      metrics.rateLimitedTotal++;
      res.status(429).json({
        error: `Rate limit exceeded (${RATE_LIMIT_PER_MINUTE} requests per minute). Wait a moment and try again.`,
      });
      return;
    }

    const rawUrl =
      typeof (req.body as { url?: unknown } | null)?.url === 'string'
        ? ((req.body as { url: string }).url).trim()
        : '';
    const validated = validateOnlineUrl(rawUrl);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const target = rewriteOnlineSourceUrl(validated.url);

    try {
      const fetched = await fetchSafeExternal(target.fetchUrl, 10 * 1024 * 1024);

      if (fetched.status === 401 || fetched.status === 403) {
        if (target.sourceKind === 'google-docs') {
          res.status(403).json({
            error:
              'That Google Doc is private. Switch to the Google Drive tab to import it with your signed-in Google account.',
          });
          return;
        }
        res.status(403).json({ error: 'The source blocked automated access (HTTP 403).' });
        return;
      }

      if (fetched.status >= 400) {
        res.status(400).json({
          error: `Could not fetch that URL (HTTP ${fetched.status}). Make sure the page is publicly accessible.`,
        });
        return;
      }

      const isPdf =
        fetched.contentType.includes('application/pdf') ||
        target.sourceKind === 'arxiv' ||
        target.sourceKind === 'pdf';

      if (isPdf) {
        const cleanBase =
          (target.suggestedTitle ?? 'online-paper')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'online-paper';
        res.json({
          kind: 'pdf',
          sourceKind: target.sourceKind,
          title: target.suggestedTitle ?? 'Imported Online PDF',
          filename: `${cleanBase}.pdf`,
          base64: fetched.buffer.toString('base64'),
        });
        return;
      }

      const rawText = fetched.buffer.toString('utf8');

      if (target.sourceKind === 'youtube') {
        const { captionUrl, title } = extractYouTubeCaptionUrl(rawText);
        if (!captionUrl) {
          res.status(422).json({
            error: 'No public captions or transcript were found for that YouTube video.',
          });
          return;
        }
        const captionResp = await fetchSafeExternal(captionUrl, 2 * 1024 * 1024);
        if (captionResp.status >= 400) {
          res.status(422).json({ error: 'Could not download captions from that YouTube video.' });
          return;
        }
        const transcript = parseYouTubeTimedTextXml(captionResp.buffer.toString('utf8'));
        if (transcript.trim().length < 40) {
          res.status(422).json({
            error: 'Extracted YouTube captions were too short to index.',
          });
          return;
        }
        const slug =
          title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'youtube-transcript';
        res.json({
          kind: 'text',
          sourceKind: 'youtube',
          title,
          filename: `${slug}.txt`,
          format: 'txt',
          text: transcript,
        });
        return;
      }

      if (
        target.sourceKind === 'google-docs' &&
        fetched.contentType.includes('text/html')
      ) {
        res.status(403).json({
          error:
            'That Google Doc requires sign-in. Use the Google Drive tab to import private Google Docs directly.',
        });
        return;
      }

      const isHtml =
        fetched.contentType.includes('text/html') ||
        fetched.contentType.includes('application/xhtml+xml') ||
        /^\s*<(?:!doctype|html)\b/i.test(rawText.slice(0, 200));

      if (isHtml) {
        const { title, text } = extractReadableTextFromHtml(
          rawText,
          target.suggestedTitle ?? 'Web Study Notes',
        );
        if (text.trim().length < 60) {
          res.status(422).json({
            error:
              'That web page did not contain enough readable article text (it may require login or JavaScript rendering).',
          });
          return;
        }
        const slug =
          title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || 'web-notes';
        res.json({
          kind: 'text',
          sourceKind: target.sourceKind,
          title,
          filename: `${slug}.md`,
          format: 'md',
          text,
        });
        return;
      }

      const formatted = formatWithSectionBreaks(rawText);
      if (formatted.trim().length < 30) {
        res.status(422).json({ error: 'The remote file has too little readable text to index.' });
        return;
      }

      const fallbackName =
        target.suggestedTitle ??
        (decodeURIComponent(validated.url.pathname.split('/').pop() ?? 'Online Notes')
          .replace(/\.(md|txt)$/i, '')
          .replace(/[-_]+/g, ' ') || 'Online Notes');
      const isMd =
        fetched.contentType.includes('markdown') ||
        validated.url.pathname.toLowerCase().endsWith('.md');
      const slug =
        fallbackName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'online-notes';

      res.json({
        kind: 'text',
        sourceKind: target.sourceKind,
        title: fallbackName,
        filename: `${slug}.${isMd ? 'md' : 'txt'}`,
        format: isMd ? 'md' : 'txt',
        text: formatted,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Timed out waiting for that URL to respond.'
          : err instanceof Error
            ? err.message
            : 'Unable to import from that URL.';
      res.status(400).json({ error: msg });
    }
  });

  // Consistent JSON error handler for malformed payloads
  app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) {
      logJson('error', { event: 'api_error', error: err.message });
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    next(err);
  });

  app.use('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    logJson('info', { event: 'server_started', port: PORT, rateLimitPerMinute: RATE_LIMIT_PER_MINUTE });
  });

  const shutdown = (signal: string) => {
    logJson('info', { event: 'server_stopping', signal });
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

createApp().catch((err) => {
  logJson('error', {
    event: 'server_start_failed',
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
