import { chunkDocument, countWords } from '../lib/rag';
import type { AnswerRecord, DocumentFormat, DocumentPage, StudyDocument } from '../types';
import { buildExtractiveAnswer, buildIndex, DEFAULT_MIN_RELEVANCE, retrievePassages } from '../lib/rag';

function buildDoc(
  id: string,
  title: string,
  filename: string,
  format: DocumentFormat,
  uploadedAt: string,
  pages: DocumentPage[],
): StudyDocument {
  const fullText = pages.map((p) => p.text).join('\n\n');
  const wordCount = countWords(fullText);
  const base: StudyDocument = {
    id,
    title,
    filename,
    format,
    pages,
    wordCount,
    chunkCount: 0,
    uploadedAt,
    enabled: true,
    isSample: true,
  };
  base.chunkCount = chunkDocument(base).length;
  return base;
}

export const SAMPLE_DOCUMENTS: StudyDocument[] = [
  buildDoc(
    'sample-photosynthesis',
    'Photosynthesis & Cellular Energy',
    'sample-notes.pdf',
    'pdf',
    '2026-12-20T09:15:00Z',
    [
      {
        pageNumber: 1,
        text: 'Photosynthesis converts light energy into chemical energy inside chloroplasts, producing glucose and oxygen from carbon dioxide and water. The light-dependent reactions happen on the thylakoid membrane, where chlorophyll absorbs photons to drive electron transport. These reactions split water molecules through photolysis, releasing oxygen as a byproduct and producing ATP and NADPH to power the subsequent dark reactions.',
      },
      {
        pageNumber: 2,
        text: 'The Calvin cycle, also known as the light-independent reactions, takes place in the stroma surrounding the thylakoids. During carbon fixation, the enzyme RuBisCO attaches carbon dioxide to a five-carbon sugar called RuBP. ATP and NADPH supplied by the thylakoid membrane then reduce the intermediate molecules to synthesize G3P, a three-carbon sugar used to assemble glucose and regenerate RuBP.',
      },
      {
        pageNumber: 3,
        text: 'Limiting factors determine the maximum rate of photosynthesis at any given moment. The three primary limiting factors are light intensity, carbon dioxide concentration, and ambient temperature. At low light levels, increasing light intensity accelerates the rate linearly until another factor—such as CO2 availability or enzyme saturation at high temperatures—becomes the bottleneck. Beyond the optimum temperature, photosynthetic enzymes begin to denature and the overall reaction rate drops sharply.',
      },
    ],
  ),
  buildDoc(
    'sample-os-ch4',
    'CPU Scheduling & Deadlocks',
    'operating-systems-ch4.md',
    'md',
    '2026-12-24T14:30:00Z',
    [
      {
        pageNumber: 1,
        text: 'Round-robin scheduling assigns every runnable process a fixed time quantum, usually between 10 and 100 milliseconds. If a process does not finish before its quantum expires, the scheduler preempts it and moves it to the back of the ready queue. Shorter quanta improve interactive responsiveness, while overly small quanta waste CPU cycles on frequent context switching overhead.',
      },
      {
        pageNumber: 2,
        text: 'A deadlock occurs only when four Coffman conditions hold simultaneously: mutual exclusion, hold and wait, no preemption, and circular wait. Operating systems prevent deadlocks by breaking at least one condition—for example, enforcing a global lock ordering eliminates circular wait. Alternatively, detection algorithms build a wait-for graph and periodically search for cycles before aborting or rolling back a victim process.',
      },
    ],
  ),
];

export const SUGGESTED_QUESTIONS: { label: string; question: string; hint: string }[] = [
  {
    label: 'Light-dependent reactions',
    question: 'Where do the light-dependent reactions happen and what do they produce?',
    hint: 'README example · cites page 1',
  },
  {
    label: 'Limiting factors',
    question: 'What are the limiting factors that control photosynthesis?',
    hint: 'Sample notes · cites page 3',
  },
  {
    label: 'Deadlock conditions',
    question: 'Which four conditions must hold for a deadlock to occur?',
    hint: 'OS Chapter 4 · cites page 2',
  },
  {
    label: 'Test honest refusal',
    question: 'What is the best recipe for sourdough bread?',
    hint: 'Off-topic · zero citations',
  },
];

export function buildInitialHistory(): AnswerRecord[] {
  const seedQuestion = 'Where do the light-dependent reactions happen and what do they produce?';
  const index = buildIndex(SAMPLE_DOCUMENTS);
  const { matched } = retrievePassages(seedQuestion, index, 4, DEFAULT_MIN_RELEVANCE);
  const extractive = buildExtractiveAnswer(seedQuestion, matched);

  return [
    {
      id: 'seed-answer-1',
      question: seedQuestion,
      answer: extractive.answer,
      status: extractive.status,
      providerUsed: 'extractive',
      citations: matched,
      citedIndices: extractive.citedIndices,
      thresholdUsed: DEFAULT_MIN_RELEVANCE,
      createdAt: '2026-12-28T10:30:00Z',
    },
  ];
}
