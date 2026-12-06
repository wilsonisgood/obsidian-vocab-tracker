import { grammarSkills, vocabSkills, type GoalRecord, type GrammarSkill } from "./model";
import type { Estimate, GoalProviders } from "./providers";

// What a goal stands at, computed live (規劃書 17 §2.9／§2.14), never stored.

// 一輪 = 6 questions (DEFAULT_QUESTION_COUNT / SCENARIO_REFILL_COUNT).
export const ROUND_SIZE = 6;

export interface GoalSummary {
  grammar: {
    total: number;
    have: number; // mastered
    // Indexes (into goal.skills) of grammar skills not mastered yet, in order.
    missing: number[];
    mastered: number[];
  };
  vocab: { total: number; inList: number; mature: number };
  // 約 a–b 輪 for the missing grammar; null when nothing's missing.
  rounds: Estimate | null;
  // Questions, summed.
  questions: Estimate;
}

export function roundsOf(q: Estimate): Estimate {
  return { lo: Math.ceil(q.lo / ROUND_SIZE), hi: Math.ceil(q.hi / ROUND_SIZE) };
}

export function goalSummary(goal: GoalRecord, p: GoalProviders): GoalSummary {
  const gs = grammarSkills(goal);
  const missing: number[] = [];
  const mastered: number[] = [];
  let lo = 0;
  let hi = 0;
  for (const { skill, index } of gs) {
    if (p.grammar.status(skill) === "mastered") {
      mastered.push(index);
      continue;
    }
    missing.push(index);
    const e = p.grammar.estimate(skill);
    lo += e.lo;
    hi += e.hi;
  }
  const vs = vocabSkills(goal);
  let inList = 0;
  let mature = 0;
  for (const { skill } of vs) {
    const st = p.vocab.state(skill);
    if (st !== "none") inList++;
    if (st === "mature") mature++;
  }
  const questions = { lo, hi };
  return {
    grammar: { total: gs.length, have: mastered.length, missing, mastered },
    vocab: { total: vs.length, inList, mature },
    rounds: missing.length ? roundsOf(questions) : null,
    questions,
  };
}

// Topic ids of the grammar skills still to practise (「練還缺的」).
export function missingTopicIds(goal: GoalRecord, p: GoalProviders): string[] {
  return goalSummary(goal, p).grammar.missing.map((i) => (goal.skills[i] as GrammarSkill).topicId);
}

// 「約 3–4 輪」 / 「約 3 輪」 numbers as one string piece: "3–4" or "3".
export function rangeText(e: Estimate): string {
  return e.lo === e.hi ? String(e.lo) : `${e.lo}–${e.hi}`;
}

// The six theme colours a goal's grammar skills take, in order (no red:
// reads as an error; no yellow: unreadable on light themes).
export const GOAL_COLORS = ["blue", "orange", "green", "purple", "pink", "cyan"] as const;

export function skillColor(goal: GoalRecord, skillIndex: number): string {
  const order = goal.skills.map((s, i) => (s.kind === "grammar" ? i : -1)).filter((i) => i >= 0);
  const k = order.indexOf(skillIndex);
  return GOAL_COLORS[(k < 0 ? 0 : k) % GOAL_COLORS.length];
}
