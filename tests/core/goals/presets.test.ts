import { describe, expect, it } from "vitest";
import { topicById } from "../../../src/core/grammar/catalog";
import { PRESETS, presetGoal } from "../../../src/core/goals/presets";

describe("preset goals (規劃書 17 §2.2)", () => {
  it("has the nine goals with the topics of the plan", () => {
    expect(PRESETS.map((p) => p.id)).toEqual(["intro", "work", "trip", "leave", "advice", "plan", "chart", "opinion", "story"]);
    const ids = (id: string) => PRESETS.find((p) => p.id === id)!.topics.map((t) => t[0]).sort();
    expect(ids("work")).toEqual(["basic-conjunctions", "past-simple", "prepositions-time-place", "present-perfect-vs-past", "relative-clauses-basic"]);
    expect(ids("chart")).toEqual(["comparatives-superlatives", "comparison-advanced", "concession-contrast", "passive-basic", "present-perfect-intro"]);
  });

  it("every preset: real topic ids, a buddy note, phrases with examples, every topic used in the sample", () => {
    for (const p of PRESETS) {
      for (const [id] of p.topics) expect(topicById(id), `${p.id} ${id}`).toBeDefined();
      expect(p.topics).toHaveLength(5);
      expect(p.buddy.length).toBeGreaterThan(40);
      expect(p.phrases.length).toBeGreaterThanOrEqual(3);
      for (const [, zh, ex] of p.phrases) expect(zh && ex).toBeTruthy();
      const used = new Set(p.sample.flat().map(([, id]) => id).filter(Boolean));
      for (const [id, , level, before, after] of p.topics) {
        expect(used.has(id), `${p.id}: ${id} not in the sample`).toBe(true);
        if (level !== "base") expect(before && after, `${p.id}: ${id} before/after`).toBeTruthy();
      }
    }
  });

  it("builds a goal record whose marks point at grammar skills and are in their sentence", () => {
    for (const p of PRESETS) {
      const g = presetGoal(p, new Date("2026-12-06T00:00:00Z"));
      expect(g.id).toBe(`preset:${p.id}`);
      expect(g.source).toBe("preset");
      expect(g.skills.filter((s) => s.kind === "grammar")).toHaveLength(5);
      expect(g.skills.filter((s) => s.kind === "vocab")).toHaveLength(p.phrases.length);
      for (const s of g.sample) {
        expect(s.en).not.toMatch(/\s$/);
        for (const m of s.marks) {
          expect(g.skills[m.skill].kind).toBe("grammar");
          expect(s.en.includes(m.text), `${p.id}: «${m.text}»`).toBe(true);
        }
      }
    }
  });
});
