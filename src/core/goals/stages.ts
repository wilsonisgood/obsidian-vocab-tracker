import type { VocabEntry } from "../model/entry";
import { goalOrigin, grammarSkills } from "./model";
import type { GoalRecord, GoalStage, StageFeedback, StagePractice } from "./model";
import type { GrammarSkillProvider } from "./providers";

// 規劃書 18: goal → stage → practice. Everything here is computed from
// what the learner has done — no completion counts are stored. Pure.

export const MAX_ACTIVE_STAGED = 3;
export const MAX_STAGES_PER_ROUND = 5;
export const STAGE_DONE_RATIO = 0.8;

// known = placement said 認得; added = in the vocab list, never reviewed;
// studied = reviewed at least once.
export type WordStageState = "known" | "none" | "added" | "studied";
export type SenseStageState = "new" | "learning" | "mastered";

export interface StageProviders {
  grammar: GrammarSkillProvider;
  wordState(word: string): WordStageState;
  senseState(senseId: string): SenseStageState;
}

export interface PracticeProgress {
  kind: StagePractice["kind"];
  done: number;
  total: number;
}
export interface StageProgress {
  items: PracticeProgress[];
  ratio: number;
}

export const isStaged = (g: Pick<GoalRecord, "stages">): boolean => (g.stages?.length ?? 0) > 0;

export const isActiveStaged = (g: GoalRecord): boolean => isStaged(g) && !g.pausedAt && !g.doneAt && !g.deletedAt;

export const activeStagedGoals = (goals: readonly GoalRecord[]): GoalRecord[] => goals.filter(isActiveStaged);

export function canActivate(goals: readonly GoalRecord[], goalId: string): boolean {
  const active = activeStagedGoals(goals);
  return active.some((g) => g.id === goalId) || active.length < MAX_ACTIVE_STAGED;
}

export const currentStage = (g: Pick<GoalRecord, "stages">): GoalStage | undefined => g.stages?.find((s) => !s.doneAt);

export function currentRound(g: Pick<GoalRecord, "stages">): number {
  const cur = currentStage(g);
  if (cur) return cur.round;
  const list = g.stages ?? [];
  return list.length ? list[list.length - 1].round : 0;
}

export const roundDone = (g: Pick<GoalRecord, "stages">): boolean => isStaged(g) && g.stages!.every((s) => !!s.doneAt);

export function workDone(g: Pick<GoalRecord, "writings">, stage: Pick<GoalStage, "startedAt">): boolean {
  if (!stage.startedAt) return false;
  const from = Date.parse(stage.startedAt);
  return (g.writings ?? []).some((w) => Date.parse(w.at) >= from);
}

export function stageProgress(g: GoalRecord, stage: GoalStage, p: StageProviders): StageProgress {
  const items: PracticeProgress[] = [];
  for (const pr of stage.practices) {
    if (pr.kind === "vocab") {
      const done = pr.words.filter((w) => {
        const s = p.wordState(w);
        return s === "known" || s === "studied";
      }).length;
      items.push({ kind: "vocab", done, total: pr.words.length });
    } else if (pr.kind === "poly") {
      items.push({ kind: "poly", done: pr.senseIds.filter((id) => p.senseState(id) === "mastered").length, total: pr.senseIds.length });
    } else if (pr.kind === "grammar") {
      const done = pr.topicIds.filter((topicId) => p.grammar.status({ kind: "grammar", topicId, why: "", level: "precise" }) === "mastered").length;
      items.push({ kind: "grammar", done, total: pr.topicIds.length });
    } else {
      items.push({ kind: "work", done: workDone(g, stage) ? 1 : 0, total: 1 });
    }
  }
  const parts = items.map((i) => (i.total > 0 ? i.done / i.total : 1));
  const ratio = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : 0;
  return { items, ratio };
}

const DAY_MS = 86_400_000;

export function stageDay(stage: Pick<GoalStage, "startedAt">, now: Date): number {
  if (!stage.startedAt) return 1;
  const start = new Date(stage.startedAt);
  const a = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(1, Math.round((b - a) / DAY_MS) + 1);
}

export const stageLength = (stage: Pick<GoalStage, "days" | "extraDays">): number => stage.days + (stage.extraDays ?? 0);

// New words per day for a daily study time in minutes.
export function newWordsPerDay(minutes: number): number {
  if (minutes === 10) return 5;
  if (minutes === 15) return 8;
  if (minutes === 20) return 12;
  return Math.min(20, Math.max(3, Math.round(minutes * 0.55)));
}

// Split `total` among goals by share (absent = even), largest remainder.
export function splitQuota(total: number, goals: readonly GoalRecord[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!goals.length) return out;
  const weights = goals.map((g) => g.share ?? 0);
  const given = weights.filter((w) => w > 0);
  const even = given.length ? given.reduce((a, b) => a + b, 0) / given.length : 1;
  const w = weights.map((x) => (x > 0 ? x : even));
  const sum = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (total * x) / sum);
  const floor = raw.map(Math.floor);
  let left = total - floor.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floor[i]++;
    left--;
  }
  goals.forEach((g, i) => out.set(g.id, floor[i]));
  return out;
}

const sameLocalDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function addedTodayFor(goalId: string, entries: readonly VocabEntry[], now: Date): number {
  const origin = goalOrigin(goalId);
  let n = 0;
  for (const e of entries) {
    if (e.origin !== origin || !e.createdAt) continue;
    const at = new Date(e.createdAt);
    if (!Number.isNaN(at.getTime()) && sameLocalDay(at, now)) n++;
  }
  return n;
}

export function pickStageWords(stage: GoalStage, wordState: (w: string) => WordStageState, cap: number): string[] {
  const out: string[] = [];
  for (const pr of stage.practices) {
    if (pr.kind !== "vocab") continue;
    for (const w of pr.words) {
      if (out.length >= cap) return out;
      if (wordState(w) === "none" && !out.includes(w)) out.push(w);
    }
  }
  return out;
}

export function goalTopicIds(g: GoalRecord): string[] {
  if (isStaged(g)) {
    const cur = currentStage(g);
    const ids: string[] = [];
    for (const pr of cur?.practices ?? []) if (pr.kind === "grammar") for (const t of pr.topicIds) if (!ids.includes(t)) ids.push(t);
    return ids;
  }
  return grammarSkills(g).map((x) => x.skill.topicId);
}

// ── Shared by GoalService (T2) and the goal page (T3), 規劃書 18 P1 ──

export type StagePlanOutcome =
  | { ok: true }
  | { ok: false; reason: "ai-off" | "no-placement" | "too-many-active" | "rejected" | "error"; message?: string };

// What the goal page needs from GoalService for staged goals.
export interface StagePort {
  planStages(goalId: string): Promise<StagePlanOutcome>;
  planNextRound(goalId: string): Promise<StagePlanOutcome>;
  isPlanning(goalId: string): boolean;
  completeStage(goalId: string, stageId: string, feedback: StageFeedback): void;
  extendStage(goalId: string, stageId: string, days: number): void;
  pause(goalId: string): void;
  resume(goalId: string): boolean;
}
