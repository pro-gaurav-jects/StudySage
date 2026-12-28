import { buildIndex, retrievePassages } from './rag';
import type { EvalCase, EvalCaseResult, EvalReport, StudyDocument } from '../types';

export const GOLDEN_EVAL_CASES: EvalCase[] = [
  {
    id: 'eval-thylakoid',
    question: 'Where do the light-dependent reactions happen and what do they produce?',
    expectedDocId: 'sample-photosynthesis',
    expectedPage: 1,
    expectedKeyword: 'thylakoid',
    description: 'README reference question maps to page 1 thylakoid passage',
  },
  {
    id: 'eval-calvin',
    question: 'Which enzyme fixes carbon dioxide during the Calvin cycle in the stroma?',
    expectedDocId: 'sample-photosynthesis',
    expectedPage: 2,
    expectedKeyword: 'RuBisCO',
    description: 'Calvin cycle enzyme maps to page 2',
  },
  {
    id: 'eval-limiting',
    question: 'What are the limiting factors that control photosynthesis?',
    expectedDocId: 'sample-photosynthesis',
    expectedPage: 3,
    expectedKeyword: 'limiting factors',
    description: 'Limiting factors query maps to page 3',
  },
  {
    id: 'eval-round-robin',
    question: 'How does round-robin scheduling handle a process whose time quantum expires?',
    expectedDocId: 'sample-os-ch4',
    expectedPage: 1,
    expectedKeyword: 'preempts',
    description: 'CPU scheduling quantum maps to OS notes page 1',
  },
  {
    id: 'eval-deadlock',
    question: 'Which four Coffman conditions must hold for a deadlock to occur?',
    expectedDocId: 'sample-os-ch4',
    expectedPage: 2,
    expectedKeyword: 'circular wait',
    description: 'Deadlock conditions map to OS notes page 2',
  },
  {
    id: 'eval-refusal-bread',
    question: 'What is the best recipe for sourdough bread?',
    expectedDocId: null,
    expectedPage: null,
    expectedKeyword: null,
    description: 'Unrelated cooking question must be refused',
  },
  {
    id: 'eval-refusal-weather',
    question: 'What is the weather forecast in Tokyo tomorrow?',
    expectedDocId: null,
    expectedPage: null,
    expectedKeyword: null,
    description: 'Real-time weather question must be refused',
  },
  {
    id: 'eval-refusal-finance',
    question: 'How do I calculate compound interest on a mortgage?',
    expectedDocId: null,
    expectedPage: null,
    expectedKeyword: null,
    description: 'Out-of-domain finance question must be refused',
  },
];

export function runEvaluationSuite(
  sampleDocs: StudyDocument[],
  minRelevance: number,
  extraCases: EvalCase[] = [],
): EvalReport {
  const index = buildIndex(sampleDocs.map((d) => ({ ...d, enabled: true })));
  const allCases = [...GOLDEN_EVAL_CASES, ...extraCases];
  const results: EvalCaseResult[] = [];

  let passCount = 0;
  let mrrSum = 0;
  let positiveTotal = 0;
  let refusalTotal = 0;
  let refusalCorrect = 0;

  for (const tc of allCases) {
    const { matched } = retrievePassages(tc.question, index, 4, minRelevance);
    const isRefusalCase = tc.expectedDocId === null;

    if (isRefusalCase) {
      refusalTotal++;
      const passed = matched.length === 0;
      if (passed) {
        passCount++;
        refusalCorrect++;
      }
      results.push({
        ...tc,
        passed,
        actualStatus: matched.length === 0 ? 'refused' : 'cited',
        topDocId: matched[0]?.docId ?? null,
        topPage: matched[0]?.pageNumber ?? null,
        topScore: matched[0]?.score ?? 0,
        reciprocalRank: 0,
      });
    } else {
      positiveTotal++;
      let rank = 0;
      for (let i = 0; i < matched.length; i++) {
        const m = matched[i];
        const docOk = m.docId === tc.expectedDocId;
        const pageOk = m.pageNumber === tc.expectedPage;
        const kwOk = !tc.expectedKeyword || m.text.toLowerCase().includes(tc.expectedKeyword.toLowerCase());
        if (docOk && pageOk && kwOk) {
          rank = i + 1;
          break;
        }
      }
      const rr = rank > 0 ? 1 / rank : 0;
      mrrSum += rr;
      const passed = rank === 1;
      if (passed) passCount++;
      results.push({
        ...tc,
        passed,
        actualStatus: matched.length === 0 ? 'refused' : 'cited',
        topDocId: matched[0]?.docId ?? null,
        topPage: matched[0]?.pageNumber ?? null,
        topScore: matched[0]?.score ?? 0,
        reciprocalRank: Number(rr.toFixed(2)),
      });
    }
  }

  return {
    results,
    passCount,
    totalCount: allCases.length,
    mrr: positiveTotal > 0 ? Number((mrrSum / positiveTotal).toFixed(2)) : 0,
    refusalAccuracy: refusalTotal > 0 ? Number((refusalCorrect / refusalTotal).toFixed(2)) : 1,
    thresholdUsed: minRelevance,
  };
}
