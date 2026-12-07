import { topicById } from "../grammar/catalog";
import { estimateKnown, PLACEMENT_TIERS, tierSize, type PlacementResult, type PlacementTier } from "../learner/placement";
import { senseById, POLY_WORDS } from "../poly/catalog";
import { CEFRJ_WORDS } from "../wordlists/cefrjData";
import type { GoalStage, StagePractice } from "./model";
import { MAX_STAGES_PER_ROUND, type WordStageState } from "./stages";

// 規劃書 18 §3-A: turning the goal.stages answer into GoalStages, and
// choosing which words the AI may pick from. Pure.

// A tier counts as "known well enough" at this share of its words.
export const KNOWN_ENOUGH = 0.9;
export const MAX_NOTE_CHARS = 200;

const tierList = new Map<PlacementTier, string[]>();
function tierWords(tier: PlacementTier): string[] {
  let list = tierList.get(tier);
  if (!list) {
    // Single words only: no spaces, apostrophes or dots.
    list = [...new Set((CEFRJ_WORDS[tier] ?? "").split("|").filter((w) => w !== "" && !/[\s'.]/.test(w)).map((w) => w.toLowerCase()))];
    tierList.set(tier, list);
  }
  return list;
}

// Evenly spread `n` items (the lists are alphabetical; a prefix would only
// cover the first letters).
function spread<T>(items: readonly T[], n: number): T[] {
  if (n >= items.length) return [...items];
  if (n <= 0) return [];
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(items[Math.floor((i * items.length) / n)]);
  return out;
}

// Words the AI may pick for vocabulary: from the lowest level the learner
// knows < 90% of upward, only words not known / added / studied yet.
export function candidateWords(placement: PlacementResult, wordState: (w: string) => WordStageState, max = 600): { tier: PlacementTier; words: string[] }[] {
  const est = estimateKnown(placement);
  const start = PLACEMENT_TIERS.findIndex((t) => {
    const e = est[t];
    return e === undefined || e / Math.max(1, tierSize(t)) < KNOWN_ENOUGH;
  });
  if (start < 0) return [];
  const pools = PLACEMENT_TIERS.slice(start).map((tier) => ({ tier, pool: tierWords(tier).filter((w) => wordState(w) === "none") }));
  const out: { tier: PlacementTier; words: string[] }[] = [];
  let left = max;
  pools.forEach(({ tier, pool }, i) => {
    const words = spread(pool, Math.min(pool.length, Math.ceil(left / (pools.length - i))));
    left -= words.length;
    if (words.length) out.push({ tier, words });
  });
  return out;
}

export const candidateLines = (groups: readonly { tier: PlacementTier; words: string[] }[]): string[] => groups.map((g) => `${g.tier}：${g.words.join(", ")}`);

// 一行 `id — word：zh`, level 1–2 senses.
export function polyPromptList(): string {
  return POLY_WORDS.flatMap((w) => w.senses.filter((s) => s.level <= 2).map((s) => `${s.id} — ${s.word}：${s.zh}`)).join("\n");
}

export interface ParseStageOpts {
  round: number;
  // How many stages the goal already has, + 1.
  startIndex: number;
  weeklyWordCap: number;
  taken: ReadonlySet<string>;
  candidate(word: string): boolean;
  now: Date;
  // The first new stage starts now (default true: nothing else is running).
  start?: boolean;
  topicOk?(id: string): boolean;
  senseOk?(id: string): boolean;
}

export interface ParsedStagePlan {
  stages: GoalStage[];
  note: string;
  reject: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((x) => x !== "") : []);

export function parseStagePlan(raw: unknown, opts: ParseStageOpts): ParsedStagePlan {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const reject = str(r.reject);
  if (reject) return { stages: [], note: "", reject };
  const note = str(r.note).slice(0, MAX_NOTE_CHARS);
  const topicOk = opts.topicOk ?? ((id: string) => !!topicById(id));
  const senseOk = opts.senseOk ?? ((id: string) => !!senseById(id));
  const taken = new Set(opts.taken);
  const list = Array.isArray(r.stages) ? r.stages : [];
  const stages: GoalStage[] = [];
  for (const item of list) {
    if (stages.length >= MAX_STAGES_PER_ROUND) break;
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const words: string[] = [];
    for (const w of strList(s.words).map((x) => x.toLowerCase())) {
      if (words.length >= opts.weeklyWordCap) break;
      if (taken.has(w) || words.includes(w) || !opts.candidate(w)) continue;
      words.push(w);
    }
    const senseIds = [...new Set(strList(s.senseIds).filter(senseOk))];
    const topicIds = [...new Set(strList(s.topicIds).filter(topicOk))];
    const work = str(s.work);
    const practices: StagePractice[] = [];
    if (words.length) practices.push({ kind: "vocab", words });
    if (senseIds.length) practices.push({ kind: "poly", senseIds });
    if (topicIds.length) practices.push({ kind: "grammar", topicIds });
    if (work) practices.push({ kind: "work", prompt: work });
    if (!practices.length) continue;
    words.forEach((w) => taken.add(w));
    const days = typeof s.days === "number" && Number.isFinite(s.days) ? Math.min(14, Math.max(3, Math.round(s.days))) : 7;
    const n = opts.startIndex + stages.length;
    const stage: GoalStage = {
      id: `r${opts.round}s${n}`,
      round: opts.round,
      title: str(s.title) || `第 ${stages.length + 1} 階段`,
      canDo: str(s.canDo),
      days,
      practices,
    };
    if (stages.length === 0 && opts.start !== false) stage.startedAt = opts.now.toISOString();
    stages.push(stage);
  }
  return { stages, note, reject: "" };
}
