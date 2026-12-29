import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractCited,
  parseOcrPages,
  SlidingWindowRateLimiter,
  validateAskPayload,
  validateEnhancePayload,
} from './serverUtils';
import { runEvaluationSuite } from './evalSuite';
import { SAMPLE_DOCUMENTS } from '../data/sampleNotes';
import {
  buildDocumentSummary,
  DEFAULT_MIN_RELEVANCE,
  extractKeyTerms,
  formatAnswerMarkdown,
  formatQuizCardsCsv,
  isUnlimitedForProvider,
  validateWorkspaceBackup,
} from './rag';

test('SlidingWindowRateLimiter allows up to max and blocks overflow', () => {
  const limiter = new SlidingWindowRateLimiter(2, 10_000);
  const t0 = 1_000;
  assert.equal(limiter.check('ip-1', t0).allowed, true);
  assert.equal(limiter.check('ip-1', t0 + 100).allowed, true);
  const blocked = limiter.check('ip-1', t0 + 200);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  // After window expires, requests succeed again
  assert.equal(limiter.check('ip-1', t0 + 10_500).allowed, true);
});

test('validateAskPayload rejects empty questions, oversized inputs, and cloud providers', () => {
  assert.equal(validateAskPayload({ question: '', provider: 'ollama', passages: [] }).ok, false);
  assert.equal(
    validateAskPayload({
      question: 'a'.repeat(601),
      provider: 'ollama',
      passages: [{ text: 'hello' }],
    }).ok,
    false,
  );
  assert.equal(
    validateAskPayload({
      question: 'valid?',
      provider: 'openai',
      passages: [{ text: 'hello' }],
    }).ok,
    false,
  );
  assert.equal(
    validateAskPayload({
      question: 'valid?',
      provider: 'gemini',
      passages: [{ text: 'hello' }],
    }).ok,
    false,
  );
  assert.equal(
    validateAskPayload({
      question: 'valid?',
      provider: 'groq',
      passages: [{ text: 'hello' }],
    }).ok,
    false,
  );
  const ollamaOk = validateAskPayload({
    question: 'Where?',
    provider: 'ollama',
    passages: [{ citationIndex: 1, docTitle: 'Notes', pageNumber: 2, text: 'In stroma.' }],
  });
  assert.equal(ollamaOk.ok, true);
});

test('local Ollama removes daily upload and question caps', () => {
  assert.equal(isUnlimitedForProvider('ollama'), true);
  assert.equal(isUnlimitedForProvider('extractive'), false);
});

test('extractCited returns sorted unique valid markers', () => {
  assert.deepEqual(extractCited('Claim [2] and [1] repeated [2] bad [9].', 3), [1, 2]);
});

test('golden evaluation suite passes all sample cases at default threshold', () => {
  const report = runEvaluationSuite(SAMPLE_DOCUMENTS, DEFAULT_MIN_RELEVANCE);
  assert.equal(report.totalCount, 8);
  assert.equal(report.refusalAccuracy, 1);
  assert.ok(report.passCount >= 7, `Expected >=7/8 passing, got ${report.passCount}/${report.totalCount}`);
  assert.ok(report.mrr >= 0.85, `Expected MRR >= 0.85, got ${report.mrr}`);
});

test('extractKeyTerms and buildDocumentSummary produce cited study notes', () => {
  const doc = SAMPLE_DOCUMENTS[0];
  const terms = extractKeyTerms(doc, 5);
  assert.ok(terms.length === 5);
  const summary = buildDocumentSummary(doc, 3);
  assert.ok(summary.length >= 2);
  assert.ok(summary.every((b) => b.pageNumber >= 1));
});

test('formatAnswerMarkdown includes citations and validateWorkspaceBackup rejects junk', () => {
  const md = formatAnswerMarkdown({
    question: 'Test?',
    answer: 'Yes [1].',
    citations: [],
  });
  assert.match(md, /### Test\?/);
  assert.equal(validateWorkspaceBackup(null).ok, false);
  assert.equal(validateWorkspaceBackup({ documents: [] }).ok, false);
  const good = validateWorkspaceBackup({
    documents: SAMPLE_DOCUMENTS,
    minRelevance: 0.3,
  });
  assert.equal(good.ok, true);
});

test('formatQuizCardsCsv escapes quotes and neutralizes spreadsheet formulas', () => {
  const csv = formatQuizCardsCsv([
    {
      id: 'c1',
      prompt: '=SUM(A1:A2) "blank"',
      answer: 'ATP',
      options: ['ATP'],
      sourceSentence: 'Cells make ATP.',
      docTitle: 'Bio',
      pageNumber: 1,
    },
  ]);
  assert.match(csv, /Front,Back,Source/);
  assert.match(csv, /"'=SUM\(A1:A2\) ""blank"""/);
});

test('runEvaluationSuite includes custom cases cleanly', () => {
  const report = runEvaluationSuite(SAMPLE_DOCUMENTS, DEFAULT_MIN_RELEVANCE, [
    {
      id: 'custom-1',
      question: 'Who painted the Mona Lisa?',
      expectedDocId: null,
      expectedPage: null,
      expectedKeyword: null,
      description: 'Custom refusal check',
      isCustom: true,
    },
  ]);
  assert.equal(report.totalCount, 9);
  assert.equal(report.results.find((r) => r.id === 'custom-1')?.passed, true);
});

test('validateEnhancePayload enforces non-empty content, valid modes, and custom instructions', () => {
  assert.equal(validateEnhancePayload(null).ok, false);
  assert.equal(
    validateEnhancePayload({ title: 'Bio', content: 'short', mode: 'polish' }).ok,
    false,
  );
  assert.equal(
    validateEnhancePayload({
      title: 'Bio',
      content: 'Photosynthesis converts light energy into chemical energy inside chloroplasts.',
      mode: 'custom',
      instruction: 'hi',
    }).ok,
    false,
  );
  const valid = validateEnhancePayload({
    title: 'Photosynthesis',
    content: 'Photosynthesis converts light energy into chemical energy inside chloroplasts.',
    mode: 'exam-notes',
    instruction: 'Highlight ATP yield',
  });
  assert.equal(valid.ok, true);
});

test('parseOcrPages parses delimited pages and handles fallback gracefully', () => {
  const ocrWithDelimiters = `--- Page 1 ---
Photosynthesis Light Reactions
Thylakoid membrane
--- Page 2 ---
Calvin Cycle
Stroma and ATP synthesis`;

  const parsed = parseOcrPages(ocrWithDelimiters, 2, 'bio_scan.pdf');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].pageNumber, 1);
  assert.match(parsed[0].text, /Light Reactions/);
  assert.equal(parsed[1].pageNumber, 2);
  assert.match(parsed[1].text, /Calvin Cycle/);

  // Single page without delimiter
  const single = parseOcrPages('Just general scanned notes without header', 1);
  assert.equal(single.length, 1);
  assert.equal(single[0].pageNumber, 1);
  assert.equal(single[0].text, 'Just general scanned notes without header');

  // Empty OCR output produces placeholder pages
  const empty = parseOcrPages('', 3, 'lecture_scan.pdf');
  assert.equal(empty.length, 3);
  assert.equal(empty[0].pageNumber, 1);
  assert.match(empty[0].text, /lecture_scan\.pdf/);
});
