import type { GrammarStage } from "../model/grammar";
import type { CefrLevel } from "../model/settings";
import { GRAMMAR_TOPICS } from "./catalog";
import { startDifficulty } from "./progress";
import { routeById, routeTopicIds, stageTopics } from "./routes";

// The 練習中心 grammar tab's filter (第十六波, 規劃書 12). Stored in the
// learner shard (LearnerStore.filter("grammar")) as plain JSON, so every
// read goes through parseGrammarFilter.

export interface GrammarFilter {
  // Legacy (before 規劃書 17): difficulty bands. Still honoured when an old
  // filter has them, but the UI no longer sets them.
  stages: GrammarStage[];
  // Empty = every topic of the chosen route / stage (see topicsInFilter).
  topics: string[];
  // 規劃書 17: one 能力路線 (routes.ts id); absent = 全部路線.
  route?: string;
  // 0-based stage (關卡) of `route`; absent = the whole route.
  step?: number;
}

const STAGES: readonly GrammarStage[] = [1, 2, 3];

export function parseGrammarFilter(v: unknown): GrammarFilter {
  const o = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const stages = STAGES.filter((s) => Array.isArray(o.stages) && o.stages.includes(s));
  const topics: string[] = [];
  if (Array.isArray(o.topics)) {
    for (const t of o.topics) if (typeof t === "string" && t && !topics.includes(t)) topics.push(t);
  }
  const f: GrammarFilter = { stages, topics };
  const r = typeof o.route === "string" ? routeById(o.route) : undefined;
  if (r) {
    f.route = r.id;
    if (typeof o.step === "number" && Number.isInteger(o.step) && o.step >= 0 && o.step < r.stages.length) f.step = o.step;
  }
  return f;
}

// difficulty 1–3 → stage 1, 4–6 → 2, 7–9 → 3.
export function stageOfDifficulty(difficulty: number): GrammarStage {
  return difficulty <= 3 ? 1 : difficulty <= 6 ? 2 : 3;
}

export function startStage(level: CefrLevel | ""): GrammarStage {
  return stageOfDifficulty(startDifficulty(level));
}

// The topics a route filter covers: the stage's (main + shared) or the
// whole route's. Empty when `route` is unknown.
export function routeScope(f: Pick<GrammarFilter, "route" | "step">): string[] {
  const r = f.route ? routeById(f.route) : undefined;
  if (!r) return [];
  const s = f.step !== undefined ? r.stages[f.step] : undefined;
  return s ? stageTopics(s).map((t) => t.id) : routeTopicIds(r);
}

// Topic ids. With a route: that route / stage, narrowed by named topics
// inside it. Legacy stages: catalog order, named topics outside the stages
// ignored. Neither: the named topics, else the learner's starting band.
// Whenever the named topics leave nothing, the whole scope is used.
export function topicsInFilter(f: GrammarFilter, level: CefrLevel | ""): string[] {
  const want = new Set(f.topics);
  const scope = routeScope(f);
  if (scope.length) {
    const named = scope.filter((id) => want.has(id));
    return named.length ? named : scope;
  }
  if (!f.stages.length && f.topics.length) {
    const named = GRAMMAR_TOPICS.filter((t) => want.has(t.id));
    if (named.length) return named.map((t) => t.id);
  }
  const stages = f.stages.length ? f.stages : [startStage(level)];
  const inStages = GRAMMAR_TOPICS.filter((t) => stages.includes(t.stage));
  if (f.topics.length) {
    const named = inStages.filter((t) => want.has(t.id));
    if (named.length) return named.map((t) => t.id);
  }
  return inStages.map((t) => t.id);
}
