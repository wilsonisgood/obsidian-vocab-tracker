import { beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "../../../../src/core/i18n";
import type { PracticeQuestion } from "../../../../src/core/model/practice";
import type { LearnEvent } from "../../../../src/core/model/learner";
import { GUESSED } from "../../../../src/services/practice/ScenarioService";
import {
  explainInput,
  groupPracticeMistakes,
  latestWrongGiven,
  mistakeDetail,
  needsExplanation,
  mistakeKey,
  mistakeLabel,
  mistakeLine,
  practiceMistakeCount,
} from "../../../../src/ui/blocks/practice/mistakesPanelModel";

beforeEach(() => setLocale("zh-TW"));

const q = (id: string, errorTag?: string, kind: PracticeQuestion["kind"] = "which-sense"): PracticeQuestion => ({
  id,
  track: "poly",
  scenario: { id: "s", scene: "", seq: 1 },
  kind,
  text: "",
  options: [],
  answerId: "",
  explanation: "",
  focus: { kind: "sense", id: "get.arrive" },
  ...(errorTag ? { errorTag } : {}),
  createdAt: "",
  updatedAt: "",
});

describe("mistakes panel model", () => {
  it("groups by errorTag, biggest first, ties by first appearance", () => {
    const g = groupPracticeMistakes([q("1", "collocation"), q("2", "tense-choice"), q("3", "tense-choice"), q("4", "sense-confusion")]);
    expect(g.map((x) => [x.key, x.questions.length])).toEqual([
      ["tense-choice", 2],
      ["collocation", 1],
      ["sense-confusion", 1],
    ]);
    expect(practiceMistakeCount(g)).toBe(4);
  });
  it("labels are Chinese: grammar tag, poly tag, kind fallback, raw", () => {
    expect(mistakeLabel("tense-choice")).toBe("時態選擇");
    expect(mistakeLabel("sense-confusion")).toBe("意思混淆");
    expect(mistakeLabel(mistakeKey(q("1", undefined, "pick-word")))).toBe("選用字");
    expect(mistakeLabel("para-negation")).toBe("否定意思");
    expect(mistakeLabel(mistakeKey(q("1", undefined, "paraphrase")))).toBe("換句話說");
    expect(mistakeLabel("weird")).toBe("weird");
  });
});

describe("mistakeLine and full lists (1013-3)", () => {
  it("a group lists every question, no cap", () => {
    const qs = ["a", "b", "c", "d", "e"].map((id) => q(id, "sense-confusion"));
    const groups = groupPracticeMistakes(qs);
    expect(groups).toHaveLength(1);
    expect(groups[0].questions.map((x) => x.id)).toEqual(["a", "b", "c", "d", "e"]);
    expect(practiceMistakeCount(groups)).toBe(5);
  });
  it("one line: marks removed, cut to 60", () => {
    expect(mistakeLine("She sat by the [[bank]] today.")).toBe("She sat by the bank today.");
    const long = "word ".repeat(30);
    const out = mistakeLine(long);
    expect(out.length).toBe(60);
    expect(out.endsWith("…")).toBe(true);
  });
});

const ev = (id: string, at: string, result: LearnEvent["result"], given?: string, questionId = "q1"): LearnEvent => ({
  id,
  at,
  track: "vocab",
  focus: { kind: "word", id: "w" },
  result,
  questionId,
  ...(given !== undefined ? { given } : {}),
});

const pick: PracticeQuestion = {
  ...q("q1", undefined, "pick-word"),
  text: "She [[felt]] ____ about it.",
  options: [
    { id: "a", text: "reluctant" },
    { id: "b", text: "eager" },
  ],
  answerId: "a",
};

describe("mistake detail (規劃書 19 §1.5)", () => {
  it("takes the given of the newest wrong event of that question", () => {
    const events = [
      ev("1", "2026-12-01T00:00:00Z", "wrong", "old"),
      ev("3", "2026-12-03T00:00:00Z", "wrong", "newest"),
      ev("2", "2026-12-02T00:00:00Z", "wrong", "mid"),
      ev("4", "2026-12-04T00:00:00Z", "correct", undefined),
      ev("5", "2026-12-05T00:00:00Z", "wrong", "other q", "q2"),
    ];
    expect(latestWrongGiven(events, "q1")).toBe("newest");
    expect(latestWrongGiven(events, "none")).toBeUndefined();
  });

  it("shows picked text and the correct option's text", () => {
    const d = mistakeDetail(pick, [ev("1", "2026-12-01T00:00:00Z", "wrong", "eager")]);
    expect(d).toMatchObject({ given: "eager", guessed: false, correct: "reluctant", original: "She felt ____ about it." });
  });

  it("maps an option id given to its text", () => {
    expect(mistakeDetail(pick, [ev("1", "2026-12-01T00:00:00Z", "wrong", "b")]).given).toBe("eager");
  });

  it("a GUESSED given is a guess, not a picked answer", () => {
    const d = mistakeDetail(pick, [ev("1", "2026-12-01T00:00:00Z", "wrong", GUESSED)]);
    expect(d.guessed).toBe(true);
    expect(d.given).toBe("");
  });

  it("scramble: the correct answer is the original sentence, given is the learner's order", () => {
    const s: PracticeQuestion = { ...q("q1", undefined, "scramble"), text: "I like tea.", options: [], answerId: "" };
    const d = mistakeDetail(s, [ev("1", "2026-12-01T00:00:00Z", "wrong", "tea like I.")]);
    expect(d).toMatchObject({ correct: "I like tea.", given: "tea like I.", original: "I like tea." });
    expect(explainInput(s, d).options).toEqual([]);
  });

  it("no event: empty given", () => {
    expect(mistakeDetail(pick, []).given).toBe("");
  });

  it("asks the AI only when the explanation is empty", () => {
    expect(needsExplanation(pick)).toBe(true);
    expect(needsExplanation({ ...pick, explanation: "  " })).toBe(true);
    expect(needsExplanation({ ...pick, explanation: "因為…" })).toBe(false);
    expect(mistakeDetail({ ...pick, explanation: "因為…" }, []).explanation).toBe("因為…");
  });

  it("builds the AI input from the question", () => {
    const d = mistakeDetail(pick, [ev("1", "2026-12-01T00:00:00Z", "wrong", "eager")]);
    expect(explainInput(pick, d)).toEqual({
      kind: "pick-word",
      text: "She felt ____ about it.",
      options: ["reluctant", "eager"],
      correct: "reluctant",
      given: "eager",
      guessed: false,
    });
  });
});
