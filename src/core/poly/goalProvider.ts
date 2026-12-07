import type { SenseStageState } from "../goals/stages";

// 規劃書 18: where one polysemy sense stands, from its answer stats
// (LearnerModel.senseStats). Mastered = ≥ 2 right and the last two right.
export function senseStageState(stats: { correct: number; wrong: number; recent: boolean[] }): SenseStageState {
  if (stats.correct + stats.wrong === 0) return "new";
  const r = stats.recent;
  if (stats.correct >= 2 && r.length >= 2 && r[r.length - 1] && r[r.length - 2]) return "mastered";
  return "learning";
}
