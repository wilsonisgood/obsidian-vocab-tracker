import type { GrammarSkill, SkillStatus, VocabSkill } from "./model";

// What a goal needs to know about one kind of skill (規劃書 17 §8). The
// grammar and vocabulary providers live with their own code
// (core/grammar/goalProvider.ts, core/vocab/goalProvider.ts); the goal code
// only sees these interfaces.

// Questions still needed, as a range (「約 6–8 題」).
export interface Estimate {
  lo: number;
  hi: number;
}

export interface GrammarSkillProvider {
  kind: "grammar";
  status(skill: GrammarSkill): SkillStatus;
  estimate(skill: GrammarSkill): Estimate;
  label(skill: GrammarSkill): string;
  // 學習重點 that already meet the mastery bar / all of them.
  objectives(skill: GrammarSkill): { stable: number; total: number };
  // Every answer on the topic so far, from any practice surface (主題頁,
  // 練習中心, 錯題本, 目標練習 — they all share one attempt log).
  practiced(skill: GrammarSkill): { answered: number; correct: number };
}

// Vocabulary: not in the list / learning / mature (SRS 已熟悉).
export type VocabState = "none" | "learning" | "mature";

export interface VocabSkillProvider {
  kind: "vocab";
  state(skill: VocabSkill): VocabState;
  // The vocab entry the phrase is (lowercase match / WordIndex), if any.
  entryId(skill: VocabSkill): string | undefined;
}

export interface GoalProviders {
  grammar: GrammarSkillProvider;
  vocab: VocabSkillProvider;
}
