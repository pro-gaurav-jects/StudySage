import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Lightbulb,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildMatchPairs,
  buildMemoryCardsFromDocuments,
  formatMemoryCardsCsv,
  isMatchingTilePair,
  validateMemoryCardInput,
  type MatchTile,
} from '../lib/memoryCards';
import {
  computeNextSrsState,
  formatSrsInterval,
  isCardDue,
  type SrsCardState,
  type SrsRating,
} from '../lib/srs';
import { safeLocalStorageSet } from '../lib/storage';
import type { MemoryCard, StudyDocument } from '../types';

interface MemoryCardsViewProps {
  cards: MemoryCard[];
  documents: StudyDocument[];
  onCreateCard: (card: MemoryCard) => void;
  onCreateCardsBulk: (cards: MemoryCard[]) => void;
  onUpdateCard: (cardId: string, patch: Partial<Pick<MemoryCard, 'front' | 'back' | 'deck' | 'hint'>>) => void;
  onToggleStar: (cardId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onRecordActivity: () => void;
  onStorageWarning?: (message: string) => void;
  embedded?: boolean;
}

type StudioMode = 'study' | 'match' | 'manage';

const SRS_STORAGE_KEY = 'studysage.memorySrs.v1';
const MATCH_BEST_KEY = 'studysage.matchBestSec.v1';

export function MemoryCardsView({
  cards,
  documents,
  onCreateCard,
  onCreateCardsBulk,
  onUpdateCard,
  onToggleStar,
  onDeleteCard,
  onRecordActivity,
  onStorageWarning,
  embedded = false,
}: MemoryCardsViewProps) {
  const [mode, setMode] = useState<StudioMode>('study');
  const [selectedDeck, setSelectedDeck] = useState<string>('all');
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [shuffledOrder, setShuffledOrder] = useState<string[] | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [speakingSide, setSpeakingSide] = useState<'front' | 'back' | null>(null);

  // Creator / Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftFront, setDraftFront] = useState('');
  const [draftBack, setDraftBack] = useState('');
  const [draftDeck, setDraftDeck] = useState('Biology');
  const [draftHint, setDraftHint] = useState('');
  const [draftError, setDraftError] = useState('');
  const [previewFlipped, setPreviewFlipped] = useState(false);

  // Manage search
  const [searchQuery, setSearchQuery] = useState('');

  // SM-2 state
  const [srsMap, setSrsMap] = useState<Record<string, SrsCardState>>(() => {
    try {
      const raw = window.localStorage.getItem(SRS_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as Record<string, SrsCardState>;
    } catch {
      // ignore
    }
    return {};
  });

  // Match game state
  const [matchTiles, setMatchTiles] = useState<MatchTile[]>([]);
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [matchedCardIds, setMatchedCardIds] = useState<Set<string>>(new Set());
  const [wrongTileIds, setWrongTileIds] = useState<string[]>([]);
  const [matchMistakes, setMatchMistakes] = useState(0);
  const [matchElapsedSec, setMatchElapsedSec] = useState(0);
  const [matchStarted, setMatchStarted] = useState(false);
  const [matchFinished, setMatchFinished] = useState(false);
  const [bestMatchSec, setBestMatchSec] = useState<number | null>(() => {
    try {
      const raw = window.localStorage.getItem(MATCH_BEST_KEY);
      if (!raw) return null;
      const val = Number(raw);
      return Number.isFinite(val) && val > 0 ? val : null;
    } catch {
      return null;
    }
  });
  const mismatchTimerRef = useRef<number | null>(null);

  const deckNames = useMemo(() => {
    const names = Array.from(new Set(cards.map((c) => c.deck).filter(Boolean)));
    return names.sort((a, b) => a.localeCompare(b));
  }, [cards]);

  const starredCount = useMemo(() => cards.filter((c) => c.starred).length, [cards]);

  const filteredCards = useMemo(() => {
    const base =
      selectedDeck === 'all'
        ? cards
        : selectedDeck === 'starred'
          ? cards.filter((c) => c.starred)
          : cards.filter((c) => c.deck === selectedDeck);
    if (!shuffledOrder) return base;
    const byId = new Map(base.map((c) => [c.id, c]));
    const ordered = shuffledOrder.map((id) => byId.get(id)).filter(Boolean) as MemoryCard[];
    const missing = base.filter((c) => !shuffledOrder.includes(c.id));
    return [...ordered, ...missing];
  }, [cards, selectedDeck, shuffledOrder]);

  const managedCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return filteredCards;
    return filteredCards.filter(
      (c) =>
        c.front.toLowerCase().includes(q) ||
        c.back.toLowerCase().includes(q) ||
        c.deck.toLowerCase().includes(q),
    );
  }, [filteredCards, searchQuery]);

  const dueCount = useMemo(
    () => filteredCards.filter((c) => isCardDue(srsMap[c.id])).length,
    [filteredCards, srsMap],
  );

  const activeCard =
    filteredCards.length > 0 ? filteredCards[Math.min(index, filteredCards.length - 1)] : null;

  // Speech cleanup
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (mismatchTimerRef.current) {
        window.clearTimeout(mismatchTimerRef.current);
      }
    };
  }, []);

  // Match timer tick
  useEffect(() => {
    if (mode !== 'match' || !matchStarted || matchFinished) return;
    const id = window.setInterval(() => {
      setMatchElapsedSec((s) => Number((s + 0.1).toFixed(1)));
    }, 100);
    return () => window.clearInterval(id);
  }, [mode, matchStarted, matchFinished]);

  // Reset match board when switching to match or changing deck
  const startNewMatch = (sourceCards: MemoryCard[] = filteredCards) => {
    if (mismatchTimerRef.current) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }
    const pairs = buildMatchPairs(sourceCards, 6);
    setMatchTiles(pairs);
    setSelectedTileId(null);
    setMatchedCardIds(new Set());
    setWrongTileIds([]);
    setMatchMistakes(0);
    setMatchElapsedSec(0);
    setMatchStarted(false);
    setMatchFinished(false);
  };

  useEffect(() => {
    if (mode === 'match' && filteredCards.length >= 2 && matchTiles.length === 0) {
      startNewMatch(filteredCards);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, filteredCards.length]);

  const stopSpeech = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingSide(null);
  };

  const handleSpeak = (side: 'front' | 'back', text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingSide === side) {
      stopSpeech();
      return;
    }
    stopSpeech();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    utterance.onend = () => setSpeakingSide(null);
    utterance.onerror = () => setSpeakingSide(null);
    setSpeakingSide(side);
    window.speechSynthesis.speak(utterance);
  };

  const goToIndex = (nextIdx: number) => {
    if (filteredCards.length === 0) return;
    stopSpeech();
    const wrapped = (nextIdx + filteredCards.length) % filteredCards.length;
    setIndex(wrapped);
    setFlipped(false);
    setShowHint(false);
  };

  const handleShuffle = () => {
    const ids = filteredCards.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffledOrder(ids);
    setIndex(0);
    setFlipped(false);
    setShowHint(false);
    setStatusMessage('Deck shuffled.');
    window.setTimeout(() => setStatusMessage(''), 1800);
  };

  const handleRateSrs = (rating: SrsRating) => {
    if (!activeCard) return;
    const nextState = computeNextSrsState(srsMap[activeCard.id], rating);
    const updated = { ...srsMap, [activeCard.id]: nextState };
    setSrsMap(updated);
    const res = safeLocalStorageSet(SRS_STORAGE_KEY, JSON.stringify(updated));
    if (!res.ok) {
      onStorageWarning?.(res.reason);
    }
    onRecordActivity();
    if (filteredCards.length > 1) {
      goToIndex(index + 1);
    } else {
      setFlipped(false);
    }
  };

  // Keyboard shortcuts for Study mode
  useEffect(() => {
    if (mode !== 'study' || editorOpen || !activeCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToIndex(index + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToIndex(index - 1);
      } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
        const ratings: SrsRating[] = ['again', 'hard', 'good', 'easy'];
        handleRateSrs(ratings[Number(e.key) - 1]);
      } else if (e.key.toLowerCase() === 'h' && activeCard.hint) {
        setShowHint((h) => !h);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const openCreateEditor = () => {
    setEditingId(null);
    setDraftFront('');
    setDraftBack('');
    setDraftDeck(
      selectedDeck !== 'all' && selectedDeck !== 'starred'
        ? selectedDeck
        : deckNames[0] ?? 'General',
    );
    setDraftHint('');
    setDraftError('');
    setPreviewFlipped(false);
    setEditorOpen(true);
  };

  const openEditEditor = (card: MemoryCard) => {
    setEditingId(card.id);
    setDraftFront(card.front);
    setDraftBack(card.back);
    setDraftDeck(card.deck);
    setDraftHint(card.hint ?? '');
    setDraftError('');
    setPreviewFlipped(false);
    setEditorOpen(true);
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateMemoryCardInput(draftFront, draftBack, draftDeck);
    if (check.error) {
      setDraftError(check.error);
      return;
    }
    if (editingId) {
      onUpdateCard(editingId, {
        front: check.front,
        back: check.back,
        deck: check.deck,
        hint: draftHint.trim() || undefined,
      });
      setStatusMessage('Memory card updated.');
    } else {
      const newCard: MemoryCard = {
        id: `mc-${Date.now()}`,
        front: check.front,
        back: check.back,
        deck: check.deck,
        hint: draftHint.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      onCreateCard(newCard);
      setSelectedDeck('all');
      setShuffledOrder(null);
      setIndex(0);
      setFlipped(false);
      setStatusMessage('Memory card added to your deck.');
    }
    onRecordActivity();
    setEditorOpen(false);
    setEditingId(null);
    window.setTimeout(() => setStatusMessage(''), 2200);
  };

  const handleGenerateFromNotes = () => {
    const generated = buildMemoryCardsFromDocuments(documents, cards, 5);
    if (generated.length === 0) {
      setStatusMessage('No new unique cards found in your currently enabled notes.');
    } else {
      onCreateCardsBulk(generated);
      onRecordActivity();
      setSelectedDeck('all');
      setShuffledOrder(null);
      setIndex(0);
      setFlipped(false);
      setStatusMessage(
        `Created ${generated.length} new memory ${generated.length === 1 ? 'card' : 'cards'} from your notes.`,
      );
    }
    window.setTimeout(() => setStatusMessage(''), 2800);
  };

  const handleSelectTile = (tile: MatchTile) => {
    if (matchedCardIds.has(tile.cardId) || wrongTileIds.length > 0 || matchFinished) return;
    if (!matchStarted) setMatchStarted(true);

    if (!selectedTileId) {
      setSelectedTileId(tile.id);
      return;
    }
    if (selectedTileId === tile.id) {
      setSelectedTileId(null);
      return;
    }

    const first = matchTiles.find((t) => t.id === selectedTileId);
    if (!first) return;

    if (isMatchingTilePair(first, tile)) {
      const nextMatched = new Set(matchedCardIds);
      nextMatched.add(tile.cardId);
      setMatchedCardIds(nextMatched);
      setSelectedTileId(null);
      const totalPairs = matchTiles.length / 2;
      if (nextMatched.size >= totalPairs) {
        setMatchFinished(true);
        onRecordActivity();
        setBestMatchSec((prev) => {
          const nextBest = prev === null ? matchElapsedSec : Math.min(prev, matchElapsedSec);
          const res = safeLocalStorageSet(MATCH_BEST_KEY, String(nextBest));
          if (!res.ok) {
            onStorageWarning?.(res.reason);
          }
          return nextBest;
        });
      }
    } else {
      setMatchMistakes((m) => m + 1);
      setWrongTileIds([first.id, tile.id]);
      setSelectedTileId(null);
      mismatchTimerRef.current = window.setTimeout(() => {
        setWrongTileIds([]);
        mismatchTimerRef.current = null;
      }, 450);
    }
  };

  const handleExportCsv = () => {
    const csv = formatMemoryCardsCsv(filteredCards);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'studysage-memory-cards-anki.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={embedded ? '' : 'mx-auto max-w-4xl px-4 py-10 sm:px-6'}>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1 max-w-xl">
          {embedded ? (
            <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
              Memory cards
            </h2>
          ) : (
            <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
              Memory cards
            </h1>
          )}
          <p className="mt-1 text-sm text-ink-secondary">
            Build interactive 3D flip cards manually or from your notes, then review with SM-2 or
            Match mode.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleGenerateFromNotes}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-spruce-border bg-spruce-soft px-3.5 py-2 text-xs font-medium text-spruce transition-colors hover:bg-spruce hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>From notes</span>
          </button>
          <button
            type="button"
            onClick={openCreateEditor}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-spruce px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-spruce-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New card</span>
          </button>
        </div>
      </div>

      {/* Mode switch + Deck filter pills */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-surface-subtle p-1">
          {(
            [
              { id: 'study', label: 'Study' },
              { id: 'match', label: 'Match game' },
              { id: 'manage', label: `Manage (${filteredCards.length})` },
            ] as { id: StudioMode; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                if (tab.id === 'match') {
                  startNewMatch(filteredCards);
                }
              }}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                mode === tab.id ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All (${cards.length})` },
            { id: 'starred', label: `Starred (${starredCount})` },
            ...deckNames.map((name) => ({
              id: name,
              label: `${name} (${cards.filter((c) => c.deck === name).length})`,
            })),
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => {
                setSelectedDeck(pill.id);
                setShuffledOrder(null);
                setIndex(0);
                setFlipped(false);
                setShowHint(false);
                if (mode === 'match') {
                  const nextSubset =
                    pill.id === 'all'
                      ? cards
                      : pill.id === 'starred'
                        ? cards.filter((c) => c.starred)
                        : cards.filter((c) => c.deck === pill.id);
                  startNewMatch(nextSubset);
                }
              }}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${
                selectedDeck === pill.id
                  ? 'border-spruce bg-spruce-soft text-spruce'
                  : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {statusMessage && (
        <p
          role="status"
          className="animate-fade-up mt-4 inline-flex items-center gap-1.5 rounded-lg border border-spruce-border bg-spruce-soft px-3 py-1.5 text-xs font-medium text-spruce"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          {statusMessage}
        </p>
      )}

      {/* Inline Card Maker / Editor with Live Flip Preview */}
      {editorOpen && (
        <section
          aria-label={editingId ? 'Edit memory card' : 'Create memory card'}
          className="animate-fade-up mt-6 rounded-xl border border-spruce-border bg-surface p-5 shadow-card sm:p-6"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
            <h2 className="text-base font-semibold text-ink">
              {editingId ? 'Edit memory card' : 'Create a new memory card'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setEditorOpen(false);
                setEditingId(null);
              }}
              aria-label="Close card editor"
              className="rounded-md p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
            <form onSubmit={handleSaveCard} className="space-y-3.5">
              <div>
                <label htmlFor="mc-front" className="mb-1 block text-xs font-medium text-ink">
                  Front (term or question)
                </label>
                <input
                  id="mc-front"
                  type="text"
                  maxLength={260}
                  value={draftFront}
                  onChange={(e) => {
                    setDraftFront(e.target.value);
                    if (draftError) setDraftError('');
                  }}
                  placeholder="e.g. What is mutual exclusion?"
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                />
              </div>

              <div>
                <label htmlFor="mc-back" className="mb-1 block text-xs font-medium text-ink">
                  Back (answer or definition)
                </label>
                <textarea
                  id="mc-back"
                  rows={3}
                  maxLength={600}
                  value={draftBack}
                  onChange={(e) => {
                    setDraftBack(e.target.value);
                    if (draftError) setDraftError('');
                  }}
                  placeholder="Write a clear, concise explanation you want to recall..."
                  className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm leading-relaxed text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="mc-deck" className="mb-1 block text-xs font-medium text-ink">
                    Deck / topic
                  </label>
                  <input
                    id="mc-deck"
                    type="text"
                    list="mc-deck-suggestions"
                    maxLength={48}
                    value={draftDeck}
                    onChange={(e) => setDraftDeck(e.target.value)}
                    placeholder="Biology"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                  />
                  <datalist id="mc-deck-suggestions">
                    {deckNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label htmlFor="mc-hint" className="mb-1 block text-xs font-medium text-ink">
                    Hint <span className="font-normal text-ink-muted">(optional)</span>
                  </label>
                  <input
                    id="mc-hint"
                    type="text"
                    maxLength={140}
                    value={draftHint}
                    onChange={(e) => setDraftHint(e.target.value)}
                    placeholder="Quick memory cue..."
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
                  />
                </div>
              </div>

              {draftError && (
                <p role="alert" className="text-xs font-medium text-red-700 dark:text-red-300">
                  {draftError}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-spruce px-4 py-2 text-xs font-medium text-white hover:bg-spruce-hover"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{editingId ? 'Save changes' : 'Save memory card'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditorOpen(false);
                    setEditingId(null);
                  }}
                  className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-secondary hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            </form>

            {/* Live interactive preview card */}
            <div className="flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between text-[11px] text-ink-muted">
                <span>Live preview (click to flip)</span>
                <span className="font-mono">{draftDeck.trim() || 'General'}</span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFlipped((f) => !f)}
                className="perspective-1200 h-44 w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
              >
                <div
                  className={`preserve-3d relative h-full w-full transition-transform duration-500 ${
                    previewFlipped ? 'rotate-y-180' : ''
                  }`}
                >
                  <div className="backface-hidden absolute inset-0 flex flex-col items-center justify-center rounded-xl border border-line bg-surface-subtle/60 p-5 text-center">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">
                      Front
                    </span>
                    <p className="mt-2 line-clamp-3 font-display text-lg font-medium text-ink">
                      {draftFront.trim() || 'Your term or question'}
                    </p>
                  </div>
                  <div className="backface-hidden rotate-y-180 absolute inset-0 flex flex-col items-center justify-center rounded-xl border border-spruce-border bg-spruce-soft/70 p-5 text-center">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-spruce">
                      Back
                    </span>
                    <p className="mt-2 line-clamp-4 text-sm leading-relaxed text-ink">
                      {draftBack.trim() || 'Your answer or definition appears here.'}
                    </p>
                  </div>
                </div>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* STUDY MODE — True Interactive 3D Flip Deck */}
      {mode === 'study' && (
        <div className="mt-6">
          {!activeCard ? (
            <div className="rounded-xl border border-line bg-surface p-10 text-center shadow-card">
              <p className="font-display text-2xl font-medium text-ink">No cards in this deck yet</p>
              <p className="mx-auto mt-2 max-w-md text-sm text-ink-secondary">
                Create your first memory card manually or pull term-and-definition cards straight
                from your indexed notes.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={openCreateEditor}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-spruce px-4 py-2 text-sm font-medium text-white hover:bg-spruce-hover"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>New card</span>
                </button>
                <button
                  type="button"
                  onClick={handleGenerateFromNotes}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-spruce-border bg-spruce-soft px-4 py-2 text-sm font-medium text-spruce hover:bg-spruce hover:text-white"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Generate from notes</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-ink-muted tabular-nums">
                <span>
                  Card <strong className="font-mono text-ink">{index + 1}</strong> of{' '}
                  <strong className="font-mono text-ink">{filteredCards.length}</strong>
                  <span className="ml-2">· {dueCount} due</span>
                </span>
                <span className="font-mono">{activeCard.deck}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className="h-full rounded-full bg-spruce transition-all duration-300"
                  style={{ width: `${((index + 1) / filteredCards.length) * 100}%` }}
                />
              </div>

              {/* 3D Flippable Memory Card */}
              <div className="perspective-1200 mt-5">
                <div
                  className={`preserve-3d relative min-h-[300px] w-full transition-transform duration-500 sm:min-h-[320px] ${
                    flipped ? 'rotate-y-180' : ''
                  }`}
                >
                  {/* FRONT FACE */}
                  <div className="backface-hidden absolute inset-0 flex flex-col justify-between rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-8">
                    <button
                      type="button"
                      onClick={() => setFlipped(true)}
                      aria-label="Showing question side. Click or press Space to reveal answer."
                      className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
                    />
                    <div className="relative z-10 flex items-center justify-between gap-2">
                      <span className="pointer-events-none rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-ink-secondary">
                        Front · {activeCard.deck}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleSpeak('front', activeCard.front)}
                          aria-label="Read card front aloud"
                          className={`rounded-md p-1.5 transition-colors ${
                            speakingSide === 'front'
                              ? 'bg-spruce-soft text-spruce'
                              : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                          }`}
                        >
                          {speakingSide === 'front' ? (
                            <VolumeX className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleStar(activeCard.id)}
                          aria-label={activeCard.starred ? 'Unstar card' : 'Star card'}
                          aria-pressed={Boolean(activeCard.starred)}
                          className={`rounded-md p-1.5 transition-colors ${
                            activeCard.starred
                              ? 'text-amber-500'
                              : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                          }`}
                        >
                          <Star
                            className={`h-4 w-4 ${activeCard.starred ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditEditor(activeCard)}
                          aria-label="Edit card"
                          className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="pointer-events-none relative z-10 my-auto py-4 text-center">
                      <p
                        className={`mx-auto max-w-xl text-ink ${
                          activeCard.front.length > 90
                            ? 'text-xl font-medium leading-snug'
                            : 'font-display text-3xl font-semibold leading-tight sm:text-4xl'
                        }`}
                      >
                        {activeCard.front}
                      </p>

                      {activeCard.hint && (
                        <div className="pointer-events-auto mt-4">
                          {showHint ? (
                            <p className="mx-auto inline-flex max-w-md items-center gap-1.5 rounded-lg border border-spruce-border bg-spruce-soft px-3 py-1.5 text-xs text-spruce">
                              <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{activeCard.hint}</span>
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setShowHint(true)}
                              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-subtle px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-spruce-border hover:text-spruce"
                            >
                              <Lightbulb className="h-3 w-3" aria-hidden="true" />
                              <span>Show hint (H)</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <p className="pointer-events-none relative z-10 text-center text-xs text-ink-muted">
                      Click card or press{' '}
                      <kbd className="rounded border border-line bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                        Space
                      </kbd>{' '}
                      to reveal answer
                    </p>
                  </div>

                  {/* BACK FACE */}
                  <div className="backface-hidden rotate-y-180 absolute inset-0 flex flex-col justify-between rounded-2xl border border-spruce-border bg-surface p-6 shadow-card sm:p-8">
                    <button
                      type="button"
                      onClick={() => setFlipped(false)}
                      aria-label="Showing answer side. Click or press Space to show question."
                      className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce"
                    />
                    <div className="relative z-10 flex items-center justify-between gap-2">
                      <span className="pointer-events-none rounded-md bg-spruce-soft px-2 py-0.5 font-mono text-[11px] font-medium text-spruce">
                        Back · Answer
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleSpeak('back', activeCard.back)}
                          aria-label="Read card answer aloud"
                          className={`rounded-md p-1.5 transition-colors ${
                            speakingSide === 'back'
                              ? 'bg-spruce-soft text-spruce'
                              : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                          }`}
                        >
                          {speakingSide === 'back' ? (
                            <VolumeX className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleStar(activeCard.id)}
                          aria-label={activeCard.starred ? 'Unstar card' : 'Star card'}
                          aria-pressed={Boolean(activeCard.starred)}
                          className={`rounded-md p-1.5 transition-colors ${
                            activeCard.starred
                              ? 'text-amber-500'
                              : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                          }`}
                        >
                          <Star
                            className={`h-4 w-4 ${activeCard.starred ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </div>

                    <div className="pointer-events-none relative z-10 my-auto py-4 text-center">
                      <p
                        className={`mx-auto max-w-xl text-ink ${
                          activeCard.back.length > 65
                            ? 'text-[15px] font-medium leading-relaxed sm:text-[17px]'
                            : 'font-display text-2xl font-semibold leading-snug sm:text-3xl'
                        }`}
                      >
                        {activeCard.back}
                      </p>
                      {activeCard.sourceDocTitle && (
                        <p className="mt-4 font-mono text-xs text-ink-muted">
                          Source: {activeCard.sourceDocTitle}
                          {activeCard.sourcePage ? `, p. ${activeCard.sourcePage}` : ''}
                        </p>
                      )}
                    </div>

                    <p className="pointer-events-none relative z-10 text-center text-xs text-ink-muted">
                      Rate recall below (keys 1–4) or click card to flip back
                    </p>
                  </div>
                </div>
              </div>

              {/* Navigation & Rating controls */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => goToIndex(index - 1)}
                    aria-label="Previous card"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleShuffle}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
                  >
                    <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Shuffle</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToIndex(index + 1)}
                    aria-label="Next card"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
                  >
                    <span>Next</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <p className="hidden text-[11px] text-ink-muted sm:block">
                  Keys:{' '}
                  <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[10px]">
                    ← →
                  </kbd>{' '}
                  move ·{' '}
                  <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[10px]">
                    Space
                  </kbd>{' '}
                  flip ·{' '}
                  <kbd className="rounded border border-line bg-surface px-1 py-0.5 font-mono text-[10px]">
                    1–4
                  </kbd>{' '}
                  rate
                </p>
              </div>

              {flipped && (
                <div className="animate-fade-up mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(
                    [
                      { id: 'again', keyHint: '1', label: 'Again', tone: 'hover:border-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-700 dark:text-red-300' },
                      { id: 'hard', keyHint: '2', label: 'Hard', tone: 'hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-800 dark:text-amber-300' },
                      { id: 'good', keyHint: '3', label: 'Good', tone: 'hover:border-spruce hover:bg-spruce-soft text-spruce' },
                      { id: 'easy', keyHint: '4', label: 'Easy', tone: 'hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300' },
                    ] as { id: SrsRating; keyHint: string; label: string; tone: string }[]
                  ).map((btn) => {
                    const preview = computeNextSrsState(srsMap[activeCard.id], btn.id);
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() => handleRateSrs(btn.id)}
                        className={`relative flex flex-col items-center rounded-xl border border-line bg-surface px-3 py-2.5 shadow-card transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${btn.tone}`}
                      >
                        <kbd className="absolute right-2 top-1.5 font-mono text-[9px] text-ink-muted opacity-70">
                          {btn.keyHint}
                        </kbd>
                        <span className="text-sm font-semibold">{btn.label}</span>
                        <span className="mt-0.5 font-mono text-[11px] text-ink-muted tabular-nums">
                          {formatSrsInterval(preview.intervalDays)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* MATCH GAME MODE — Interactive Term ↔ Answer Pairing */}
      {mode === 'match' && (
        <div className="mt-6">
          {filteredCards.length < 2 ? (
            <div className="rounded-xl border border-line bg-surface p-10 text-center shadow-card">
              <p className="font-display text-xl font-medium text-ink">
                Need at least 2 cards to play Match
              </p>
              <p className="mt-2 text-sm text-ink-secondary">
                Select a larger deck or create another card first.
              </p>
            </div>
          ) : matchFinished ? (
            <div className="animate-fade-up rounded-2xl border border-spruce-border bg-surface p-10 text-center shadow-card">
              <p className="font-mono text-xs uppercase tracking-wider text-spruce">
                Round complete
              </p>
              <h2 className="mt-2 font-display text-4xl font-semibold text-ink tabular-nums">
                {matchElapsedSec.toFixed(1)}s
              </h2>
              <p className="mt-2 text-sm text-ink-secondary tabular-nums">
                {matchTiles.length / 2} pairs matched · {matchMistakes}{' '}
                {matchMistakes === 1 ? 'miss' : 'misses'}
                {bestMatchSec !== null ? ` · Best ${bestMatchSec.toFixed(1)}s` : ''}
              </p>
              <button
                type="button"
                onClick={() => startNewMatch(filteredCards)}
                className="mt-6 inline-flex items-center gap-2 rounded-lg bg-spruce px-5 py-2.5 text-sm font-medium text-white hover:bg-spruce-hover"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Play again</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-xs shadow-card tabular-nums">
                <div className="flex items-center gap-4">
                  <span className="text-ink-secondary">
                    Time:{' '}
                    <strong className="font-mono text-sm text-ink">
                      {matchElapsedSec.toFixed(1)}s
                    </strong>
                  </span>
                  <span className="text-ink-secondary">
                    Matched:{' '}
                    <strong className="font-mono text-ink">
                      {matchedCardIds.size} / {matchTiles.length / 2}
                    </strong>
                  </span>
                  {bestMatchSec !== null && (
                    <span className="hidden text-ink-muted sm:inline">
                      Best: <span className="font-mono text-ink">{bestMatchSec.toFixed(1)}s</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => startNewMatch(filteredCards)}
                  className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 font-medium text-ink-secondary hover:border-line-strong hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Restart</span>
                </button>
              </div>

              <p className="mt-3 text-xs text-ink-muted">
                Click any term and its matching explanation to clear the board.
              </p>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {matchTiles.map((tile) => {
                  const isMatched = matchedCardIds.has(tile.cardId);
                  const isSelected = selectedTileId === tile.id;
                  const isWrong = wrongTileIds.includes(tile.id);

                  let tileClasses =
                    'border-line bg-surface text-ink hover:border-spruce-border hover:bg-spruce-soft/40';
                  if (isMatched) {
                    tileClasses =
                      'cursor-default border-emerald-500/60 bg-emerald-50/70 text-emerald-900 opacity-70 dark:bg-emerald-950/35 dark:text-emerald-200';
                  } else if (isWrong) {
                    tileClasses =
                      'animate-shake border-red-400 bg-red-50 text-red-900 dark:bg-red-950/50 dark:text-red-200';
                  } else if (isSelected) {
                    tileClasses =
                      'border-spruce bg-spruce-soft text-ink ring-2 ring-spruce/25';
                  }

                  return (
                    <button
                      key={tile.id}
                      type="button"
                      disabled={isMatched}
                      onClick={() => handleSelectTile(tile)}
                      className={`flex min-h-[108px] flex-col justify-between rounded-xl border p-4 text-left shadow-card transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce ${tileClasses}`}
                    >
                      <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                        {isMatched ? 'Matched' : tile.side === 'front' ? 'Prompt' : 'Answer'}
                      </span>
                      <span
                        className={`mt-2 line-clamp-4 leading-snug ${
                          tile.side === 'front'
                            ? 'font-display text-base font-medium'
                            : 'text-xs text-ink-secondary'
                        }`}
                      >
                        {tile.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* MANAGE MODE — Search, Edit, Star, Delete, Export CSV */}
      {mode === 'manage' && (
        <div className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search cards or deck..."
                aria-label="Search memory cards"
                className="w-full rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/20"
              />
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredCards.length === 0}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export Anki CSV</span>
            </button>
          </div>

          {managedCards.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-ink-secondary">
              No memory cards match your filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {managedCards.map((card) => (
                <article
                  key={card.id}
                  className="flex flex-col justify-between rounded-xl border border-line bg-surface p-4 shadow-card"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-[10px] font-medium text-ink-secondary">
                        {card.deck}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onToggleStar(card.id)}
                          aria-label={card.starred ? `Unstar ${card.front}` : `Star ${card.front}`}
                          className={`rounded p-1 transition-colors ${
                            card.starred ? 'text-amber-500' : 'text-ink-muted hover:text-ink'
                          }`}
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${card.starred ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditEditor(card)}
                          aria-label={`Edit ${card.front}`}
                          className="rounded p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCard(card.id)}
                          aria-label={`Delete ${card.front}`}
                          className="rounded p-1 text-ink-muted hover:bg-surface-subtle hover:text-red-700 dark:hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <h3 className="mt-2 font-display text-base font-semibold text-ink">
                      {card.front}
                    </h3>
                    <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-ink-secondary">
                      {card.back}
                    </p>
                  </div>
                  {card.hint && (
                    <p className="mt-3 border-t border-line pt-2 text-[11px] text-ink-muted">
                      Hint: {card.hint}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
