// 我的目標 (規劃書 17 §3.2／§8): a goal is an English writing / speaking
// task with the skills it needs. Grammar and vocabulary are two kinds of
// skill; the goal code never reaches into either — it asks a SkillProvider
// (providers.ts). Stored in learner.json `goals`, merged by id (newer
// updatedAt wins, deletedAt is a tombstone).

export type GoalSource = "preset" | "ai";

// base = already known, the sample's skeleton; rich / precise = this
// goal's next step (更豐富／更精準).
export type GrammarLevel = "base" | "rich" | "precise";

export interface GrammarSkill {
  kind: "grammar";
  topicId: string;
  // 在這個目標裡用來… (≤ 25 字)
  why: string;
  level: GrammarLevel;
  // 原本可能這樣寫 → 加強後 (rich / precise only).
  before?: string;
  after?: string;
  excluded?: boolean;
}

export interface VocabSkill {
  kind: "vocab";
  text: string;
  zh: string;
  // An example sentence, from the sample when it has one.
  example: string;
  // Filled once the word is in (or found in) the vocab list.
  entryId?: string;
  excluded?: boolean;
}

export type GoalSkill = GrammarSkill | VocabSkill;

// A highlighted piece of one sample sentence; `skill` indexes skills.
export interface GoalMark {
  text: string;
  skill: number;
}

export interface GoalSentence {
  en: string;
  marks: GoalMark[];
}

export interface GoalWriting {
  notePath: string;
  at: string;
  score?: number;
}

// 規劃書 18 §2／§3-A: a goal's stages — about a week each, ≤ 5 per round.
export type StagePractice =
  | { kind: "vocab"; words: string[] } // CEFR-J lemmas, lowercase, in learning order
  | { kind: "poly"; senseIds: string[] } // PolySense ids ("get.arrive")
  | { kind: "grammar"; topicIds: string[] } // GrammarTopic ids
  | { kind: "work"; prompt: string }; // 作品：寫寫看的題目
export type StageFeedback = "tooMuch" | "right" | "tooLittle";
export interface GoalStage {
  id: string; // `r${round}s${n}`, never renumbered
  round: number; // 1-based
  title: string;
  canDo: string;
  days: number; // planned days, default 7
  practices: StagePractice[];
  startedAt?: string;
  doneAt?: string;
  feedback?: StageFeedback;
  extraDays?: number;
  // 規劃書 18 §3-G: Buddy's recap of this stage (<= 200 chars).
  recap?: string;
}

export interface GoalRecord {
  // "preset:<id>" for a preset goal; random otherwise.
  id: string;
  source: GoalSource;
  // What the learner typed (a preset: its Chinese title).
  text: string;
  title: { en: string; zh: string };
  sample: GoalSentence[];
  skills: GoalSkill[];
  buddy?: string;
  basis?: string[];
  createdAt: string;
  updatedAt: string;
  doneAt?: string;
  deletedAt?: string;
  // M3.
  writings?: GoalWriting[];
  // 規劃書 18; absent = shown the old way.
  stages?: GoalStage[];
  // Buddy's words on the latest round (≤ 200 chars).
  stagesNote?: string;
  // ISO; paused.
  pausedAt?: string;
  // 1–100: this goal's share of the day; absent = even split.
  share?: number;
}

export type SkillStatus = "new" | "learning" | "mastered" | "due";

export const GOAL_ORIGIN_PREFIX = "goal:";
export type GoalOrigin = `goal:${string}`;

export function goalOrigin(goalId: string): GoalOrigin {
  return `${GOAL_ORIGIN_PREFIX}${goalId}`;
}

export function originGoalId(origin: string | undefined): string | null {
  return origin?.startsWith(GOAL_ORIGIN_PREFIX) ? origin.slice(GOAL_ORIGIN_PREFIX.length) || null : null;
}

// The practice-pool lane of one goal (PoolItem.lane).
export function goalLane(goalId: string): string {
  return `goal:${goalId}`;
}

export function grammarSkills(g: Pick<GoalRecord, "skills">): { skill: GrammarSkill; index: number }[] {
  const out: { skill: GrammarSkill; index: number }[] = [];
  g.skills.forEach((skill, index) => {
    if (skill.kind === "grammar" && !skill.excluded) out.push({ skill, index });
  });
  return out;
}

export function vocabSkills(g: Pick<GoalRecord, "skills">): { skill: VocabSkill; index: number }[] {
  const out: { skill: VocabSkill; index: number }[] = [];
  g.skills.forEach((skill, index) => {
    if (skill.kind === "vocab" && !skill.excluded) out.push({ skill, index });
  });
  return out;
}

export function liveGoals(goals: readonly GoalRecord[]): GoalRecord[] {
  return goals.filter((g) => !g.deletedAt).sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}
