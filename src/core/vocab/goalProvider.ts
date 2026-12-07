import type { VocabSkill } from "../goals/model";
import type { WordStageState } from "../goals/stages";
import type { VocabSkillProvider, VocabState } from "../goals/providers";
import type { VocabEntry } from "../model/entry";
import { SrsState } from "../model/srs";

// Vocabulary as a goal skill (規劃書 17 §8, Round 4 Q2): in the list = a
// liked entry; 已熟悉 = the SRS "mature" the rest of the plugin uses
// (review state, stability ≥ 21 days).

export const MATURE_STABILITY_DAYS = 21;

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function vocabGoalProvider(entries: () => readonly VocabEntry[]): VocabSkillProvider {
  const find = (skill: VocabSkill): VocabEntry | undefined => {
    const list = entries();
    const byId = skill.entryId ? list.find((e) => e.id === skill.entryId && !e.deletedAt) : undefined;
    if (byId) return byId;
    const k = key(skill.text);
    return list.find((e) => !e.deletedAt && key(e.word) === k);
  };
  return {
    kind: "vocab",
    entryId: (skill) => find(skill)?.id,
    state(skill): VocabState {
      const e = find(skill);
      if (!e || e.liked !== true) return "none";
      const s = e.srs;
      return s && s.state === SrsState.Review && s.stability >= MATURE_STABILITY_DAYS ? "mature" : "learning";
    },
  };
}

// 規劃書 18: a word's state for stage progress. known = 起點檢測認得;
// none = not in the list; added = listed, never reviewed; studied = reviewed.
export function wordStageStateOf(entries: () => readonly VocabEntry[], known: () => ReadonlySet<string>): (word: string) => WordStageState {
  return (word) => {
    const k = key(word);
    if (known().has(k)) return "known";
    const e = entries().find((x) => !x.deletedAt && key(x.word) === k);
    if (!e || e.liked !== true) return "none";
    return !e.srs || e.srs.state === SrsState.New ? "added" : "studied";
  };
}
