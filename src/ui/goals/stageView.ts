import { t } from "../../core/i18n";
import type { GoalRecord, GoalStage, StagePractice } from "../../core/goals/model";
import { senseById } from "../../core/poly/catalog";
import { STAGE_DONE_RATIO, currentStage, isStaged, roundDone, stageDay, stageLength, stageProgress, type StageProviders } from "../../core/goals/stages";

// View-model of a goal's stages for the goal page (規劃書 18 P1 §3). Pure.
// Wording avoids 達標／考核／落後: there is no deadline, only a rough pace.

export type StageState = "done" | "current" | "future";

export interface PracticeView {
  kind: StagePractice["kind"];
  label: string;
  done: number;
  total: number;
  // 0..1, for the bar.
  ratio: number;
  // Poly practice: the senses to open.
  senseIds?: string[];
}

export interface StageView {
  id: string;
  title: string;
  canDo: string;
  state: StageState;
  // 「第 3 天 / 約 7 天」; only the current stage has one.
  dayText?: string;
  day: number;
  length: number;
  practices: PracticeView[];
  ratio: number;
  // Current stage and practice reached STAGE_DONE_RATIO → 「這個階段完成」.
  canComplete: boolean;
  // 規劃書 18 P3: Buddy's recap of a done stage; recapping = it is being written.
  recap?: string;
  recapping: boolean;
}

export interface GoalStagesView {
  stages: StageView[];
  paused: boolean;
  // Every stage of the round is done → 「排下一輪」.
  roundDone: boolean;
  round: number;
  currentId?: string;
}

const PREVIEW_WORDS = 4;

function labelOf(pr: StagePractice, p: StageProviders): string {
  if (pr.kind === "vocab") {
    const head = pr.words.slice(0, PREVIEW_WORDS).join("、");
    return t("goal.stage.label.vocab", { list: `${head}${pr.words.length > PREVIEW_WORDS ? "…" : ""}` });
  }
  if (pr.kind === "poly") {
    const names = pr.senseIds.map((id) => {
      const s = senseById(id);
      return s ? `${s.word}（${s.zh}）` : id;
    });
    return t("goal.stage.label.poly", { list: `${names.slice(0, 3).join("、")}${names.length > 3 ? "…" : ""}` });
  }
  if (pr.kind === "grammar") {
    const names = pr.topicIds.map((topicId) => p.grammar.label({ kind: "grammar", topicId, why: "", level: "precise" }));
    return t("goal.stage.label.grammar", { list: names.join("、") });
  }
  return t("goal.stage.label.work", { text: pr.prompt });
}

export const dayText = (stage: Pick<GoalStage, "startedAt" | "days" | "extraDays">, now: Date): string =>
  t("goal.stage.day", { day: stageDay(stage, now), n: stageLength(stage) });

// null = not a staged goal (the page shows it the old way).
export function buildStageView(goal: GoalRecord, p: StageProviders, now: Date, isRecapping: (stageId: string) => boolean = () => false): GoalStagesView | null {
  if (!isStaged(goal)) return null;
  const cur = currentStage(goal);
  const stages = goal.stages!.map((s): StageView => {
    const prog = stageProgress(goal, s, p);
    const state: StageState = s.doneAt ? "done" : s === cur ? "current" : "future";
    const practices = s.practices.map((pr, i): PracticeView => {
      const it = prog.items[i];
      const v: PracticeView = { kind: pr.kind, label: labelOf(pr, p), done: it.done, total: it.total, ratio: it.total > 0 ? Math.min(1, it.done / it.total) : 0 };
      if (pr.kind === "poly") v.senseIds = [...pr.senseIds];
      return v;
    });
    const view: StageView = {
      id: s.id,
      title: s.title,
      canDo: s.canDo,
      state,
      day: stageDay(s, now),
      length: stageLength(s),
      practices,
      ratio: prog.ratio,
      canComplete: state === "current" && prog.ratio >= STAGE_DONE_RATIO,
      recapping: state === "done" && !s.recap && isRecapping(s.id),
    };
    if (state === "done" && s.recap) view.recap = s.recap;
    if (state === "current") view.dayText = dayText(s, now);
    return view;
  });
  const out: GoalStagesView = { stages, paused: !!goal.pausedAt, roundDone: roundDone(goal), round: cur?.round ?? goal.stages![goal.stages!.length - 1].round };
  if (cur) out.currentId = cur.id;
  return out;
}
