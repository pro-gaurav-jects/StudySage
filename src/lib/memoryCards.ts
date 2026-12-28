import { extractKeyTerms, splitSentences } from './rag';
import type { MemoryCard, StudyDocument } from '../types';

export interface MatchTile {
  id: string;
  cardId: string;
  side: 'front' | 'back';
  text: string;
}

export function validateMemoryCardInput(
  front: string,
  back: string,
  deck: string,
): { error: string | null; front: string; back: string; deck: string } {
  const cleanFront = front.trim();
  const cleanBack = back.trim();
  const cleanDeck = deck.trim() || 'General';
  if (!cleanFront) {
    return { error: 'Enter a prompt or term for the front of the card.', front: cleanFront, back: cleanBack, deck: cleanDeck };
  }
  if (!cleanBack) {
    return { error: 'Enter an answer or definition for the back of the card.', front: cleanFront, back: cleanBack, deck: cleanDeck };
  }
  if (cleanFront.length > 260) {
    return { error: 'Front prompt must be 260 characters or fewer.', front: cleanFront, back: cleanBack, deck: cleanDeck };
  }
  if (cleanBack.length > 600) {
    return { error: 'Back answer must be 600 characters or fewer.', front: cleanFront, back: cleanBack, deck: cleanDeck };
  }
  return { error: null, front: cleanFront, back: cleanBack, deck: cleanDeck.slice(0, 48) };
}

/**
 * Automatically extract term-to-explanation memory cards from enabled study documents,
 * skipping prompts that already exist in the student's deck.
 */
export function buildMemoryCardsFromDocuments(
  documents: StudyDocument[],
  existingCards: MemoryCard[],
  maxCards = 6,
): MemoryCard[] {
  const enabledDocs = documents.filter((d) => d.enabled);
  const existingFronts = new Set(existingCards.map((c) => c.front.trim().toLowerCase()));
  const generated: MemoryCard[] = [];

  for (const doc of enabledDocs) {
    if (generated.length >= maxCards) break;
    const terms = extractKeyTerms(doc, 8);
    const sentences = doc.pages.flatMap((p) =>
      splitSentences(p.text).map((text) => ({ pageNumber: p.pageNumber, text })),
    );

    for (const { term } of terms) {
      if (generated.length >= maxCards) break;
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}\\b`, 'i');
      const match = sentences.find((s) => s.text.length >= 35 && regex.test(s.text));
      if (!match) continue;

      const label = term.charAt(0).toUpperCase() + term.slice(1);
      const prompt = `What do your notes say about ${label}?`;
      if (existingFronts.has(prompt.toLowerCase())) continue;

      existingFronts.add(prompt.toLowerCase());
      generated.push({
        id: `auto-mc-${doc.id}-${term}-${Date.now()}-${generated.length}`,
        front: prompt,
        back: match.text.trim(),
        deck: doc.title.length > 28 ? `${doc.title.slice(0, 26).trim()}…` : doc.title,
        hint: `Look in ${doc.title}, page ${match.pageNumber}`,
        createdAt: new Date().toISOString(),
        sourceDocTitle: doc.title,
        sourcePage: match.pageNumber,
      });
    }
  }

  return generated;
}

function deterministicOrRandomShuffle<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Build shuffled Front/Back pairs for the interactive Match mini-game. */
export function buildMatchPairs(
  cards: MemoryCard[],
  maxPairs = 6,
  rng: () => number = Math.random,
): MatchTile[] {
  const chosen = cards.slice(0, Math.max(2, Math.min(maxPairs, cards.length)));
  const tiles: MatchTile[] = [];
  for (const card of chosen) {
    tiles.push({
      id: `${card.id}-front`,
      cardId: card.id,
      side: 'front',
      text: card.front,
    });
    tiles.push({
      id: `${card.id}-back`,
      cardId: card.id,
      side: 'back',
      text: card.back.length > 140 ? `${card.back.slice(0, 137).trim()}…` : card.back,
    });
  }
  return deterministicOrRandomShuffle(tiles, rng);
}

/** True when two selected tiles represent the Front and Back of the same card. */
export function isMatchingTilePair(first: MatchTile, second: MatchTile): boolean {
  return first.cardId === second.cardId && first.side !== second.side;
}

function csvEscapeSafe(value: string): string {
  const neutralized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

/** Export memory cards as an Anki-friendly CSV (Front, Back, Deck, Hint). */
export function formatMemoryCardsCsv(cards: MemoryCard[]): string {
  const rows = cards.map((card) =>
    [card.front, card.back, card.deck, card.hint ?? ''].map(csvEscapeSafe).join(','),
  );
  return ['Front,Back,Deck,Hint', ...rows].join('\n');
}
