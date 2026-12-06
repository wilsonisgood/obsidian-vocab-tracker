import type { GrammarStage } from "../model/grammar";
import type { CefrLevel } from "../model/settings";
import { GRAMMAR_TOPICS } from "./catalog";
import { startDifficulty } from "./progress";
import { routeById, routeTopicIds, stageById, stageTopics } from "./routes";

// The 練習中心 grammar tab's filter (第十六波, 規劃書 12). Stored in the
// learner shard (LearnerStore.filter("grammar")) as plain JSON, so every
// read goes through parseGrammarFilter.

export interface GrammarFilter {
  // Legacy (before 規劃書 17): difficulty bands. Still honoured when an old
  // filter has them, but the UI no longer sets them.
  stages: GrammarStage[];
  // Empty = every topic of the chosen route / stage (see topicsInFilter).
  topics: string[];
  // 規劃書 17: 能力路線 ids (routes.ts); absent = 全部路線.
  routes?: string[];
  // 關卡 ids ("time/3") of the chosen routes. A route with none of its
  // stages listed counts whole.
  steps?: string[];
  // 規劃書 17 M2 「練還缺的」: practising one goal (its id). The tab then
  // shows the goal bar and uses the goal's own pool; routes / topics above
  // are kept for when the learner goes back to normal practice.
  goal?: string;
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
  if (typeof o.goal === "string" && o.goal) f.goal = o.goal;
  // Older M1 builds stored one `route` + a 0-based `step`.
  const rawRoutes: unknown[] = Array.isArray(o.routes) ? o.routes : typeof o.route === "string" ? [o.route] : [];
  const routes: string[] = [];
  for (const id of rawRoutes) if (typeof id === "string" && routeById(id) && !routes.includes(id)) routes.push(id);
  if (!routes.length) return f;
  f.routes = routes;
  const rawSteps: unknown[] = Array.isArray(o.steps)
    ? o.steps
    : typeof o.step === "number" && Number.isInteger(o.step) && typeof o.route === "string"
      ? [`${o.route}/${o.step + 1}`]
      : [];
  const steps: string[] = [];
  for (const id of rawSteps) {
    const w = typeof id === "string" ? stageById(id) : undefined;
    if (w && routes.includes(w.route.id) && !steps.includes(w.stage.id)) steps.push(w.stage.id);
  }
  if (steps.length) f.steps = steps;
  return f;
}

// difficulty 1–3 → stage 1, 4–6 → 2, 7–9 → 3.
export function stageOfDifficulty(difficulty: number): GrammarStage {
  return difficulty <= 3 ? 1 : difficulty <= 6 ? 2 : 3;
}

export function startStage(level: CefrLevel | ""): GrammarStage {
  return stageOfDifficulty(startDifficulty(level));
}

// The topics a route filter covers, in route order without duplicates:
// per chosen route, its chosen stages' topics (main + shared), or the whole
// route when none of its stages is chosen. Empty without routes.
export function routeScope(f: Pick<GrammarFilter, "routes" | "steps">): string[] {
  const out: string[] = [];
  const add = (id: string) => {
    if (!out.includes(id)) out.push(id);
  };
  for (const rid of f.routes ?? []) {
    const r = routeById(rid);
    if (!r) continue;
    const picked = r.stages.filter((s) => f.steps?.includes(s.id));
    if (picked.length) for (const s of picked) stageTopics(s).forEach((t) => add(t.id));
    else routeTopicIds(r).forEach(add);
  }
  return out;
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
