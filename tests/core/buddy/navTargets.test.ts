import { describe, expect, it } from "vitest";
import { navPromptList, resolveGoTo, type NavTarget } from "../../../src/core/buddy/navTargets";

const T: NavTarget[] = [
  { id: "page:buddy", label: "學習夥伴", hint: "聊天" },
  { id: "practice:grammar", label: "文法練習", hint: "" },
];

describe("navTargets", () => {
  it("lists one line per target", () => {
    expect(navPromptList(T)).toBe("page:buddy — 學習夥伴（聊天）\npractice:grammar — 文法練習");
  });
  it("keeps only listed ids, in order, without repeats", () => {
    expect(resolveGoTo(["practice:grammar", "page:nope", "page:buddy", "practice:grammar"], T).map((t) => t.id)).toEqual(["practice:grammar", "page:buddy"]);
    expect(resolveGoTo([], T)).toEqual([]);
  });
});
