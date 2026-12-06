import { t, type I18nKey } from "../../core/i18n";
import { startDifficulty } from "../../core/grammar/progress";
import { ROUTES, routeById, routeTopicIds, stageTopics, type Route, type RouteStage } from "../../core/grammar/routes";
import type { GrammarStage, GrammarTopicStatus } from "../../core/model/grammar";
import type { CefrLevel } from "../../core/model/settings";
import { parseBlockParams } from "./params";

// View-models for the vocab-grammar map (規劃書 17 §1.5／§1.6). Pure — no
// "obsidian" import — so it's unit-tested. Strings are in core/i18n
// (grammar.map.*).

// ── Block parameters ─────────────────────────────────────────────

// Legacy difficulty band (1–3 基礎／中級／進階): still accepted in old notes.
export function stageOfDifficulty(difficulty: number): GrammarStage {
  return difficulty >= 7 ? 3 : difficulty >= 4 ? 2 : 1;
}

export interface MapParams {
  // A route id: the one card opened the first time (no memory yet).
  route?: string;
  // Legacy `stage: 2`: opens the routes that have a topic of that band.
  stage?: GrammarStage;
}

// ```vocab-grammar\nroute: time\n``` (id or the plain name), or the old
// ```vocab-grammar\nstage: 2\n``` (1–3, or 基礎／中級／進階).
export function parseMapParams(source: string): MapParams {
  const p = parseBlockParams(source);
  const out: MapParams = {};
  const rawRoute = (p.route ?? "").trim();
  if (rawRoute) {
    const r = routeById(rawRoute.toLowerCase()) ?? ROUTES.find((x) => x.title === rawRoute);
    if (r) out.route = r.id;
  }
  const raw = (p.stage ?? "").trim().toLowerCase();
  if (raw) {
    const byName: Record<string, GrammarStage> = { 基礎: 1, basic: 1, 中級: 2, intermediate: 2, 進階: 3, advanced: 3 };
    const n = byName[raw] ?? Number(raw);
    if (n === 1 || n === 2 || n === 3) out.stage = n;
  }
  return out;
}

// ── Local memory (vt-gr-routes:<note path>) ──────────────────────

export const MEMORY_PREFIX = "vt-gr-routes:";

export interface RouteMemory {
  // Open route cards (route ids).
  open: string[];
  // The stage each route card shows (0-based), once picked.
  stage: Record<string, number>;
  // 最近練習 expanded.
  recentOpen: boolean;
  // 規劃書 17 M2: the tab shown, and the goal picked on 我的目標.
  tab?: "skills" | "goals";
  goal?: string;
}

export function memoryKey(notePath: string): string {
  return `${MEMORY_PREFIX}${notePath}`;
}

// Junk / null → null (no memory yet).
export function parseRouteMemory(raw: string | null | undefined): RouteMemory | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const open = Array.isArray(o.open) ? [...new Set(o.open.filter((x): x is string => typeof x === "string" && !!routeById(x)))] : [];
  const stage: Record<string, number> = {};
  if (typeof o.stage === "object" && o.stage !== null) {
    for (const [id, n] of Object.entries(o.stage as Record<string, unknown>)) {
      const r = routeById(id);
      if (r && typeof n === "number" && Number.isInteger(n) && n >= 0 && n < r.stages.length) stage[id] = n;
    }
  }
  const m: RouteMemory = { open, stage, recentOpen: o.recentOpen === true };
  if (o.tab === "goals") m.tab = "goals";
  if (typeof o.goal === "string" && o.goal) m.goal = o.goal;
  return m;
}

// What the map starts with when the note has no memory yet: everything
// folded, except `route:` (that one card) or the old `stage:` (the routes
// with a topic of that band).
export function initialMemory(params: MapParams, difficultyOf: (topicId: string) => number): RouteMemory {
  let open: string[] = [];
  if (params.route) open = [params.route];
  else if (params.stage) {
    const band = params.stage;
    open = ROUTES.filter((r) => routeTopicIds(r).some((id) => stageOfDifficulty(difficultyOf(id)) === band)).map((r) => r.id);
  }
  return { open, stage: {}, recentOpen: false };
}

// ── Route cards ──────────────────────────────────────────────────

export type StageState = "full" | "part" | "none";

export interface RouteCardView {
  route: Route;
  mastered: number;
  // Started but not mastered yet (learning / due): the ring's lighter arc,
  // so practice shows up before a topic is mastered.
  practised: number;
  total: number;
  states: StageState[];
  // The 「建議從這裡開始」 stage; undefined when nothing's left to start.
  recommended?: number;
}

// full: every topic of the stage mastered; part: any of them touched.
export function stageState(stage: RouteStage, statusOf: (id: string) => GrammarTopicStatus): StageState {
  const st = stageTopics(stage).map((x) => statusOf(x.id));
  if (st.length && st.every((s) => s === "mastered")) return "full";
  return st.some((s) => s !== "new") ? "part" : "none";
}

// 規劃書 17 §1.3／§1.5: the first stage with a 尚未開始／學習中 topic at or
// above the learner's starting difficulty; failing that, the first one
// with any such topic. Due topics don't count (the review button has them).
export function recommendedStage(route: Route, statusOf: (id: string) => GrammarTopicStatus, level: CefrLevel | ""): number | undefined {
  const start = startDifficulty(level);
  const open = (s: RouteStage, minD: number) =>
    stageTopics(s).some((x) => x.difficulty >= minD && (statusOf(x.id) === "new" || statusOf(x.id) === "learning"));
  const i = route.stages.findIndex((s) => open(s, start));
  if (i >= 0) return i;
  const j = route.stages.findIndex((s) => open(s, 0));
  return j >= 0 ? j : undefined;
}

export function routeCards(statusOf: (id: string) => GrammarTopicStatus, level: CefrLevel | ""): RouteCardView[] {
  return ROUTES.map((route) => {
    const ids = routeTopicIds(route);
    const view: RouteCardView = {
      route,
      mastered: ids.filter((id) => statusOf(id) === "mastered").length,
      practised: ids.filter((id) => statusOf(id) === "learning" || statusOf(id) === "due").length,
      total: ids.length,
      states: route.stages.map((s) => stageState(s, statusOf)),
    };
    const rec = recommendedStage(route, statusOf, level);
    if (rec !== undefined) view.recommended = rec;
    return view;
  });
}

// The stage an open card shows: remembered, else the recommended, else ①.
export function shownStage(card: RouteCardView, memory: RouteMemory): number {
  return memory.stage[card.route.id] ?? card.recommended ?? 0;
}

// Progress ring geometry: the dash for `m` of `n` on radius `r`.
export function ringDash(m: number, n: number, r = 15.5): string {
  const c = 2 * Math.PI * r;
  const f = n > 0 ? Math.min(1, m / n) : 0;
  return `${(c * f).toFixed(1)} ${c.toFixed(1)}`;
}

// ── Status / time labels ─────────────────────────────────────────

export function statusLabel(status: GrammarTopicStatus): string {
  return t(`grammar.map.status.${status}` as I18nKey);
}

const pad = (n: number) => String(n).padStart(2, "0");
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// 「今天 21:10」「昨天 22:30」「12/3（三）」, local time.
export function sessionWhen(iso: string, now: Date): string {
  const d = new Date(iso);
  const time = `${d.getHours()}:${pad(d.getMinutes())}`;
  if (sameDay(d, now)) return t("grammar.map.when.today", { time });
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, y)) return t("grammar.map.when.yesterday", { time });
  const wd = t(`grammar.map.weekday.${d.getDay()}` as I18nKey);
  return t("grammar.map.when.date", { m: d.getMonth() + 1, d: d.getDate(), wd });
}
