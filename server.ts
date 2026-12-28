import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  extractCited,
  SlidingWindowRateLimiter,
  validateAskPayload,
  withRetry,
} from './src/lib/serverUtils.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY ?? '').trim();
const GROQ_API_KEY = (process.env.GROQ_API_KEY ?? '').trim();
const GROQ_MODEL = (process.env.GROQ_MODEL ?? 'llama-3.1-8b-instant').trim();
const OLLAMA_BASE_URL = (process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434').trim().replace(/\/+$/, '');
const OLLAMA_MODEL = (process.env.OLLAMA_MODEL ?? 'llama3.2:3b').trim();
const RATE_LIMIT_PER_MINUTE = Math.max(
  5,
  Number.parseInt(process.env.RATE_LIMIT_PER_MINUTE ?? '12', 10) || 12,
);

const ai = GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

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
      privacyNote: 'Quotes the best-matching lines directly from your notes. Zero external requests.',
    },
    {
      id: 'gemini',
      label: 'Google Gemini',
      model: 'gemini-helium',
      available: Boolean(GEMINI_API_KEY && ai),
      reason: GEMINI_API_KEY ? undefined : 'GEMINI_API_KEY not configured',
      dataDestination: 'Google API servers',
      privacyNote: 'Sent to Google servers for synthesis. Do not send confidential notes on a free tier.',
    },
    {
      id: 'groq',
      label: 'Groq',
      model: GROQ_MODEL,
      available: Boolean(GROQ_API_KEY),
      reason: GROQ_API_KEY ? undefined : 'GROQ_API_KEY not set',
      dataDestination: 'Groq API servers',
      privacyNote: 'Sent to Groq servers. Free-tier rate limits vary by account and model.',
    },
    {
      id: 'ollama',
      label: 'Local Ollama',
      model: OLLAMA_MODEL,
      available: ollamaReady,
      reason: ollamaReady ? undefined : 'Ollama not running locally',
      dataDestination: 'Local machine only',
      privacyNote: 'Nothing leaves your machine. No daily question, upload, or per-minute limits.',
    },
  ];
}

const SYSTEM_PROMPT =
  'You are StudySage, a strict study assistant. Answer the user question using ONLY the provided numbered passages. Cite every factual claim inline with bracketed numbers like [1] or [2]. Write 2 to 4 clear, plain-language sentences. If the passages do not answer the question, state plainly that the notes do not contain the answer and include no citations.';

async function askGroq(question: string, formattedPassages: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.2,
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
      throw new Error(`Groq returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = (data.choices?.[0]?.message?.content ?? '').trim();
    if (!text) throw new Error('Groq returned an empty response');
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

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
  app.use(express.json({ limit: '512kb' }));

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
    const validated = validateAskPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { question, provider, passages } = validated;

    // Local Ollama stays on your machine, so skip the cloud per-minute rate cap
    if (provider !== 'ollama') {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      const decision = limiter.check(clientIp);
      res.setHeader('RateLimit-Limit', String(RATE_LIMIT_PER_MINUTE));
      res.setHeader('RateLimit-Remaining', String(decision.remaining));
      res.setHeader('RateLimit-Reset', String(Math.ceil((decision.resetAtMs - Date.now()) / 1000)));

      if (!decision.allowed) {
        metrics.rateLimitedTotal++;
        res.status(429).json({
          error: `Rate limit exceeded (${RATE_LIMIT_PER_MINUTE} requests per minute). Wait a moment or use local Ollama / Extractive quotes.`,
        });
        return;
      }
    }

    const formattedPassages = passages
      .map((p) => `[${p.citationIndex}] (${p.docTitle}, page ${p.pageNumber})\n${p.text}`)
      .join('\n\n');

    metrics.askRequestsTotal++;
    const started = Date.now();

    try {
      let answerText = '';

      if (provider === 'gemini') {
        if (!ai) {
          metrics.askErrorsTotal++;
          res.status(503).json({
            error: 'Google Gemini is not configured on the server. Switch to No model (Extractive) to quote your notes directly.',
          });
          return;
        }
        answerText = await withRetry(async () => {
          const interaction = await ai.interactions.create({
            model: 'gemini-helium',
            system_instruction: SYSTEM_PROMPT,
            input: `Question: ${question}\n\nRetrieved passages:\n${formattedPassages}`,
            store: false,
          });
          const text = (interaction.output_text ?? '').trim();
          if (!text) throw new Error('Gemini returned an empty response');
          return text;
        }, 2, 300);
      } else if (provider === 'groq') {
        if (!GROQ_API_KEY) {
          metrics.askErrorsTotal++;
          res.status(503).json({
            error: 'Groq is not configured on the server. Switch to No model (Extractive) or Google Gemini.',
          });
          return;
        }
        answerText = await withRetry(() => askGroq(question, formattedPassages), 2, 300);
      } else {
        answerText = await withRetry(() => askOllama(question, formattedPassages), 2, 300);
      }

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
      logJson('warn', { event: 'upstream_provider_error', provider, error: message });
      const label =
        provider === 'gemini' ? 'Google Gemini' : provider === 'groq' ? 'Groq' : 'Local Ollama';
      res.status(502).json({
        error: `${label} request failed. You can retry or switch to No model (Extractive) to quote your notes directly.`,
      });
    }
  });

  app.post('/api/ask/stream', async (req: Request, res: Response) => {
    const validated = validateAskPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const { question, provider, passages } = validated;
    if (provider !== 'ollama') {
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
    }

    if (provider === 'gemini' && !ai) {
      res.status(503).json({ error: 'Google Gemini is not configured on the server.' });
      return;
    }
    if (provider === 'groq' && !GROQ_API_KEY) {
      res.status(503).json({ error: 'Groq is not configured on the server.' });
      return;
    }

    const formattedPassages = passages
      .map((p) => `[${p.citationIndex}] (${p.docTitle}, page ${p.pageNumber})\n${p.text}`)
      .join('\n\n');

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) clientClosed = true;
    });

    metrics.askRequestsTotal++;
    const started = Date.now();
    let fullText = '';

    try {
      if (provider === 'gemini' && ai) {
        const stream = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: SYSTEM_PROMPT,
          input: `Question: ${question}\n\nRetrieved passages:\n${formattedPassages}`,
          stream: true,
          store: false,
        });
        for await (const event of stream) {
          if (clientClosed) break;
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            fullText += event.delta.text;
            sendEvent('delta', { text: event.delta.text });
          }
        }
      } else if (provider === 'groq') {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20_000);
        try {
          const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${GROQ_API_KEY}`,
            },
            body: JSON.stringify({
              model: GROQ_MODEL,
              temperature: 0.2,
              stream: true,
              messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                {
                  role: 'user',
                  content: `Question: ${question}\n\nRetrieved passages:\n${formattedPassages}`,
                },
              ],
            }),
          });
          if (!upstream.ok || !upstream.body) {
            throw new Error(`Groq stream returned HTTP ${upstream.status}`);
          }
          const reader = upstream.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (!clientClosed) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed.startsWith('data:')) continue;
              const payload = trimmed.slice(5).trim();
              if (payload === '[DONE]') break;
              try {
                const parsed = JSON.parse(payload) as {
                  choices?: Array<{ delta?: { content?: string } }>;
                };
                const token = parsed.choices?.[0]?.delta?.content ?? '';
                if (token) {
                  fullText += token;
                  sendEvent('delta', { text: token });
                }
              } catch {
                // ignore partial keep-alive chunk
              }
            }
          }
        } finally {
          clearTimeout(timeout);
        }
      } else {
        // Local Ollama streaming disabled only when unavailable; reuse askOllama response cleanly
        fullText = await askOllama(question, formattedPassages);
        sendEvent('delta', { text: fullText });
      }

      if (!clientClosed) {
        const latencyMs = Date.now() - started;
        metrics.askLatencyMsSum += latencyMs;
        metrics.askLatencyCount++;
        const finalAnswer = fullText.trim();
        if (!finalAnswer) {
          metrics.askErrorsTotal++;
          sendEvent('error', { message: 'Provider returned an empty response.' });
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
      logJson('warn', { event: 'upstream_stream_error', provider, error: message });
      if (!clientClosed) {
        const label =
          provider === 'gemini' ? 'Google Gemini' : provider === 'groq' ? 'Groq' : 'Local Ollama';
        sendEvent('error', {
          message: `${label} stream interrupted. You can retry or switch to No model (Extractive).`,
        });
      }
    } finally {
      if (!res.writableEnded) res.end();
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
  console.error('Failed to start server:', err);
  process.exit(1);
});
