import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMatchPairs,
  buildMemoryCardsFromDocuments,
  formatMemoryCardsCsv,
  isMatchingTilePair,
  validateMemoryCardInput,
} from './memoryCards';
import type { MemoryCard, StudyDocument } from '../types';

test('validateMemoryCardInput rejects empty front/back and trims clean values', () => {
  assert.ok(validateMemoryCardInput('   ', 'Answer', 'Bio').error);
  assert.ok(validateMemoryCardInput('Term', '', 'Bio').error);
  const ok = validateMemoryCardInput('  ATP  ', '  Energy currency of the cell.  ', '  ');
  assert.equal(ok.error, null);
  assert.equal(ok.front, 'ATP');
  assert.equal(ok.back, 'Energy currency of the cell.');
  assert.equal(ok.deck, 'General');
});

test('buildMemoryCardsFromDocuments skips duplicates and preserves page citations', () => {
  const docs: StudyDocument[] = [
    {
      id: 'd1',
      title: 'Cell Biology',
      filename: 'bio.md',
      format: 'md',
      wordCount: 40,
      chunkCount: 1,
      uploadedAt: '2026-12-28T00:00:00Z',
      enabled: true,
      pages: [
        {
          pageNumber: 2,
          text: 'Mitochondria generate cellular ATP through oxidative phosphorylation across the inner membrane. Ribosomes synthesize proteins using messenger RNA instructions.',
        },
      ],
    },
  ];
  const existing: MemoryCard[] = [
    {
      id: 'c1',
      front: 'What do your notes say about Mitochondria?',
      back: 'Existing card',
      deck: 'Cell Biology',
      createdAt: '2026-12-28T00:00:00Z',
    },
  ];
  const created = buildMemoryCardsFromDocuments(docs, existing, 4);
  assert.ok(created.length > 0);
  assert.ok(!created.some((c) => c.front.toLowerCase().includes('mitochondria')));
  assert.equal(created[0].sourcePage, 2);
});

test('buildMatchPairs and isMatchingTilePair pair fronts and backs reliably', () => {
  const cards: MemoryCard[] = [
    { id: 'a', front: 'RuBisCO', back: 'Fixes CO2 to RuBP', deck: 'Bio', createdAt: '' },
    { id: 'b', front: 'Stroma', back: 'Site of the Calvin cycle', deck: 'Bio', createdAt: '' },
    { id: 'c', front: 'Deadlock', back: 'Circular wait across processes', deck: 'OS', createdAt: '' },
  ];
  const tiles = buildMatchPairs(cards, 2, () => 0.42);
  assert.equal(tiles.length, 4);
  const frontA = tiles.find((t) => t.cardId === 'a' && t.side === 'front')!;
  const backA = tiles.find((t) => t.cardId === 'a' && t.side === 'back')!;
  const backB = tiles.find((t) => t.cardId === 'b' && t.side === 'back')!;
  assert.equal(isMatchingTilePair(frontA, backA), true);
  assert.equal(isMatchingTilePair(frontA, frontA), false);
  assert.equal(isMatchingTilePair(frontA, backB), false);
});

test('formatMemoryCardsCsv quotes fields and neutralizes formula prefixes', () => {
  const csv = formatMemoryCardsCsv([
    {
      id: 'x',
      front: '=SUM(A1:A2)',
      back: 'A "quoted" answer, with comma',
      deck: 'Math',
      hint: '+note',
      createdAt: '',
    },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines[0], 'Front,Back,Deck,Hint');
  assert.ok(lines[1].startsWith('"\'=SUM(A1:A2)"'));
  assert.ok(lines[1].includes('"A ""quoted"" answer, with comma"'));
  assert.ok(lines[1].endsWith('"\'+note"'));
});
