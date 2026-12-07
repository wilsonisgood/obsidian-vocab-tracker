import {
  PLACEMENT_TIERS,
  continueAfter,
  placementGrammarItems,
  samplePlacementWords,
  type PlacementAnswer,
  type PlacementCounts,
  type PlacementResult,
  type PlacementTier,
} from "../../core/learner/placement";

// 規劃書 18 起點檢測: the pure state machine behind PlacementModal. Words go
// tier by tier (A1 → B2) and stop climbing once a tier is under 30% known;
// then one self-rated question per grammar route. Immutable updates.

export interface PlacementState {
  // Tier being asked now; null once the vocab part is over.
  tier: PlacementTier | null;
  words: readonly string[]; // sample of the current tier
  pos: number; // next word in `words`
  counts: Partial<Record<PlacementTier, PlacementCounts>>;
  knownWords: readonly string[];
  grammarPos: number; // next grammar item
  grammar: readonly { stageId: string; answer: PlacementAnswer }[];
  random: () => number;
  inList: (word: string) => boolean;
}

export type PlacementItem =
  | { kind: "word"; tier: PlacementTier; word: string; index: number; of: number }
  | { kind: "grammar"; stageId: string; routeTitle: string; title: string; examples: string[]; index: number; of: number }
  | { kind: "done" };

// First tier at or after `from` that has words left to ask (a tier fully in
// the word list is skipped, not treated as "unknown").
function enter(s: PlacementState, from: number): PlacementState {
  for (let i = from; i < PLACEMENT_TIERS.length; i++) {
    const tier = PLACEMENT_TIERS[i];
    // samplePlacementWords only calls `.has`.
    const words = samplePlacementWords(tier, { has: s.inList } as ReadonlySet<string>, s.random);
    if (words.length > 0) return { ...s, tier, words, pos: 0 };
  }
  return { ...s, tier: null, words: [], pos: 0 };
}

export function startPlacement(opts: { random: () => number; inList: (word: string) => boolean }): PlacementState {
  return enter(
    { tier: null, words: [], pos: 0, counts: {}, knownWords: [], grammarPos: 0, grammar: [], random: opts.random, inList: opts.inList },
    0
  );
}

export function currentItem(s: PlacementState): PlacementItem {
  if (s.tier !== null && s.pos < s.words.length) {
    return { kind: "word", tier: s.tier, word: s.words[s.pos], index: s.pos + 1, of: s.words.length };
  }
  const items = placementGrammarItems();
  if (s.grammarPos < items.length) {
    const g = items[s.grammarPos];
    return { kind: "grammar", ...g, index: s.grammarPos + 1, of: items.length };
  }
  return { kind: "done" };
}

export function answer(s: PlacementState, a: PlacementAnswer): PlacementState {
  const item = currentItem(s);
  if (item.kind === "done") return s;
  if (item.kind === "grammar") {
    return { ...s, grammar: [...s.grammar, { stageId: item.stageId, answer: a }], grammarPos: s.grammarPos + 1 };
  }
  const prev = s.counts[item.tier] ?? { known: 0, unsure: 0, unknown: 0 };
  const c = { ...prev, [a]: prev[a] + 1 };
  const next: PlacementState = {
    ...s,
    counts: { ...s.counts, [item.tier]: c },
    knownWords: a === "known" ? [...s.knownWords, item.word] : s.knownWords,
    pos: s.pos + 1,
  };
  if (next.pos < next.words.length) return next;
  // Tier finished: climb only when enough were known.
  if (!continueAfter(c)) return { ...next, tier: null, words: [], pos: 0 };
  return enter(next, PLACEMENT_TIERS.indexOf(item.tier) + 1);
}

// Anytime: whatever was answered so far.
export function finish(s: PlacementState, now: Date): PlacementResult {
  return {
    at: now.toISOString(),
    vocab: { ...s.counts },
    knownWords: [...s.knownWords],
    grammar: s.grammar.map((g) => ({ ...g })),
  };
}

export function answeredCount(s: PlacementState): number {
  return Object.values(s.counts).reduce((n, c) => n + c.known + c.unsure + c.unknown, 0) + s.grammar.length;
}
