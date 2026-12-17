import { describe, expect, it } from "vitest";
import { buildCloze, formOf, inflect, normalizePos, pickDistractors, planParagraph } from "../../../src/core/reading/storyCloze";

const W = (w: string, pos: string) => ({ w, pos });

describe("normalizePos", () => {
  it("maps free text to the five", () => {
    expect(normalizePos("noun")).toBe("n.");
    expect(normalizePos("n.")).toBe("n.");
    expect(normalizePos("verb; noun")).toBe("v.");
    expect(normalizePos("Adjective")).toBe("adj.");
    expect(normalizePos("adv.")).toBe("adv.");
    expect(normalizePos("phr.")).toBe("phr.");
    expect(normalizePos("")).toBeNull();
    expect(normalizePos("prep.")).toBeNull();
  });
});

describe("formOf / inflect", () => {
  it("reads regular forms", () => {
    expect(formOf("walk", "walk")).toBe("base");
    expect(formOf("studies", "study")).toBe("s");
    expect(formOf("boxes", "box")).toBe("s");
    expect(formOf("stopped", "stop")).toBe("ed");
    expect(formOf("liked", "like")).toBe("ed");
    expect(formOf("studied", "study")).toBe("ed");
    expect(formOf("running", "run")).toBe("ing");
    expect(formOf("making", "make")).toBe("ing");
    expect(formOf("bigger", "big")).toBe("er");
    expect(formOf("happiest", "happy")).toBe("est");
  });
  it("reads irregular ones", () => {
    expect(formOf("went", "go")).toBe("ed");
    expect(formOf("gone", "go")).toBe("ed");
    expect(formOf("children", "child")).toBe("s");
    expect(formOf("better", "good")).toBe("er");
  });
  it("doesn't know the rest", () => {
    expect(formOf("banana", "walk")).toBeNull();
  });
  it("inflects", () => {
    expect(inflect("study", "s")).toBe("studies");
    expect(inflect("stop", "ed")).toBe("stopped");
    expect(inflect("visit", "ed")).toBe("visited");
    expect(inflect("play", "ed")).toBe("played");
    expect(inflect("open", "ing")).toBe("opening");
    expect(inflect("take", "ed")).toBe("took");
    expect(inflect("beautiful", "er")).toBeNull();
    expect(inflect("tie", "ing")).toBe("tying");
  });
});

const chapter = [W("apple", "n."), W("river", "n."), W("lamp", "n."), W("bridge", "n."), W("run", "v.")];

describe("pickDistractors", () => {
  const ans = { lemma: "apple", pos: "n." as const, form: "s" as const };
  it("takes 3 of the same part of speech, in the answer's form, not the answer", () => {
    const ds = pickDistractors(ans, chapter, [], "x")!;
    expect(ds).toHaveLength(3);
    expect(ds).not.toContain("apple");
    expect(ds).not.toContain("run");
  });
  it("is null when short, and fills from the unit", () => {
    expect(pickDistractors(ans, chapter.slice(0, 3), [], "x")).toBeNull();
    expect(pickDistractors(ans, chapter.slice(0, 3), [W("stone", "noun")], "x")).toContain("stone");
  });
  it("is deterministic", () => {
    expect(pickDistractors(ans, chapter, [], "x")).toEqual(pickDistractors(ans, chapter, [], "x"));
  });
});

describe("buildCloze", () => {
  const base = { surface: "Apples", lemma: "apple", pos: undefined, chapterWords: chapter, unitWords: [], seed: "p|1" };
  it("makes 4 same-form options with the answer in them, cased like the text", () => {
    const c = buildCloze(base)!;
    expect(c.options).toHaveLength(4);
    expect(c.options[c.answerIndex]).toBe("Apples");
    expect(c.options.every((o) => /^[A-Z]/.test(o) && o.endsWith("s"))).toBe(true);
    expect(buildCloze(base)).toEqual(c);
  });
  it("skips when pos / form / distractors are missing", () => {
    expect(buildCloze({ ...base, lemma: "zzz", surface: "zzz" })).toBeNull();
    expect(buildCloze({ ...base, chapterWords: chapter.slice(0, 2) })).toBeNull();
    expect(buildCloze({ ...base, surface: "applely" })).toBeNull();
  });
  it("uses the entry's pos when the chapter lacks the word", () => {
    expect(buildCloze({ ...base, chapterWords: chapter.slice(1), pos: "noun" })).not.toBeNull();
  });
});

describe("planParagraph", () => {
  it("takes the first two that build", () => {
    const plan = planParagraph([1, 2, 3, 4, 5], (c) => (c === 1 ? null : c), 2);
    expect(plan.map((p) => p.at)).toEqual([1, 2]);
  });
});
