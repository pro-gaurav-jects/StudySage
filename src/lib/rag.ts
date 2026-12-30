import type {
  DocumentPage,
  PassageChunk,
  QuizCard,
  ScoredPassage,
  StudyDocument,
} from '../types';

export const DEFAULT_MIN_RELEVANCE = 0.24;
export const EMBEDDING_DIM = 256;
export const DAILY_UPLOAD_LIMIT = 100;
export const DAILY_QUESTION_LIMIT = 40;

export function isUnlimitedForProvider(provider: string): boolean {
  return provider === 'ollama';
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'while', 'with', 'without', 'of',
  'at', 'by', 'for', 'to', 'from', 'in', 'on', 'up', 'out', 'as', 'is', 'are',
  'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does',
  'did', 'will', 'would', 'should', 'could', 'may', 'might', 'can', 'this',
  'that', 'these', 'those', 'it', 'its', 'they', 'them', 'their', 'we', 'our',
  'you', 'your', 'i', 'me', 'my', 'he', 'him', 'his', 'she', 'her', 'what',
  'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'how', 'all', 'any',
  'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor',
  'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'about', 'into',
  'over', 'after', 'before', 'between', 'under', 'during', 'through', 'above',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function splitSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const matches = cleaned.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g);
  if (!matches) return [cleaned];
  return matches.map((s) => s.trim()).filter((s) => s.length > 0);
}

function fnv1aHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic hashed bag-of-words + character 3/4-gram embedding.
 * Matches StudySage's zero-download offline `EMBEDDING_PROVIDER=hash` default.
 */
export function hashEmbed(text: string, dim: number = EMBEDDING_DIM): number[] {
  const vec = new Array<number>(dim).fill(0);
  const tokens = tokenize(text);
  if (tokens.length === 0) return vec;

  const addFeature = (feature: string, weight: number) => {
    const h = fnv1aHash(feature);
    const idx = h % dim;
    const sign = (h & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (const token of tokens) {
    addFeature(`w:${token}`, 1.6);
    if (token.length >= 4) {
      for (let i = 0; i <= token.length - 3; i++) {
        addFeature(`c3:${token.slice(i, i + 3)}`, 0.45);
      }
      for (let i = 0; i <= token.length - 4; i++) {
        addFeature(`c4:${token.slice(i, i + 4)}`, 0.35);
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < dim; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm === 0) return vec;
  for (let i = 0; i < dim; i++) vec[i] /= norm;
  return vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, dot / (Math.sqrt(normA) * Math.sqrt(normB)));
}

export function parseTextIntoPages(rawText: string, maxCharsPerPage = 1100): DocumentPage[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Respect explicit form-feed or horizontal rule page breaks first
  const explicitParts = normalized
    .split(/\f|\n-{3,}\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  if (explicitParts.length > 1) {
    return explicitParts.map((text, idx) => ({ pageNumber: idx + 1, text }));
  }

  const paragraphs = normalized.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pages: DocumentPage[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    if (buffer && buffer.length + para.length + 2 > maxCharsPerPage) {
      pages.push({ pageNumber: pages.length + 1, text: buffer.trim() });
      buffer = para;
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  if (buffer.trim()) {
    pages.push({ pageNumber: pages.length + 1, text: buffer.trim() });
  }
  return pages;
}

/**
 * Splits pages into overlapping sentence-boundary passages while keeping page numbers.
 */
export function chunkDocument(
  doc: Pick<StudyDocument, 'id' | 'title' | 'filename' | 'pages'>,
  targetChars = 420,
  overlapSentences = 1,
): PassageChunk[] {
  const chunks: PassageChunk[] = [];
  let globalIdx = 0;

  for (const page of doc.pages) {
    const sentences = splitSentences(page.text);
    if (sentences.length === 0) continue;

    let start = 0;
    while (start < sentences.length) {
      let end = start;
      let len = 0;
      while (end < sentences.length && (len === 0 || len + sentences[end].length + 1 <= targetChars)) {
        len += sentences[end].length + 1;
        end++;
      }

      const sliceText = sentences.slice(start, end).join(' ').trim();
      if (sliceText) {
        chunks.push({
          id: `${doc.id}-c${globalIdx}`,
          docId: doc.id,
          docTitle: doc.title,
          filename: doc.filename,
          pageNumber: page.pageNumber,
          chunkIndex: globalIdx,
          text: sliceText,
          embedding: hashEmbed(sliceText),
        });
        globalIdx++;
      }

      if (end >= sentences.length) break;
      const nextStart = Math.max(start + 1, end - overlapSentences);
      start = nextStart;
    }
  }

  return chunks;
}

export function buildIndex(documents: StudyDocument[]): PassageChunk[] {
  return documents.filter((d) => d.enabled).flatMap((doc) => chunkDocument(doc));
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

export function scoreBM25(query: string, documentsTokens: string[][], k1 = 1.5, b = 0.75): number[] {
  const qTokens = tokenize(query);
  const N = documentsTokens.length;
  if (N === 0 || qTokens.length === 0) return new Array(N).fill(0);

  const avgdl = documentsTokens.reduce((sum, toks) => sum + toks.length, 0) / N || 1;
  const df = new Map<string, number>();

  for (const toks of documentsTokens) {
    const seen = new Set(toks);
    for (const t of seen) {
      df.set(t, (df.get(t) ?? 0) + 1);
    }
  }

  const rawScores = documentsTokens.map((toks) => {
    const dl = toks.length;
    const tf = new Map<string, number>();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);

    let score = 0;
    for (const qt of new Set(qTokens)) {
      const freq = tf.get(qt) ?? 0;
      if (freq === 0) continue;
      const docFreq = df.get(qt) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const num = freq * (k1 + 1);
      const denom = freq + k1 * (1 - b + b * (dl / avgdl));
      score += idf * (num / denom);
    }
    return score;
  });

  // Normalize BM25 smoothly onto [0, 1] while keeping true zero overlap at 0
  const maxScore = Math.max(...rawScores, 0);
  if (maxScore === 0) return rawScores;
  return rawScores.map((s) => (s === 0 ? 0 : Math.min(1, s / Math.max(maxScore, 3.0)) * 0.65 + (s / maxScore) * 0.35));
}

export function retrievePassages(
  query: string,
  chunks: PassageChunk[],
  topK = 4,
  minRelevance: number = DEFAULT_MIN_RELEVANCE,
): { allScored: ScoredPassage[]; matched: ScoredPassage[] } {
  const qTokens = tokenize(query);
  if (chunks.length === 0 || qTokens.length === 0) {
    return { allScored: [], matched: [] };
  }

  const qVec = hashEmbed(query);
  const docsTokens = chunks.map((c) => tokenize(c.text));
  const bm25Scores = scoreBM25(query, docsTokens);

  const scored: ScoredPassage[] = chunks.map((chunk, idx) => {
    const cosine = cosineSimilarity(qVec, chunk.embedding);
    const bm25 = bm25Scores[idx];
    const hasLexicalOverlap = docsTokens[idx].some((t) => qTokens.includes(t));
    // Guard against hash collisions inflating unrelated questions
    const effectiveBm25 = hasLexicalOverlap ? bm25 : 0;
    const score = hasLexicalOverlap ? 0.6 * cosine + 0.4 * effectiveBm25 : 0.6 * cosine * 0.4;
    return {
      ...chunk,
      cosine: Number(cosine.toFixed(3)),
      bm25: Number(effectiveBm25.toFixed(3)),
      score: Number(score.toFixed(3)),
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const matched = scored
    .filter((p) => p.score >= minRelevance)
    .slice(0, topK)
    .map((p, idx) => ({ ...p, citationIndex: idx + 1 }));

  return { allScored: scored.slice(0, Math.max(topK, 5)), matched };
}

export function extractCitedIndices(answerText: string, maxCitation: number): number[] {
  const found = new Set<number>();
  const regex = /\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(answerText)) !== null) {
    const n = Number(match[1]);
    if (n >= 1 && n <= maxCitation) {
      found.add(n);
    }
  }
  return Array.from(found).sort((a, b) => a - b);
}

export function buildExtractiveAnswer(
  question: string,
  matched: ScoredPassage[],
): {
  answer: string;
  citedIndices: number[];
  status: 'extractive' | 'refused';
} {
  if (matched.length === 0) {
    return {
      answer:
        'I could not find passages in your selected notes that meet the relevance threshold for this question. Try rephrasing with terms from your notes, enabling another document, or lowering the relevance threshold in Architecture.',
      citedIndices: [],
      status: 'refused',
    };
  }

  const qTokens = new Set(tokenize(question));
  const picked: { text: string; citationIndex: number; score: number }[] = [];
  const usedSentences = new Set<string>();

  for (const passage of matched.slice(0, 3)) {
    const sents = splitSentences(passage.text);
    const ranked = sents
      .map((s) => {
        const sToks = tokenize(s);
        let overlap = 0;
        for (const t of sToks) if (qTokens.has(t)) overlap++;
        const density = sToks.length > 0 ? overlap / Math.sqrt(sToks.length) : 0;
        return { text: s, score: density };
      })
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    if (best && !usedSentences.has(best.text)) {
      usedSentences.add(best.text);
      picked.push({
        text: best.text,
        citationIndex: passage.citationIndex ?? 1,
        score: best.score,
      });
    }
  }

  if (picked.length === 0) {
    const top = matched[0];
    return {
      answer: `${top.text} [1]`,
      citedIndices: [1],
      status: 'extractive',
    };
  }

  const answer = picked
    .map((p) => `${p.text.replace(/\.+$/, '')}. [${p.citationIndex}]`)
    .join(' ');

  const citedIndices = Array.from(new Set(picked.map((p) => p.citationIndex))).sort((a, b) => a - b);

  return { answer, citedIndices, status: 'extractive' };
}

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generateQuizCards(chunks: PassageChunk[], maxCards = 6): QuizCard[] {
  const candidateSentences: { sentence: string; docTitle: string; pageNumber: number; keyTerm: string }[] = [];
  const allTerms = new Set<string>();
  const seenSentences = new Set<string>();

  for (const chunk of chunks) {
    for (const sentence of splitSentences(chunk.text)) {
      const cleaned = sentence.trim();
      if (cleaned.length < 48 || cleaned.length > 220) continue;
      if (seenSentences.has(cleaned)) continue;

      const words = cleaned.match(/\b[A-Za-z][A-Za-z-]{4,}\b/g) ?? [];
      const domainWords = words.filter((w) => !STOP_WORDS.has(w.toLowerCase()));
      if (domainWords.length < 3) continue;

      // Prefer the longest specific term that isn't at index 0
      const ranked = domainWords
        .filter((w) => cleaned.indexOf(w) > 4)
        .sort((a, b) => b.length - a.length);
      const keyTerm = ranked[0] ?? domainWords[0];
      if (!keyTerm) continue;

      allTerms.add(keyTerm);
      seenSentences.add(cleaned);
      candidateSentences.push({
        sentence: cleaned,
        docTitle: chunk.docTitle,
        pageNumber: chunk.pageNumber,
        keyTerm,
      });
    }
  }

  const termPool = Array.from(allTerms);
  const selected = candidateSentences.slice(0, maxCards);

  return selected.map((item, idx) => {
    const pattern = new RegExp(`\\b${item.keyTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const prompt = item.sentence.replace(pattern, '________');
    const distractors = termPool
      .filter((t) => t.toLowerCase() !== item.keyTerm.toLowerCase())
      .slice(0);
    const pickedDistractors = deterministicShuffle(distractors, fnv1aHash(item.sentence)).slice(0, 3);
    const options = deterministicShuffle([item.keyTerm, ...pickedDistractors], fnv1aHash(item.keyTerm) + idx);

    return {
      id: `quiz-${idx}-${fnv1aHash(item.sentence)}`,
      prompt,
      answer: item.keyTerm,
      options,
      sourceSentence: item.sentence,
      docTitle: item.docTitle,
      pageNumber: item.pageNumber,
    };
  });
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recently';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function extractKeyTerms(doc: Pick<StudyDocument, 'pages'>, limit = 8): { term: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const page of doc.pages) {
    for (const token of tokenize(page.text)) {
      if (token.length < 4) continue;
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term, count]) => ({ term, count }));
}

export function buildDocumentSummary(
  doc: Pick<StudyDocument, 'pages'>,
  maxBullets = 4,
): { text: string; pageNumber: number }[] {
  const topTerms = new Set(extractKeyTerms(doc, 10).map((t) => t.term));
  const candidates: { text: string; pageNumber: number; score: number }[] = [];
  const seen = new Set<string>();

  for (const page of doc.pages) {
    for (const sent of splitSentences(page.text)) {
      if (sent.length < 40 || sent.length > 260 || seen.has(sent)) continue;
      seen.add(sent);
      const toks = tokenize(sent);
      let hits = 0;
      for (const t of new Set(toks)) {
        if (topTerms.has(t)) hits++;
      }
      candidates.push({
        text: sent,
        pageNumber: page.pageNumber,
        score: toks.length > 0 ? hits / Math.sqrt(toks.length) : 0,
      });
    }
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, maxBullets)
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .map(({ text, pageNumber }) => ({ text, pageNumber }));
}

export function formatAnswerMarkdown(record: {
  question: string;
  answer: string;
  citations: ScoredPassage[];
}): string {
  const lines = [`### ${record.question}`, '', record.answer];
  if (record.citations.length > 0) {
    lines.push('', 'Sources:');
    for (let i = 0; i < record.citations.length; i++) {
      const c = record.citations[i];
      const num = c.citationIndex ?? i + 1;
      lines.push(`- [${num}] ${c.docTitle} (page ${c.pageNumber}, score ${c.score.toFixed(2)})`);
    }
  }
  return lines.join('\n');
}

export function validateWorkspaceBackup(raw: unknown): {
  ok: true;
  documents: StudyDocument[];
  minRelevance?: number;
} | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Backup file must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.documents)) {
    return { ok: false, error: 'Backup file is missing a documents array.' };
  }
  if (obj.documents.length > 100) {
    return { ok: false, error: 'Backup exceeds the maximum of 100 documents.' };
  }

  const sanitized: StudyDocument[] = [];
  for (let i = 0; i < obj.documents.length; i++) {
    const d = obj.documents[i] as Record<string, unknown>;
    if (!d || typeof d !== 'object') continue;
    const title = typeof d.title === 'string' ? d.title.trim().slice(0, 160) : '';
    const filename = typeof d.filename === 'string' ? d.filename.trim().slice(0, 160) : 'notes.md';
    const format =
      d.format === 'pdf' ||
      d.format === 'txt' ||
      d.format === 'docx' ||
      d.format === 'doc' ||
      d.format === 'pptx'
        ? d.format
        : 'md';
    if (!title || !Array.isArray(d.pages)) continue;

    const pages: DocumentPage[] = [];
    for (const p of d.pages.slice(0, 120)) {
      if (!p || typeof p !== 'object') continue;
      const po = p as Record<string, unknown>;
      const text = typeof po.text === 'string' ? po.text.trim() : '';
      const pageNumber = Number.isInteger(po.pageNumber) && (po.pageNumber as number) > 0
        ? (po.pageNumber as number)
        : pages.length + 1;
      if (text) pages.push({ pageNumber, text });
    }
    if (pages.length === 0) continue;

    const doc: StudyDocument = {
      id: typeof d.id === 'string' && d.id.trim() ? d.id.trim().slice(0, 80) : `import-${Date.now()}-${i}`,
      title,
      filename,
      format,
      pages,
      wordCount: countWords(pages.map((p) => p.text).join(' ')),
      chunkCount: 0,
      uploadedAt: typeof d.uploadedAt === 'string' ? d.uploadedAt : new Date().toISOString(),
      enabled: typeof d.enabled === 'boolean' ? d.enabled : true,
    };
    doc.chunkCount = chunkDocument(doc).length;
    sanitized.push(doc);
  }

  if (sanitized.length === 0) {
    return { ok: false, error: 'No valid documents were found in the backup file.' };
  }

  const threshold =
    typeof obj.minRelevance === 'number' && obj.minRelevance >= 0.05 && obj.minRelevance <= 0.75
      ? Number(obj.minRelevance.toFixed(2))
      : undefined;

  return { ok: true, documents: sanitized, minRelevance: threshold };
}

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Produces an Anki-compatible Front/Back CSV with formula neutralization.
 */
export function formatQuizCardsCsv(cards: QuizCard[]): string {
  const rows = ['Front,Back,Source'];
  for (const card of cards) {
    const front = escapeCsvCell(card.prompt);
    const back = escapeCsvCell(`${card.answer} — ${card.sourceSentence}`);
    const source = escapeCsvCell(`${card.docTitle} (page ${card.pageNumber})`);
    rows.push(`${front},${back},${source}`);
  }
  return rows.join('\n');
}

/**
 * Deterministic normalized content fingerprint for duplicate document detection.
 */
export function computeDocumentFingerprint(pages: Pick<DocumentPage, 'text'>[]): string {
  const normalized = pages
    .map((p) => p.text)
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  const hashA = fnv1aHash(normalized).toString(16).padStart(8, '0');
  const hashB = fnv1aHash(`${normalized.length}:${normalized.slice(0, 240)}:${normalized.slice(-240)}`)
    .toString(16)
    .padStart(8, '0');
  return `${hashA}-${hashB}-${normalized.length}`;
}

/**
 * Exports a full Q&A study session as a single Markdown document.
 */
export function formatHistoryMarkdown(
  records: Array<{
    question: string;
    answer: string;
    citations: ScoredPassage[];
    status: string;
    createdAt: string;
  }>,
): string {
  const header = [
    '# StudySage Study Session',
    '',
    `Exported ${records.length} ${records.length === 1 ? 'answer' : 'answers'}.`,
    '',
    '---',
  ];
  const sections = records.map((record) => {
    const block = formatAnswerMarkdown(record);
    return `${block}\n\n_Status: ${record.status}_`;
  });
  return [...header, '', sections.join('\n\n---\n\n')].join('\n');
}

/**
 * Formats seconds into compact human-readable uptime (e.g. "42s", "3m 12s", "2h 05m").
 */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `${m}m ${String(remS).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${String(remM).padStart(2, '0')}m`;
}

/**
 * Generates targeted study-guide exam questions directly from a document's top key terms.
 */
export function buildStudyGuideQuestions(
  doc: Pick<StudyDocument, 'title' | 'pages'>,
  maxQuestions = 4,
): string[] {
  const terms = extractKeyTerms(doc, 10);
  const templates = [
    (t: string) => `What role does ${t} play according to ${doc.title}?`,
    (t: string) => `How do these notes explain or define ${t}?`,
    (t: string) => `Why is ${t} important in the context of ${doc.title}?`,
    (t: string) => `Summarize the key facts about ${t} from this document.`,
  ];

  const questions: string[] = [];
  for (let i = 0; i < Math.min(terms.length, maxQuestions); i++) {
    questions.push(templates[i % templates.length](terms[i].term));
  }
  return questions;
}




