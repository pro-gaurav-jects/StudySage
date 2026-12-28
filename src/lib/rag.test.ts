import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExtractiveAnswer,
  buildStudyGuideQuestions,
  chunkDocument,
  computeDocumentFingerprint,
  extractCitedIndices,
  formatDuration,
  formatHistoryMarkdown,
  generateQuizCards,
  hashEmbed,
  parseTextIntoPages,
  retrievePassages,
  splitSentences,
} from './rag';
import type { StudyDocument } from '../types';

const sampleDoc: StudyDocument = {
  id: 'doc-bio',
  title: 'Photosynthesis Notes',
  filename: 'sample-notes.pdf',
  format: 'pdf',
  wordCount: 95,
  chunkCount: 0,
  uploadedAt: '2026-12-01T10:00:00Z',
  enabled: true,
  pages: [
    {
      pageNumber: 1,
      text: 'The light-dependent reactions occur on the thylakoid membrane inside chloroplasts. Chlorophyll absorbs photons to split water molecules, releasing oxygen and producing ATP and NADPH for the next stage.',
    },
    {
      pageNumber: 2,
      text: 'Limiting factors control the overall rate of photosynthesis. Light intensity, carbon dioxide concentration, and temperature act as primary bottlenecks when any single factor falls below its optimum level.',
    },
  ],
};

test('hashEmbed is deterministic and unit normalized', () => {
  const v1 = hashEmbed('thylakoid membrane ATP NADPH');
  const v2 = hashEmbed('thylakoid membrane ATP NADPH');
  assert.deepEqual(v1, v2);
  const mag = Math.sqrt(v1.reduce((acc, x) => acc + x * x, 0));
  assert.ok(Math.abs(mag - 1) < 1e-6);
});

test('chunkDocument preserves page numbers across passages', () => {
  const chunks = chunkDocument(sampleDoc, 160, 1);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.some((c) => c.pageNumber === 1));
  assert.ok(chunks.some((c) => c.pageNumber === 2));
});

test('retrievePassages ranks thylakoid page 1 first for light-dependent query', () => {
  const chunks = chunkDocument(sampleDoc);
  const { matched } = retrievePassages(
    'Where do the light-dependent reactions happen and what do they produce?',
    chunks,
  );
  assert.ok(matched.length >= 1);
  assert.equal(matched[0].pageNumber, 1);
  assert.match(matched[0].text, /thylakoid/i);
});

test('retrievePassages refuses off-topic query with zero citations', () => {
  const chunks = chunkDocument(sampleDoc);
  const { matched } = retrievePassages('What is the best recipe for sourdough bread?', chunks);
  assert.equal(matched.length, 0);
  const result = buildExtractiveAnswer('What is the best recipe for sourdough bread?', matched);
  assert.equal(result.status, 'refused');
  assert.deepEqual(result.citedIndices, []);
});

test('extractCitedIndices filters out-of-range citation numbers', () => {
  assert.deepEqual(extractCitedIndices('ATP is formed [1] and verified [2] not [9].', 2), [1, 2]);
  assert.deepEqual(extractCitedIndices('Answer with no markers.', 2), []);
});

test('parseTextIntoPages splits on explicit horizontal dividers', () => {
  const pages = parseTextIntoPages('Page one text.\n---\nPage two text.');
  assert.equal(pages.length, 2);
  assert.equal(pages[0].pageNumber, 1);
  assert.equal(pages[1].pageNumber, 2);
});

test('splitSentences breaks multi-sentence passages cleanly', () => {
  const sents = splitSentences(
    'First sentence explains light. Second sentence names ATP and NADPH! Third mentions oxygen.',
  );
  assert.equal(sents.length, 3);
  assert.equal(sents[0], 'First sentence explains light.');
});

test('generateQuizCards produces fill-in-the-blank cards with source reveal', () => {
  const chunks = chunkDocument(sampleDoc);
  const cards = generateQuizCards(chunks, 3);
  assert.ok(cards.length >= 2);
  assert.ok(cards[0].prompt.includes('________'));
  assert.ok(cards[0].options.includes(cards[0].answer));
  assert.ok(cards[0].pageNumber >= 1);
});

test('computeDocumentFingerprint normalizes whitespace and casing for duplicate detection', () => {
  const fp1 = computeDocumentFingerprint([{ text: 'Thylakoid   membrane\nATP' }]);
  const fp2 = computeDocumentFingerprint([{ text: 'thylakoid membrane atp' }]);
  const fp3 = computeDocumentFingerprint([{ text: 'Calvin cycle in the stroma' }]);
  assert.equal(fp1, fp2);
  assert.notEqual(fp1, fp3);
});

test('formatHistoryMarkdown includes all answers, statuses, and citation sources', () => {
  const md = formatHistoryMarkdown([
    {
      question: 'Where do light reactions occur?',
      answer: 'On the thylakoid membrane [1].',
      status: 'grounded',
      createdAt: '2026-12-28T10:00:00Z',
      citations: [
        {
          id: 'c1',
          docId: 'doc-bio',
          docTitle: 'Photosynthesis Notes',
          filename: 'sample-notes.pdf',
          pageNumber: 1,
          chunkIndex: 0,
          text: 'Thylakoid membrane.',
          embedding: [],
          cosine: 0.7,
          bm25: 0.9,
          score: 0.78,
          citationIndex: 1,
        },
      ],
    },
  ]);
  assert.match(md, /# StudySage Study Session/);
  assert.match(md, /### Where do light reactions occur\?/);
  assert.match(md, /\[1\] Photosynthesis Notes \(page 1, score 0\.78\)/);
  assert.match(md, /_Status: grounded_/);
});

test('formatDuration renders readable seconds, minutes, and hours', () => {
  assert.equal(formatDuration(42), '42s');
  assert.equal(formatDuration(75), '1m 15s');
  assert.equal(formatDuration(3720), '1h 02m');
});

test('buildStudyGuideQuestions creates targeted questions from document terms', () => {
  const questions = buildStudyGuideQuestions(sampleDoc, 3);
  assert.equal(questions.length, 3);
  assert.ok(questions.every((q) => q.endsWith('?')));
});

