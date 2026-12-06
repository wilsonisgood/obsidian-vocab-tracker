import { describe, expect, it } from "vitest";
import { GoalPlanError, parseGoalPlan, type ParseGoalDeps } from "../../../src/core/goals/parse";
import type { SkillStatus } from "../../../src/core/goals/model";

const D: Record<string, number> = { "past-simple": 1, "present-perfect-vs-past": 4, "relative-clauses-basic": 3, "basic-conjunctions": 3 };
const deps = (st: Record<string, SkillStatus> = {}): ParseGoalDeps => ({
  difficulty: (id) => D[id],
  order: (id) => Object.keys(D).indexOf(id),
  status: (id) => st[id] ?? "new",
});

const raw = (over: Record<string, unknown> = {}) => ({
  reject: "",
  title_en: "Write about my work",
  title_zh: "寫工作經歷",
  topics: [
    { id: "relative-clauses-basic", why: "補充說明", kind: "rich", before: "a", after: "b" },
    { id: "past-simple", why: "交代經歷", kind: "base", before: "", after: "" },
    { id: "made-up", why: "x", kind: "rich", before: "", after: "" },
    { id: "present-perfect-vs-past", why: "到現在的成果", kind: "precise", before: "c", after: "d" },
    { id: "past-simple", why: "dup", kind: "rich", before: "", after: "" },
  ],
  sample: [
    { en: "I worked at a studio.", marks: [{ text: "worked", topicId: "past-simple" }, { text: "nope", topicId: "past-simple" }, { text: "studio", topicId: "made-up" }] },
    { en: "I have led projects that grew.", marks: [{ text: "have led", topicId: "present-perfect-vs-past" }, { text: "that grew", topicId: "relative-clauses-basic" }] },
  ],
  phrases: [
    { text: "lead a project", zh: "主導專案", example: "" },
    { text: "Lead a project", zh: "dup", example: "" },
    { text: "studio", zh: "工作室", example: "x" },
  ],
  buddy: "加油",
  basis: ["a", "b", "c", "d", "e"],
  ...over,
});

describe("parseGoalPlan (規劃書 17 §2.3)", () => {
  it("rejects a non-English task", () => {
    expect(parseGoalPlan({ reject: "這是程式課" }, deps())).toEqual({ reject: "這是程式課" });
  });

  it("drops unknown / duplicate ids, sorts base first, fixes levels against the record", () => {
    const r = parseGoalPlan(raw(), deps({ "past-simple": "mastered" }));
    if (!("ok" in r)) throw new Error("rejected");
    const g = r.ok.skills.filter((s) => s.kind === "grammar");
    expect(g.map((s) => s.kind === "grammar" && s.topicId)).toEqual(["past-simple", "relative-clauses-basic", "present-perfect-vs-past"]);
    expect(g[0]).toMatchObject({ level: "base" });
    expect(g[1]).toMatchObject({ level: "rich", before: "a", after: "b" });
    expect(r.ok.basis).toHaveLength(4);
  });

  it("base that isn't mastered becomes precise without before/after; strengthen that is mastered becomes base", () => {
    const r = parseGoalPlan(raw(), deps({ "relative-clauses-basic": "mastered" }));
    if (!("ok" in r)) throw new Error("rejected");
    const by = Object.fromEntries(r.ok.skills.flatMap((s) => (s.kind === "grammar" ? [[s.topicId, s]] : [])));
    expect(by["past-simple"]).toEqual({ kind: "grammar", topicId: "past-simple", why: "交代經歷", level: "precise" });
    expect(by["relative-clauses-basic"].level).toBe("base");
  });

  it("keeps only marks inside the topics and the sentence, pointing at skill indexes", () => {
    const r = parseGoalPlan(raw(), deps({ "past-simple": "mastered" }));
    if (!("ok" in r)) throw new Error("rejected");
    const [s1, s2] = r.ok.sample;
    expect(s1.marks).toEqual([{ text: "worked", skill: 0 }]);
    expect(s2.marks.map((m) => r.ok.skills[m.skill].kind === "grammar" && (r.ok.skills[m.skill] as { topicId: string }).topicId)).toEqual([
      "present-perfect-vs-past",
      "relative-clauses-basic",
    ]);
  });

  it("phrases: de-duplicated, an empty example borrows the sample sentence", () => {
    const r = parseGoalPlan(raw({ phrases: [{ text: "studio", zh: "工作室", example: "" }, { text: "Studio", zh: "", example: "" }] }), deps());
    if (!("ok" in r)) throw new Error("rejected");
    const v = r.ok.skills.filter((s) => s.kind === "vocab");
    expect(v).toEqual([{ kind: "vocab", text: "studio", zh: "工作室", example: "I worked at a studio." }]);
  });

  it("fails when fewer than 2 topics or nothing to strengthen is left", () => {
    expect(() => parseGoalPlan(raw({ topics: [{ id: "past-simple", why: "", kind: "base", before: "", after: "" }] }), deps())).toThrow(GoalPlanError);
    expect(() =>
      parseGoalPlan(
        raw({ topics: [{ id: "past-simple", kind: "base" }, { id: "basic-conjunctions", kind: "base" }] }),
        deps({ "past-simple": "mastered", "basic-conjunctions": "mastered" })
      )
    ).toThrow(GoalPlanError);
  });
});
