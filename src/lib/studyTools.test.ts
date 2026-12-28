import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answerToFlashcard,
  buildCornellNotes,
  computeStudyStreak,
  estimateReadingMinutes,
  formatCornellMarkdown,
} from './studyTools';
import type { AnswerRecord, StudyDocument } from '../types';

const SAMPLE_DOC: StudyDocument = {
  id: 'doc-bio',
  title: 'Cellular Respiration',
  filename: 'bio-ch5.md',
  format: 'md',
  wordCount: 45,
  chunkCount: 2,
  uploadedAt: '2026-12-20T10:00:00Z',
  enabled: true,
  pages: [
    {
      pageNumber: 1,
      text: 'Cellular respiration breaks down glucose in the mitochondria to produce ATP. Glycolysis happens first in the cytoplasm and produces pyruvate.',
    },
    {
      pageNumber: 2,
      text: 'The citric acid cycle and oxidative phosphorylation inside the mitochondria generate most cellular ATP using oxygen.',
    },
  ],
};

test('estimateReadingMinutes returns minimum 1 minute for non-empty notes', () => {
  assert.equal(estimateReadingMinutes(0), 0);
  assert.equal(estimateReadingMinutes(45), 1);
  assert.equal(estimateReadingMinutes(200), 1);
  assert.equal(estimateReadingMinutes(420), 3);
});

test('buildCornellNotes and formatCornellMarkdown create structured cue/note/summary sections', () => {
  const cornell = buildCornellNotes(SAMPLE_DOC, 3);
  assert.ok(cornell.cues.length > 0);
  assert.ok(cornell.notes.length > 0);
  assert.ok(cornell.summary.length > 0);
  assert.ok(cornell.cues[0].prompt.includes(SAMPLE_DOC.title));

  const md = formatCornellMarkdown(SAMPLE_DOC.title, cornell);
  assert.ok(md.includes('# Cornell Notes — Cellular Respiration'));
  assert.ok(md.includes('## Cues & Key Terms'));
  assert.ok(md.includes('## Core Notes'));
  assert.ok(md.includes('## Synthesis Summary'));
});

test('computeStudyStreak counts consecutive active days ending today or yesterday', () => {
  assert.equal(computeStudyStreak([], '2026-12-28'), 0);
  assert.equal(
    computeStudyStreak(['2026-12-28T09:00:00Z', '2026-12-28T15:00:00Z', '2026-12-27', '2026-12-26'], '2026-12-28'),
    3,
  );
  // Streak stays alive if last activity was yesterday
  assert.equal(computeStudyStreak(['2026-12-27', '2026-12-26'], '2026-12-28'), 2);
  // Gap resets streak
  assert.equal(computeStudyStreak(['2026-12-25', '2026-12-24'], '2026-12-28'), 0);
});

test('answerToFlashcard strips inline citation markers and preserves provenance', () => {
  const record: AnswerRecord = {
    id: 'ans-42',
    question: 'Where does glycolysis happen?',
    answer: 'Glycolysis happens in the cytoplasm [1].',
    status: 'grounded',
    providerUsed: 'extractive',
    citedIndices: [1],
    thresholdUsed: 0.24,
    createdAt: '2026-12-28T10:00:00Z',
    citations: [
      {
        id: 'c1',
        docId: 'doc-bio',
        docTitle: 'Cellular Respiration',
        filename: 'bio-ch5.md',
        pageNumber: 1,
        chunkIndex: 0,
        text: 'Glycolysis happens first in the cytoplasm and produces pyruvate.',
        embedding: [],
        cosine: 0.7,
        bm25: 0.8,
        score: 0.74,
        citationIndex: 1,
      },
    ],
  };

  const card = answerToFlashcard(record);
  assert.equal(card.id, 'custom-card-ans-42');
  assert.equal(card.isCustom, true);
  assert.equal(card.answer, 'Glycolysis happens in the cytoplasm.');
  assert.equal(card.docTitle, 'Cellular Respiration');
  assert.equal(card.pageNumber, 1);
  assert.equal(card.sourceAnswerId, 'ans-42');
});
