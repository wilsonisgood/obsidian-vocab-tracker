import { t } from "../../core/i18n";
import { grammarSkills, vocabSkills, type GoalRecord, type GoalSentence, type GrammarLevel, type SkillStatus } from "../../core/goals/model";
import type { Estimate, GoalProviders, VocabState } from "../../core/goals/providers";

// View-models for the goal page (規劃書 17 §2.9). Pure, unit-tested.

// ── Local memory: vt-goal-ui:<goal id> ───────────────────────────

export type GoalModuleKey = "sample" | "grammar" | "vocab";
export const GOAL_MODULES: readonly GoalModuleKey[] = ["sample", "grammar", "vocab"];

export interface GoalUiMemory {
  open: GoalModuleKey[];
  masteredOpen: boolean;
}

export function goalUiKey(goalId: string): string {
  return `vt-goal-ui:${goalId}`;
}

// 範例成品 open, the rest folded (Round 2 Q5).
export const DEFAULT_GOAL_UI: GoalUiMemory = { open: ["sample"], masteredOpen: false };

export function parseGoalUi(raw: string | null | undefined): GoalUiMemory {
  if (!raw) return { ...DEFAULT_GOAL_UI, open: [...DEFAULT_GOAL_UI.open] };
  try {
    const v = JSON.parse(raw) as { open?: unknown; masteredOpen?: unknown };
    const open = Array.isArray(v.open) ? GOAL_MODULES.filter((k) => (v.open as unknown[]).includes(k)) : [...DEFAULT_GOAL_UI.open];
    return { open, masteredOpen: v.masteredOpen === true };
  } catch {
    return { ...DEFAULT_GOAL_UI, open: [...DEFAULT_GOAL_UI.open] };
  }
}

// The goal the tab shows: the remembered one if it still exists, else the
// newest.
export function pickGoal(ids: readonly string[], remembered: string | undefined): string | undefined {
  if (remembered && ids.includes(remembered)) return remembered;
  return ids[ids.length - 1];
}

// ── Sample ───────────────────────────────────────────────────────

export interface SampleSegment {
  text: string;
  skill?: number;
}

// The sentence cut at its marks, in order (each mark taken at its first
// occurrence after the previous one; a mark that isn't found is skipped).
export function sampleSegments(s: GoalSentence): SampleSegment[] {
  const out: SampleSegment[] = [];
  let at = 0;
  const marks = s.marks
    .map((m) => ({ m, i: s.en.indexOf(m.text) }))
    .filter((x) => x.i >= 0)
    .sort((a, b) => a.i - b.i);
  for (const { m } of marks) {
    const i = s.en.indexOf(m.text, at);
    if (i < 0) continue;
    if (i > at) out.push({ text: s.en.slice(at, i) });
    out.push({ text: m.text, skill: m.skill });
    at = i + m.text.length;
  }
  if (at < s.en.length) out.push({ text: s.en.slice(at) });
  return out;
}

// ── Grammar rows ─────────────────────────────────────────────────

export interface GrammarRowView {
  index: number;
  topicId: string;
  title: string;
  level: GrammarLevel;
  why: string;
  before?: string;
  after?: string;
  status: SkillStatus;
  objectives: { stable: number; total: number };
  practiced: { answered: number; correct: number };
  estimate: Estimate;
}

export function grammarRows(goal: GoalRecord, p: GoalProviders): { strengthen: GrammarRowView[]; have: GrammarRowView[] } {
  const strengthen: GrammarRowView[] = [];
  const have: GrammarRowView[] = [];
  for (const { skill, index } of grammarSkills(goal)) {
    const status = p.grammar.status(skill);
    const row: GrammarRowView = {
      index,
      topicId: skill.topicId,
      title: p.grammar.label(skill),
      level: skill.level,
      why: skill.why,
      status,
      objectives: p.grammar.objectives(skill),
      practiced: p.grammar.practiced(skill),
      estimate: p.grammar.estimate(skill),
    };
    if (skill.before) row.before = skill.before;
    if (skill.after) row.after = skill.after;
    (status === "mastered" ? have : strengthen).push(row);
  }
  return { strengthen, have };
}

// ── Vocabulary rows ──────────────────────────────────────────────

export interface VocabRowView {
  index: number;
  text: string;
  zh: string;
  example: string;
  state: VocabState;
  entryId?: string;
  // Added from this goal (origin goal:<id>) rather than already in the list.
  fromGoal: boolean;
}

export function vocabRows(goal: GoalRecord, p: GoalProviders, originOf: (entryId: string) => string | undefined): VocabRowView[] {
  return vocabSkills(goal).map(({ skill, index }) => {
    const entryId = p.vocab.entryId(skill);
    const row: VocabRowView = {
      index,
      text: skill.text,
      zh: skill.zh,
      example: skill.example,
      state: p.vocab.state(skill),
      fromGoal: !!entryId && originOf(entryId) === `goal:${goal.id}`,
    };
    if (entryId) row.entryId = entryId;
    return row;
  });
}

// Topic ids on the same routes as the goal's topics and not in it yet
// (調整內容's 「從同一條路線加」, Round 1 Q5).
export function sameRouteTopics(goal: GoalRecord, routeTopicsOf: (topicId: string) => string[]): string[] {
  const have = new Set(goal.skills.flatMap((s) => (s.kind === "grammar" ? [s.topicId] : [])));
  const out: string[] = [];
  for (const id of have) for (const t of routeTopicsOf(id)) if (!have.has(t) && !out.includes(t)) out.push(t);
  return out;
}

// ── Stage planning (規劃書 18 P1) ────────────────────────────────

export const STAGE_TEXT = {
  get aiOff() { return t("goal.stage.text.aiOff"); },
  get noPlacement() { return t("goal.stage.text.noPlacement"); },
  get tooManyActive() { return t("goal.stage.text.tooManyActive"); },
  get rejected() { return t("goal.stage.text.rejected"); },
  get error() { return t("goal.stage.text.error"); },
};

// One line for a failed plan; null when it worked.
export function planFailText(o: { ok: true } | { ok: false; reason: "ai-off" | "no-placement" | "too-many-active" | "rejected" | "error"; message?: string }): string | null {
  if (o.ok) return null;
  switch (o.reason) {
    case "ai-off":
      return STAGE_TEXT.aiOff;
    case "no-placement":
      return STAGE_TEXT.noPlacement;
    case "too-many-active":
      return STAGE_TEXT.tooManyActive;
    case "rejected":
      return o.message || STAGE_TEXT.rejected;
    default:
      return STAGE_TEXT.error;
  }
}

// Buddy's words: the latest round's note wins over the original one.
export const buddyText = (g: { stagesNote?: string; buddy?: string }): string | undefined => g.stagesNote || g.buddy || undefined;
