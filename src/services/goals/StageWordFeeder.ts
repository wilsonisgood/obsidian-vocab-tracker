import { effectiveDailyWords } from "../../core/buddy/care";
import type { CareState } from "../../core/model/learner";
import { goalOrigin, type GoalRecord } from "../../core/goals/model";
import { activeStagedGoals, addedTodayFor, currentStage, newWordsPerDay, pickStageWords, splitQuota, type WordStageState } from "../../core/goals/stages";
import type { VocabEntry } from "../../core/model/entry";
import type { AddGoalWord } from "./GoalService";

// 規劃書 18 P1: each day, adds a small batch of the current stage's words
// to the vocab list. The daily cap comes from the daily minutes, split among
// active staged goals by share, minus what each goal already added today.

export interface StageWordFeederDeps {
  goals(): readonly GoalRecord[];
  entries(): readonly VocabEntry[];
  wordState(word: string): WordStageState;
  dailyMinutes(): number;
  addWord(w: AddGoalWord): Promise<unknown>;
  // 規劃書 18 P3 照顧心態: a lighter load or a holiday the learner agreed to.
  care?: () => CareState | undefined;
  clock?: () => Date;
}

export class StageWordFeeder {
  private running = false;

  constructor(private deps: StageWordFeederDeps) {}

  async run(): Promise<{ added: number }> {
    if (this.running) return { added: 0 };
    this.running = true;
    let added = 0;
    try {
      const now = (this.deps.clock ?? (() => new Date()))();
      const active = activeStagedGoals(this.deps.goals());
      const quota = splitQuota(effectiveDailyWords(newWordsPerDay(this.deps.dailyMinutes()), this.deps.care?.(), now), active);
      for (const goal of active) {
        const stage = currentStage(goal);
        if (!stage?.startedAt) continue;
        const left = (quota.get(goal.id) ?? 0) - addedTodayFor(goal.id, this.deps.entries(), now);
        if (left <= 0) continue;
        for (const word of pickStageWords(stage, this.deps.wordState, left)) {
          try {
            await this.deps.addWord({ word, zh: "", example: "", origin: goalOrigin(goal.id) });
            added++;
          } catch (e) {
            console.error("[StageWordFeeder] addWord failed", word, e);
            return { added };
          }
        }
      }
      return { added };
    } finally {
      this.running = false;
    }
  }
}
