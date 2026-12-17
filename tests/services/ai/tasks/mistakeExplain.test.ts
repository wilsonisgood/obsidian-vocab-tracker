import { describe, expect, it } from "vitest";
import { defaultLearnerProfile } from "../../../../src/core/model/settings";
import { defaultTaskRegistry } from "../../../../src/services/ai/tasks/registry";
import {
  mistakeExplain,
  parseMistakeExplain,
  type MistakeExplainInput,
} from "../../../../src/services/ai/tasks/mistakeExplain";

const INPUT: MistakeExplainInput = {
  kind: "pick-word",
  text: "She felt ____ about it.",
  options: ["reluctant", "eager"],
  correct: "reluctant",
  given: "eager",
  guessed: false,
};
const ctx = { profile: defaultLearnerProfile(), history: [] };
const userOf = (i: MistakeExplainInput) => mistakeExplain.build(i, ctx).messages.at(-1)?.content ?? "";

describe("mistake.explain build", () => {
  it("is a registered fast-tier task with the question, options, answer and pick", () => {
    expect(defaultTaskRegistry().get("mistake.explain")).toBeDefined();
    expect(mistakeExplain.build(INPUT, ctx).tier).toBe("fast");
    const user = userOf(INPUT);
    expect(user).toContain("She felt ____ about it.");
    expect(user).toContain("reluctant / eager");
    expect(user).toContain("〔正確答案〕reluctant");
    expect(user).toContain("選的〕eager");
  });

  it("a guess says so instead of a pick; scramble shows the learner's order", () => {
    expect(userOf({ ...INPUT, given: "", guessed: true })).toContain("我是猜的");
    const u = userOf({ kind: "scramble", text: "I like tea.", options: [], correct: "I like tea.", given: "tea like I.", guessed: false });
    expect(u).toContain("排的順序〕tea like I.");
    expect(u).not.toContain("〔選項〕");
  });
});

describe("mistake.explain parse", () => {
  it("drops fences and headings", () => {
    expect(parseMistakeExplain("```\n# 解釋\nreluctant 才通。\n```")).toBe("reluctant 才通。");
  });
  it("empty answer throws", () => {
    expect(() => mistakeExplain.parse!({ text: " " } as never)).toThrow();
    expect(mistakeExplain.parse!({ text: " 好。 " } as never)).toBe("好。");
  });
});
