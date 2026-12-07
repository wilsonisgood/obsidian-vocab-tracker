import { describe, expect, it } from "vitest";
import { presetById, presetGoal } from "../../../src/core/goals/presets";
import { grammarGoalProvider } from "../../../src/core/grammar/goalProvider";
import { vocabGoalProvider } from "../../../src/core/vocab/goalProvider";
import type { VocabEntry } from "../../../src/core/model/entry";
import { matchesFilter } from "../../../src/services/srs/queue";
import { grammarRows, parseGoalUi, pickGoal, sameRouteTopics, sampleSegments, vocabRows } from "../../../src/ui/goals/goalPageModel";
import { setVocabGoalSource, toQueueFilter, vocabGroups } from "../../../src/ui/blocks/practice/vocabFilterModel";

const goal = presetGoal(presetById("work")!, new Date());

describe("goal page model", () => {
  it("memory: sample open by default, junk falls back", () => {
    expect(parseGoalUi(null)).toEqual({ open: ["sample"], masteredOpen: false });
    expect(parseGoalUi("{")).toEqual({ open: ["sample"], masteredOpen: false });
    expect(parseGoalUi(JSON.stringify({ open: ["vocab", "x"], masteredOpen: true }))).toEqual({ open: ["vocab"], masteredOpen: true });
    expect(pickGoal(["a", "b"], "a")).toBe("a");
    expect(pickGoal(["a", "b"], "gone")).toBe("b");
    expect(pickGoal([], undefined)).toBeUndefined();
  });

  it("cuts a sentence at its marks, in order", () => {
    const segs = sampleSegments({ en: "I worked at a studio in Taipei.", marks: [{ text: "in Taipei", skill: 1 }, { text: "worked", skill: 0 }, { text: "nowhere", skill: 2 }] });
    expect(segs).toEqual([{ text: "I " }, { text: "worked", skill: 0 }, { text: " at a studio " }, { text: "in Taipei", skill: 1 }, { text: "." }]);
  });

  it("splits grammar rows into 要加強 and 已具備; vocab rows know where a word came from", () => {
    const entries = [{ id: "w1", word: "result in", liked: true, origin: "goal:preset:work" } as unknown as VocabEntry];
    const p = {
      grammar: grammarGoalProvider({ statusOf: (id) => (id === "past-simple" ? "mastered" : "new"), attempts: () => [] }),
      vocab: vocabGoalProvider(() => entries),
    };
    const rows = grammarRows(goal, p);
    expect(rows.have.map((r) => r.topicId)).toEqual(["past-simple"]);
    expect(rows.strengthen).toHaveLength(4);
    const v = vocabRows(goal, p, (id) => entries.find((e) => e.id === id)?.origin);
    expect(v.find((r) => r.text === "result in")).toMatchObject({ state: "learning", entryId: "w1", fromGoal: true });
    expect(v.find((r) => r.text === "lead a project")).toMatchObject({ state: "none", fromGoal: false });
  });

  it("offers same-route topics not in the goal", () => {
    const extra = sameRouteTopics(goal, (id) => (id === "past-simple" ? ["past-simple", "used-to-past-habit"] : []));
    expect(extra).toEqual(["used-to-past-habit"]);
  });
});

describe("vocab filter: one goal's words (複習這些單字)", () => {
  it("adds a 我的目標 group and turns the pick into entry ids", () => {
    setVocabGoalSource({ options: () => [{ id: "preset:work", label: "寫過去的工作經歷" }], wordIds: () => ["w1"] });
    try {
      const g = vocabGroups({ levels: [], pos: [], folders: [] });
      expect(g.find((x) => x.id === "goal")?.options).toEqual([{ id: "preset:work", label: "寫過去的工作經歷" }]);
      const f = toQueueFilter({ goal: ["preset:work"] }, new Date());
      expect(f.ids).toEqual(["w1"]);
      expect(matchesFilter({ id: "w1", word: "a" } as VocabEntry, f)).toBe(true);
      expect(matchesFilter({ id: "w2", word: "b" } as VocabEntry, f)).toBe(false);
    } finally {
      setVocabGoalSource(null);
    }
    expect(vocabGroups({ levels: [], pos: [], folders: [] }).some((x) => x.id === "goal")).toBe(false);
  });
});

import { buddyText, planFailText, STAGE_TEXT } from "../../../src/ui/goals/goalPageModel";

describe("stage planning text", () => {
  it("one line per failure reason; rejected uses its message", () => {
    expect(planFailText({ ok: true })).toBeNull();
    expect(planFailText({ ok: false, reason: "ai-off" })).toBe(STAGE_TEXT.aiOff);
    expect(planFailText({ ok: false, reason: "no-placement" })).toBe(STAGE_TEXT.noPlacement);
    expect(planFailText({ ok: false, reason: "too-many-active" })).toBe(STAGE_TEXT.tooManyActive);
    expect(planFailText({ ok: false, reason: "rejected", message: "階段太多" })).toBe("階段太多");
    expect(planFailText({ ok: false, reason: "rejected" })).toBe(STAGE_TEXT.rejected);
    expect(planFailText({ ok: false, reason: "error", message: "boom" })).toBe(STAGE_TEXT.error);
  });
  it("stagesNote wins over buddy", () => {
    expect(buddyText({ stagesNote: "新", buddy: "舊" })).toBe("新");
    expect(buddyText({ buddy: "舊" })).toBe("舊");
    expect(buddyText({})).toBeUndefined();
  });
});
