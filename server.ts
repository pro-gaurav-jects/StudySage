import 'dotenv/config';
import crypto from 'crypto';
import dns from 'dns/promises';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  extractReadableTextFromHtml,
  extractYouTubeCaptionUrl,
  formatWithSectionBreaks,
  isPrivateOrLocalIp,
  parseYouTubeTimedTextXml,
  rewriteOnlineSourceUrl,
  validateOnlineUrl,
} from './src/lib/onlineImport.ts';
import { normalizeMindMapData } from './src/lib/mindMap.ts';
import {
  extractCited,
  parseOcrPages,
  SlidingWindowRateLimiter,
  validateAskPayload,
  validateEnhancePayload,
  validateMindMapPayload,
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
      model: 'gemini-3.5-flash-lite',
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
  'You are StudySage, an expert academic study assistant. Answer the user question promptly and directly using your knowledge base and retrieved student notes. When relevant passages exist, cite them inline with bracketed numbers like [1] or [2]. If the answer is not in the student notes, provide a direct answer and briefly mention that the detail was not found in the notes. Keep answers direct and concise (2 to 3 sentences max) to ensure fast delivery.';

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
  app.use(express.json({ limit: '100mb' }));
  app.use(express.urlencoded({ extended: true, limit: '100mb' }));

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
        const interactionInput = formattedPassages
          ? `Question: ${question}\n\nRetrieved passages:\n${formattedPassages}`
          : `Question: ${question}\n\n(No matching passages found in student notes.)`;

        answerText = await withRetry(async () => {
          const interaction = await ai.interactions.create({
            model: 'gemini-3.5-flash-lite',
            system_instruction: SYSTEM_PROMPT,
            input: interactionInput,
            store: false,
            generation_config: {
              thinking_level: 'minimal',
            },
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
    let fullText = '';

    try {
      if (provider === 'gemini' && ai) {
        const interactionInput = formattedPassages
          ? `Question: ${question}\n\nRetrieved passages:\n${formattedPassages}`
          : `Question: ${question}\n\n(No matching passages found in student notes.)`;

        const stream = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          system_instruction: SYSTEM_PROMPT,
          input: interactionInput,
          stream: true,
          store: false,
          generation_config: {
            thinking_level: 'minimal',
          },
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

  app.post('/api/notes/enhance', async (req: Request, res: Response) => {
    const validated = validateEnhancePayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const decision = limiter.check(clientIp);
    res.setHeader('RateLimit-Limit', String(RATE_LIMIT_PER_MINUTE));
    res.setHeader('RateLimit-Remaining', String(decision.remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil((decision.resetAtMs - Date.now()) / 1000)));
    if (!decision.allowed) {
      metrics.rateLimitedTotal++;
      res.status(429).json({
        error: `Rate limit exceeded (${RATE_LIMIT_PER_MINUTE} requests per minute). Please wait a moment before enhancing again.`,
      });
      return;
    }

    if (!ai) {
      res.status(503).json({
        error: 'AI note enhancement requires Google Gemini on the server.',
      });
      return;
    }

    const { title, content, mode, instruction } = validated;
    const modeDirective =
      mode === 'polish'
        ? 'Fix grammar, spelling, and awkward phrasing; organize into clear sections with descriptive headings and concise paragraphs while preserving every technical fact.'
        : mode === 'exam-notes'
          ? 'Reorganize into high-yield exam revision notes with clear section headings, bolded key terms, key formulas/mechanisms, and concise bullet takeaways for quick recall.'
          : mode === 'simplify'
            ? 'Rewrite dense or overly technical passages in plain, intuitive language suitable for fast study review, keeping all accurate facts and examples clear.'
            : `Follow the user editing instruction closely while keeping the notes accurate and cleanly structured: "${instruction}".`;

    const extraNotes =
      mode !== 'custom' && instruction
        ? `\nAdditional user guidance: ${instruction}`
        : '';

    const enhanceSystemPrompt =
      'You are StudySage PDF Editor, an expert academic editor. Enhance and restructure the provided study document without inventing unsupported facts. Return clean JSON matching the requested schema. Inside editedText, format with clean Markdown headings (#, ##) and bullet points (- ) ready for reading, editing, and PDF export.';

    const userInput = `Original document title: ${title}\nEnhancement goal: ${modeDirective}${extraNotes}\n\nDocument content:\n${content}`;

    try {
      const enhanced = await withRetry(async () => {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: enhanceSystemPrompt,
          input: userInput,
          store: false,
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                enhancedTitle: {
                  type: 'string',
                  description: 'Clear, refined title for the enhanced PDF document.',
                },
                summary: {
                  type: 'string',
                  description: '2-3 sentence overview of the document and improvements made.',
                },
                editedText: {
                  type: 'string',
                  description:
                    'Complete enhanced document text using # / ## headings and - bullet points.',
                },
              },
              required: ['enhancedTitle', 'summary', 'editedText'],
            },
          },
        });
        const rawText = (interaction.output_text ?? '').trim();
        if (!rawText) throw new Error('Gemini returned an empty response');
        const stripped = rawText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();
        let parsed: {
          enhancedTitle?: string;
          summary?: string;
          editedText?: string;
        };
        try {
          parsed = JSON.parse(stripped) as typeof parsed;
        } catch {
          const startIdx = stripped.indexOf('{');
          const endIdx = stripped.lastIndexOf('}');
          if (startIdx === -1 || endIdx <= startIdx) {
            throw new Error('Gemini returned malformed JSON');
          }
          parsed = JSON.parse(stripped.slice(startIdx, endIdx + 1)) as typeof parsed;
        }
        if (!parsed.editedText || !parsed.editedText.trim()) {
          throw new Error('Enhanced output was missing editedText');
        }
        return {
          enhancedTitle: (parsed.enhancedTitle ?? title).trim() || title,
          summary: (parsed.summary ?? '').trim(),
          editedText: parsed.editedText.trim(),
        };
      }, 2, 300);

      res.json(enhanced);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'AI enhancement failed';
      logJson('warn', { event: 'notes_enhance_error', error: message });
      res.status(502).json({
        error: 'Could not enhance that document with AI right now. Please try again in a moment.',
      });
    }
  });

  app.post('/api/notes/mindmap', async (req: Request, res: Response) => {
    const validated = validateMindMapPayload(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const decision = limiter.check(clientIp);
    res.setHeader('RateLimit-Limit', String(RATE_LIMIT_PER_MINUTE));
    res.setHeader('RateLimit-Remaining', String(decision.remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil((decision.resetAtMs - Date.now()) / 1000)));
    if (!decision.allowed) {
      metrics.rateLimitedTotal++;
      res.status(429).json({
        error: `Rate limit exceeded (${RATE_LIMIT_PER_MINUTE} requests per minute). Please wait a moment before generating another mind map.`,
      });
      return;
    }

    if (!ai) {
      res.status(503).json({
        error: 'AI mind map generation requires Google Gemini on the server.',
      });
      return;
    }

    const { title, content, style, focus } = validated;
    const styleDirective =
      style === 'exam-prep'
        ? 'Focus on high-yield exam concepts, distinctions, definitions, formulas, and common pitfalls worth memorizing.'
        : style === 'process'
          ? 'Organize concepts around cause-and-effect relationships, step-by-step mechanisms, inputs/outputs, and how parts interact.'
          : 'Organize the material into clear conceptual pillars from foundational ideas to supporting details so a student grasps the big picture effortlessly.';

    const focusClause = focus ? `\nStudent focus request: ${focus}` : '';
    const mindMapSystemPrompt =
      'You are StudySage Concept Architect. Transform the study notes into a clear, hierarchical concept mind map grounded strictly in the provided document. Keep branch labels (2 to 5 words) and leaf labels (2 to 5 words) punchy so they read cleanly inside a diagram, and put rich plain-English explanations inside summary and detail fields. Return 4 to 6 main branches, each with 2 to 4 child concepts.';

    const userInput = `Document title: ${title}\nMind map style: ${styleDirective}${focusClause}\n\nDocument content:\n${content}`;

    try {
      const mindMap = await withRetry(async () => {
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: mindMapSystemPrompt,
          input: userInput,
          store: false,
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                rootTitle: {
                  type: 'string',
                  description: 'Short 2 to 6 word central topic title at the center of the mind map.',
                },
                coreThesis: {
                  type: 'string',
                  description: '1 to 2 plain-English sentences summarizing the core idea of the entire document.',
                },
                branches: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      label: {
                        type: 'string',
                        description: 'Concise 2 to 5 word main branch heading.',
                      },
                      summary: {
                        type: 'string',
                        description: '1 to 2 sentence explanation of how this branch relates to the main topic.',
                      },
                      children: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            label: {
                              type: 'string',
                              description: 'Concise 2 to 5 word sub-concept node label.',
                            },
                            detail: {
                              type: 'string',
                              description: 'Clear 1 to 2 sentence explanation or example grounded in the notes.',
                            },
                          },
                          required: ['label', 'detail'],
                        },
                      },
                    },
                    required: ['label', 'summary', 'children'],
                  },
                },
              },
              required: ['rootTitle', 'coreThesis', 'branches'],
            },
          },
        });

        const rawText = (interaction.output_text ?? '').trim();
        if (!rawText) throw new Error('Gemini returned an empty mind map response');
        const stripped = rawText
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();

        let parsed: unknown;
        try {
          parsed = JSON.parse(stripped);
        } catch {
          const startIdx = stripped.indexOf('{');
          const endIdx = stripped.lastIndexOf('}');
          if (startIdx === -1 || endIdx <= startIdx) {
            throw new Error('Gemini returned malformed mind map JSON');
          }
          parsed = JSON.parse(stripped.slice(startIdx, endIdx + 1));
        }

        return normalizeMindMapData(parsed, title);
      }, 2, 300);

      res.json({ mindMap });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Mind map generation failed';
      logJson('warn', { event: 'notes_mindmap_error', error: message });
      res.status(502).json({
        error: 'Could not generate a mind map with AI right now. Please try again in a moment.',
      });
    }
  });

  app.post('/api/ocr-pdf', async (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const decision = limiter.check(clientIp);
    if (!decision.allowed) {
      metrics.rateLimitedTotal++;
      res.status(429).json({
        error: `Rate limit exceeded (${RATE_LIMIT_PER_MINUTE} requests per minute). Wait a moment and try again.`,
      });
      return;
    }

    const { pdfBase64, filename, totalPages } = (req.body || {}) as {
      pdfBase64?: unknown;
      filename?: unknown;
      totalPages?: unknown;
    };

    if (typeof pdfBase64 !== 'string' || !pdfBase64.trim()) {
      res.status(400).json({ error: 'pdfBase64 is required.' });
      return;
    }

    const safeFilename = typeof filename === 'string' ? filename.slice(0, 160) : 'document.pdf';
    const numPages = typeof totalPages === 'number' && totalPages > 0 ? totalPages : 1;

    if (!ai) {
      // Gemini not configured: return graceful fallback pages so document is still accepted
      const fallbackPages = Array.from({ length: Math.min(numPages, 100) }, (_, i) => ({
        pageNumber: i + 1,
        text: `[Page ${i + 1} · Scanned content from "${safeFilename}"]\n(Visual scan. Connect Google Gemini in server to enable automatic OCR transcription.)`,
      }));
      res.json({
        ok: true,
        pages: fallbackPages,
        ocrUsed: false,
      });
      return;
    }

    try {
      const interaction = await withRetry(async () => {
        return await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          system_instruction:
            'You are StudySage OCR Engine. Transcribe all readable text, headings, diagrams, tables, and notes from the scanned PDF document accurately. Format each page clearly with a header "--- Page X ---" (where X is the 1-based page number) followed by that page\'s text. Do not omit pages.',
          input: [
            {
              type: 'document',
              mime_type: 'application/pdf',
              data: pdfBase64,
            },
            {
              type: 'text',
              text: 'Transcribe all pages of this document.',
            },
          ],
          store: false,
        });
      }, 2, 400);

      const ocrText = (interaction.output_text ?? '').trim();
      const pages = parseOcrPages(ocrText, numPages, safeFilename);

      res.json({
        ok: true,
        pages,
        ocrUsed: true,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'OCR failed';
      logJson('warn', { event: 'pdf_ocr_failed', error: message, filename: safeFilename });
      // Return graceful fallback pages so upload never breaks
      const fallbackPages = Array.from({ length: Math.min(numPages, 100) }, (_, i) => ({
        pageNumber: i + 1,
        text: `[Page ${i + 1} · Scanned content from "${safeFilename}"]\n(Visual content or diagram. You can ask StudySage general questions about this topic or enhance this note.)`,
      }));
      res.json({
        ok: true,
        pages: fallbackPages,
        ocrUsed: false,
      });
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
      const fetched = await fetchSafeExternal(target.fetchUrl, 100 * 1024 * 1024);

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
