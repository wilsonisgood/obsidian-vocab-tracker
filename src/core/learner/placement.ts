import { ROUTES } from "../grammar/routes";
import { CEFRJ_WORDS } from "../wordlists/cefrjData";

// 規劃書 18 起點檢測: sample some words per CEFR-J level (認得／不確定／
// 不認得) and one self-rated question per grammar route. Stored in
// learner.json `placement`. Pure; randomness comes in as a parameter.

export type PlacementTier = "A1" | "A2" | "B1" | "B2";
export type PlacementAnswer = "known" | "unsure" | "unknown";
export interface PlacementCounts {
  known: number;
  unsure: number;
  unknown: number;
}
export interface PlacementResult {
  at: string;
  vocab: Partial<Record<PlacementTier, PlacementCounts>>;
  // Words answered 認得 (lowercase).
  knownWords: string[];
  // RouteStage ids ("time/1").
  grammar: { stageId: string; answer: PlacementAnswer }[];
}

export const PLACEMENT_TIERS: readonly PlacementTier[] = ["A1", "A2", "B1", "B2"];
export const TIER_SAMPLE = 20;
// A tier known < 30% stops the test going higher.
export const STOP_BELOW = 0.3;

const tierWords = new Map<PlacementTier, string[]>();
function wordsOf(tier: PlacementTier): string[] {
  let list = tierWords.get(tier);
  if (!list) {
    // Single words only: no spaces, apostrophes or dots.
    list = (CEFRJ_WORDS[tier] ?? "").split("|").filter((w) => w !== "" && !/[\s'.]/.test(w)).map((w) => w.toLowerCase());
    list = [...new Set(list)];
    tierWords.set(tier, list);
  }
  return list;
}

export const tierSize = (tier: PlacementTier): number => wordsOf(tier).length;

export function samplePlacementWords(tier: PlacementTier, exclude: { has(word: string): boolean }, random: () => number): string[] {
  const pool = wordsOf(tier).filter((w) => !exclude.has(w));
  // Partial Fisher–Yates.
  const n = Math.min(TIER_SAMPLE, pool.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.min(pool.length - i - 1, Math.floor(random() * (pool.length - i)));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

export function continueAfter(counts: PlacementCounts): boolean {
  const total = counts.known + counts.unsure + counts.unknown;
  return total > 0 && counts.known / total >= STOP_BELOW;
}

export function estimateKnown(result: Pick<PlacementResult, "vocab">): Partial<Record<PlacementTier, number>> {
  const out: Partial<Record<PlacementTier, number>> = {};
  for (const tier of PLACEMENT_TIERS) {
    const c = result.vocab[tier];
    if (!c) continue;
    const sampled = c.known + c.unsure + c.unknown;
    if (sampled <= 0) continue;
    out[tier] = Math.round(((c.known + 0.5 * c.unsure) / sampled) * tierSize(tier));
  }
  return out;
}

export function placementGrammarItems(): { stageId: string; routeTitle: string; title: string; examples: string[] }[] {
  return ROUTES.filter((r) => r.stages.length > 0).map((r) => ({
    stageId: r.stages[0].id,
    routeTitle: r.title,
    title: r.stages[0].title,
    examples: r.stages[0].examples.slice(0, 2),
  }));
}

const ANSWER_ZH: Record<PlacementAnswer, string> = { known: "會", unsure: "不確定", unknown: "不會" };

// A few Chinese lines for the AI.
export function placementSummary(result: PlacementResult): string {
  const est = estimateKnown(result);
  const lines: string[] = [];
  const vocab = PLACEMENT_TIERS.filter((t) => result.vocab[t]).map((t) => {
    const c = result.vocab[t]!;
    return `${t} 認得 ${c.known}／不確定 ${c.unsure}／不認得 ${c.unknown}（約 ${est[t] ?? 0} 字）`;
  });
  lines.push(vocab.length ? `單字抽測：${vocab.join("；")}` : "單字抽測：未做");
  const titles = new Map(placementGrammarItems().map((i) => [i.stageId, i.routeTitle]));
  const g = result.grammar.map((x) => `${titles.get(x.stageId) ?? x.stageId} ${ANSWER_ZH[x.answer]}`);
  lines.push(g.length ? `文法自評（各路線第 1 關）：${g.join("、")}` : "文法自評：未做");
  return lines.join("\n");
}
