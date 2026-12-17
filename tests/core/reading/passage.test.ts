import { describe, expect, it } from "vitest";
import { correctCounts, markPassage, passageParagraphs, passageStage, quizScopeOf } from "../../../src/core/reading/passage";

describe("passageStage", () => {
  it("steps at 1/3/5/7/9", () => {
    const got = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 20].map(passageStage);
    expect(got).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });
});

describe("correctCounts", () => {
  const ev = (track: string, kind: string, id: string, result: string) => ({ track, focus: { kind, id }, result }) as never;
  it("counts vocab + word + correct only, for the asked ids", () => {
    const m = correctCounts(
      [
        ev("vocab", "word", "a", "correct"),
        ev("vocab", "word", "a", "correct"),
        ev("vocab", "word", "a", "wrong"),
        ev("mix", "word", "a", "correct"),
        ev("vocab", "sense", "a", "correct"),
        ev("vocab", "word", "b", "correct"),
        ev("vocab", "word", "z", "correct"),
      ],
      new Set(["a", "b"])
    );
    expect(m.get("a")).toBe(2);
    expect(m.get("b")).toBe(1);
    expect(m.has("z")).toBe(false);
  });
});

describe("markPassage", () => {
  const words = [
    { id: "1", word: "decade" },
    { id: "2", word: "budget" },
    { id: "3", word: "run" },
  ];
  it("matches case-insensitively and by inflection, several per paragraph", () => {
    const segs = markPassage("It took a **Decade**. They **budgeted** well and **decades** passed.", words);
    expect(segs).toEqual([
      { text: "It took a " },
      { text: "Decade", id: "1" },
      { text: ". They " },
      { text: "budgeted", id: "2" },
      { text: " well and " },
      { text: "decades", id: "1" },
      { text: " passed." },
    ]);
  });
  it("unmatched bold becomes plain text without **", () => {
    expect(markPassage("He **ran** to **apple**.", words)).toEqual([{ text: "He ran to apple." }]);
  });
  it("too long a tail does not match", () => {
    expect(markPassage("**decadently**", words)).toEqual([{ text: "decadently" }]);
  });
  it("no bold at all", () => {
    expect(markPassage("plain", words)).toEqual([{ text: "plain" }]);
  });
});

describe("passageParagraphs", () => {
  it("drops fences and headings, splits on blank lines", () => {
    const t = "```\n# Title\nOne line\nsame para.\n\n\nTwo.\n```";
    expect(passageParagraphs(t)).toEqual(["One line same para.", "Two."]);
  });
});

describe("quizScopeOf", () => {
  const scope = new Set(["a", "b", "c"]);
  it("uses the ticked words that are still in the note", () => {
    expect([...quizScopeOf(["b", "x"], scope)]).toEqual(["b"]);
  });
  it("falls back to the whole note", () => {
    expect([...quizScopeOf([], scope)].sort()).toEqual(["a", "b", "c"]);
    expect([...quizScopeOf(["x"], scope)].sort()).toEqual(["a", "b", "c"]);
  });
});
