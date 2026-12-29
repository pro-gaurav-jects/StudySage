import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQaPdfData, parseEnhancedPdfBlocks, sanitizePdfText } from './pdfExport';
import type { AnswerRecord } from '../types';

test('sanitizePdfText normalizes smart punctuation for built-in PDF fonts', () => {
  const cleaned = sanitizePdfText('“Photosynthesis” — plant’s energy · ATP → NADPH…');
  assert.equal(cleaned, '"Photosynthesis" - plant\'s energy | ATP -> NADPH...');
});

test('parseEnhancedPdfBlocks parses headings, bullets, and paragraphs cleanly', () => {
  const blocks = parseEnhancedPdfBlocks(
    '# Cell Biology\n\n## Light Reactions\n- **ATP** and NADPH are produced.\n\nOccurs inside the **thylakoid** membrane.',
  );
  assert.deepEqual(blocks, [
    { kind: 'h1', text: 'Cell Biology' },
    { kind: 'h2', text: 'Light Reactions' },
    { kind: 'bullet', text: 'ATP and NADPH are produced.' },
    { kind: 'paragraph', text: 'Occurs inside the thylakoid membrane.' },
  ]);
});

test('buildQaPdfData orders questions chronologically and counts cited vs refused', () => {
  const records: AnswerRecord[] = [
    {
      id: 'ans-2',
      question: 'Best sourdough recipe?',
      answer: 'I could not find passages in your notes.',
      status: 'refused',
      providerUsed: 'extractive',
      citations: [],
      citedIndices: [],
      thresholdUsed: 0.24,
      createdAt: '2026-12-28T11:00:00Z',
    },
    {
      id: 'ans-1',
      question: 'Where do light-dependent reactions happen?',
      answer: 'On the thylakoid membrane [1].',
      status: 'grounded',
      providerUsed: 'gemini',
      latencyMs: 1200,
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
          cosine: 0.62,
          bm25: 1.0,
          score: 0.77,
          citationIndex: 1,
        },
      ],
      citedIndices: [1],
      thresholdUsed: 0.24,
      createdAt: '2026-12-28T10:00:00Z',
    },
  ];

  const data = buildQaPdfData(records, '2026-12-28T12:00:00Z');
  assert.equal(data.sections.length, 2);
  assert.equal(data.sections[0].index, 1);
  assert.equal(data.sections[0].question, 'Where do light-dependent reactions happen?');
  assert.match(data.sections[0].metaLine, /Google Gemini/);
  assert.match(data.sections[0].metaLine, /1200 ms/);
  assert.equal(data.sections[0].sources[0], '[1] Photosynthesis Notes (page 1, score 0.77)');
  assert.equal(data.sections[1].index, 2);
  assert.equal(data.sections[1].status, 'refused');
  assert.match(data.summaryLine, /Answered with notes: 1 \| Refused honestly: 1/);
});
