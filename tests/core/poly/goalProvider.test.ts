import { describe, expect, it } from "vitest";
import { senseStageState } from "../../../src/core/poly/goalProvider";

describe("senseStageState", () => {
  it("new, learning, mastered", () => {
    expect(senseStageState({ correct: 0, wrong: 0, recent: [] })).toBe("new");
    expect(senseStageState({ correct: 1, wrong: 0, recent: [true] })).toBe("learning");
    expect(senseStageState({ correct: 3, wrong: 1, recent: [true, false, true] })).toBe("learning");
    expect(senseStageState({ correct: 2, wrong: 1, recent: [false, true, true] })).toBe("mastered");
    expect(senseStageState({ correct: 0, wrong: 2, recent: [false, false] })).toBe("learning");
  });
});
