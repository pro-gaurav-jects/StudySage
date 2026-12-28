import { buildDocumentSummary, extractKeyTerms } from './rag';
import type { AnswerRecord, QuizCard, StudyDocument } from '../types';

export interface CornellCue {
  term: string;
  count: number;
  pageNumber: number;
  prompt: string;
}

export interface CornellNotes {
  cues: CornellCue[];
  notes: { text: string; pageNumber: number }[];
  summary: string;
}

/** Estimate reading duration at a steady academic pace (~200 wpm). */
export function estimateReadingMinutes(wordCount: number): number {
  if (!Number.isFinite(wordCount) || wordCount <= 0) return 0;
  return Math.max(1, Math.ceil(wordCount / 200));
}

/**
 * Build a Cornell Note-taking sheet (Cue column, Core Notes, Synthesis Summary)
 * directly from a document's indexed pages.
 */
export function buildCornellNotes(doc: StudyDocument, maxCues = 5): CornellNotes {
  const keyTerms = extractKeyTerms(doc, maxCues);
  const summaryLines = buildDocumentSummary(doc, 4);

  const cues: CornellCue[] = keyTerms.map(({ term, count }) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    const matchingPage = doc.pages.find((p) => regex.test(p.text))?.pageNumber ?? 1;
    return {
      term,
      count,
      pageNumber: matchingPage,
      prompt: `Explain "${term}" in the context of ${doc.title}.`,
    };
  });

  const summary =
    summaryLines.length > 0
      ? summaryLines.slice(0, 2).map((line) => line.text).join(' ')
      : '';

  return {
    cues,
    notes: summaryLines,
    summary,
  };
}

/** Render Cornell notes as clean Markdown suitable for Notion, Obsidian, or printing. */
export function formatCornellMarkdown(docTitle: string, cornell: CornellNotes): string {
  const lines: string[] = [
    `# Cornell Notes — ${docTitle}`,
    '',
    '## Cues & Key Terms',
    ...cornell.cues.map((c) => `- **${c.term}** (p. ${c.pageNumber}) — ${c.prompt}`),
    '',
    '## Core Notes',
    ...cornell.notes.map((n) => `- ${n.text} *(p. ${n.pageNumber})*`),
    '',
    '## Synthesis Summary',
    cornell.summary || 'No summary extracted yet.',
  ];
  return lines.join('\n');
}

/**
 * Compute consecutive active study days ending today (or yesterday so the
 * streak remains alive before today's first action).
 */
export function computeStudyStreak(activityDates: string[], todayIso: string): number {
  const validDates = new Set(
    activityDates
      .map((d) => d.slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
  );
  if (validDates.size === 0) return 0;

  const parseDay = (iso: string): Date => {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const formatDay = (date: Date): string => date.toISOString().slice(0, 10);

  let cursor = parseDay(todayIso);
  if (!validDates.has(formatDay(cursor))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (!validDates.has(formatDay(cursor))) return 0;
  }

  let streak = 0;
  while (validDates.has(formatDay(cursor))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

/** Convert a cited Q&A record into a custom SM-2 flashcard. */
export function answerToFlashcard(record: AnswerRecord): QuizCard {
  const primaryCitation = record.citations[0];
  const cleanAnswer = record.answer.replace(/\s*\[\d+\]/g, '').trim();
  const sourceSentence = primaryCitation?.text ?? cleanAnswer;
  return {
    id: `custom-card-${record.id}`,
    prompt: record.question.trim(),
    answer: cleanAnswer,
    options: [cleanAnswer],
    sourceSentence,
    docTitle: primaryCitation?.docTitle ?? 'Saved answer',
    pageNumber: primaryCitation?.pageNumber ?? 1,
    isCustom: true,
    sourceAnswerId: record.id,
  };
}
