import { BUDDY_TASKS, buddyDigest, goalAdjust } from "./buddy";
import { diaryWrite } from "./diary";
import { DNA_TASKS } from "./dna";
import { EMOJI_TASKS } from "./emoji";
import { FAMILY_TASKS } from "./family";
import { GLOSS_TASKS } from "./gloss";
import { NOTE_TASKS } from "./note";
import { mistakeExplain } from "./mistakeExplain";
import { notePassageWrite } from "./notePassage";
import { GRAMMAR_TASKS as GRAMMAR_EXPLAIN_TASKS } from "./grammarExplain";
import { GRAMMAR_TASKS as GRAMMAR_GRADE_TASKS } from "./grammarGrade";
import { GRAMMAR_TASKS as GRAMMAR_QUESTION_TASKS } from "./grammarQuestions";
import { GRAMMAR_TASKS as GRAMMAR_VISUAL_TASKS } from "./grammarVisual";
import { GRAMMAR_NOTE_TASKS } from "./grammarRecentNote";
import { BUDDY_CARD_TASKS } from "./buddyCard";
import { GOAL_TASKS } from "./goalPlan";
import { WRITE_TASKS } from "./writeGrade";
import { reportAdvise } from "./report";
import { reportAnalyze } from "./reportAnalyze";
import { reportReview } from "./reportReview";
import { PARAGRAPH_TASKS } from "./paragraph";
import { PARAPHRASE_TASKS } from "./paraphrase";
import { PRACTICE_TASKS } from "./practiceScenario";
import { TRIVIA_TASKS } from "./trivia";
import type { AiTask, Surface } from "./types";
import { VERB_TASKS } from "./verbUsage";
import { WORD_TASKS } from "./word";

// Registry of every AI task (規劃書 06 §6.3). QuickActions (M4) renders
// `forSurface(s).filter(t => t.label)` as buttons.
//
// Stored loosely typed: each task's input type is only known at its call
// site, which looks the task up by its exported constant, not by string.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTask = AiTask<any, unknown>;

export class TaskRegistry {
  private tasks = new Map<string, AnyTask>();

  constructor(initial: AnyTask[] = []) {
    for (const t of initial) this.register(t);
  }

  register(task: AnyTask): void {
    if (this.tasks.has(task.id)) throw new Error(`AI task "${task.id}" is already registered`);
    this.tasks.set(task.id, task);
  }

  get(id: string): AnyTask | undefined {
    return this.tasks.get(id);
  }

  forSurface(surface: Surface): AnyTask[] {
    return [...this.tasks.values()].filter((t) => t.surface === surface);
  }

  all(): AnyTask[] {
    return [...this.tasks.values()];
  }
}

export function defaultTaskRegistry(): TaskRegistry {
  return new TaskRegistry([
    ...PARAGRAPH_TASKS,
    ...WORD_TASKS,
    ...FAMILY_TASKS,
    ...EMOJI_TASKS,
    ...VERB_TASKS,
    ...TRIVIA_TASKS,
    ...BUDDY_TASKS,
    buddyDigest,
    goalAdjust,
    ...DNA_TASKS,
    ...GRAMMAR_EXPLAIN_TASKS,
    ...GRAMMAR_QUESTION_TASKS,
    ...GRAMMAR_GRADE_TASKS,
    ...GRAMMAR_VISUAL_TASKS,
    ...GRAMMAR_NOTE_TASKS,
    ...BUDDY_CARD_TASKS,
    ...GOAL_TASKS,
    ...WRITE_TASKS,
    ...PRACTICE_TASKS,
    ...PARAPHRASE_TASKS,
    ...GLOSS_TASKS,
    ...NOTE_TASKS,
    diaryWrite,
    notePassageWrite,
    mistakeExplain,
    reportAdvise,
    reportAnalyze,
    reportReview,
  ]);
}
