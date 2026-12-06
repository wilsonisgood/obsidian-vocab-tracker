import type { VocabSkill } from "../goals/model";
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
