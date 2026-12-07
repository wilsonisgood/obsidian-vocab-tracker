import { describe, expect, it } from "vitest";
import { questionCardModel } from "../../../src/ui/buddy/turnDecor";

describe("questionCardModel", () => {
  it("unanswered shows only the stem", () => {
    const m = questionCardModel({ source: "player", kind: "choice", text: "I ____ it", answered: false, tag: "文法 · 現在完成式" });
    expect(m.tag).toBe("文法 · 現在完成式");
    expect(m.result).toBeUndefined();
  });
  it("answered carries given/answer/verdict", () => {
    const m = questionCardModel({ source: "player", kind: "choice", text: "x", answered: true, given: "a", answer: "b", correct: false });
    expect(m.result).toEqual({ given: "a", correct: false, answer: "b" });
    expect(m.status).toBe("答錯");
  });
});
