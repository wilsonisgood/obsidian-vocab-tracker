import type { GrammarSkill, SkillStatus } from "../goals/model";
import type { Estimate, GrammarSkillProvider } from "../goals/providers";
import type { GrammarAttempt, GrammarTopicStatus } from "../model/grammar";
import { topicById } from "./catalog";
import { isMastered, MASTERY_MIN_ANSWERED, MASTERY_MIN_RECENT_CORRECT, objectiveStats } from "./progress";

// Grammar as a goal skill (規劃書 17 §8, §2.14): status from the topic's
// status, and how many more questions it likely takes, worked back from the
// mastery bar (each 學習重點: ≥ 3 answered and 4 of the last 5 right).

export const RATE_MIN = 0.5;
export const RATE_MAX = 0.95;
export const RATE_DEFAULT = 0.75;
// A due topic: one review.
export const DUE_ESTIMATE: Estimate = { lo: 2, hi: 3 };

function correctRate(attempts: readonly GrammarAttempt[]): number | undefined {
  return attempts.length ? attempts.filter((a) => a.correct).length / attempts.length : undefined;
}

export interface GrammarProviderDeps {
  statusOf(topicId: string): GrammarTopicStatus;
  attempts(topicId?: string): readonly GrammarAttempt[];
}

export function grammarGoalProvider(deps: GrammarProviderDeps): GrammarSkillProvider {
  const overall = () => correctRate(deps.attempts());
  return {
    kind: "grammar",
    status(skill: GrammarSkill): SkillStatus {
      return deps.statusOf(skill.topicId);
    },
    label(skill: GrammarSkill): string {
      return topicById(skill.topicId)?.title ?? skill.topicId;
    },
    objectives(skill: GrammarSkill) {
      const topic = topicById(skill.topicId);
      if (!topic) return { stable: 0, total: 0 };
      const stats = objectiveStats(topic, deps.attempts(skill.topicId));
      return { stable: stats.filter((s) => isMastered([s])).length, total: stats.length };
    },
    practiced(skill: GrammarSkill) {
      const mine = deps.attempts(skill.topicId);
      return { answered: mine.length, correct: mine.filter((a) => a.correct).length };
    },
    estimate(skill: GrammarSkill): Estimate {
      const status = deps.statusOf(skill.topicId);
      if (status === "mastered") return { lo: 0, hi: 0 };
      if (status === "due") return { ...DUE_ESTIMATE };
      const topic = topicById(skill.topicId);
      if (!topic) return { lo: 0, hi: 0 };
      const mine = deps.attempts(skill.topicId);
      let lo = 0;
      for (const s of objectiveStats(topic, mine)) {
        if (isMastered([s])) continue;
        lo += Math.max(MASTERY_MIN_ANSWERED - s.answered, MASTERY_MIN_RECENT_CORRECT - s.recentCorrect, 0);
      }
      const rate = Math.min(RATE_MAX, Math.max(RATE_MIN, correctRate(mine) ?? overall() ?? RATE_DEFAULT));
      return { lo, hi: Math.ceil(lo / rate) };
    },
  };
}
