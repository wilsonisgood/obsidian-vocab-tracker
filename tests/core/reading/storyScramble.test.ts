import { describe, expect, it } from "vitest";
import {
  unwrapQuotes,
  blankChunks,
  blankText,
  buildScrambleQuestion,
  chunkOptions,
  chunkSentence,
  extractScrambleSentences,
  isScrambleRight,
  noteParagraphs,
  orderScramble,
  scrambleGiven,
  scrambleIds,
  scrambleStageOf,
  shuffleChunks,
  splitSentences,
  stage1Correct,
} from "../../../src/core/reading/storyScramble";
import { vocabLookup } from "../../../src/core/wordlists/vocabLookup";

const S = "The little fox ran across the field, because it wanted to find some food before dark.";

describe("noteParagraphs", () => {
  it("takes off frontmatter, comments, headings, images and marks", () => {
    const md = [
      "---",
      "rf-source: story",
      "---",
      "## Chapter 1",
      "",
      "She *quietly* opened the **old** door and ==walked== in. %%rf:-%%",
      "",
      "![[pic.png]]",
      "![cover](a.png)",
      "",
      "See [[Other|the other note]] and [a link](http://x.y).%%rf:3%%",
    ].join("\n");
    expect(noteParagraphs(md)).toEqual([
      "She quietly opened the old door and walked in.",
      "See the other note and a link.",
    ]);
  });
});

describe("splitSentences", () => {
  it("splits on . ! ? but not on abbreviations or dialogue tags", () => {
    expect(splitSentences('Mr. Smith left. "Stop!" she cried. Then it rained.')).toEqual([
      "Mr. Smith left.",
      '"Stop!" she cried.',
      "Then it rained.",
    ]);
  });
  it("unwraps a sentence that is only a quote", () => {
    expect(splitSentences('"Come in and sit down." He smiled.')).toEqual(["Come in and sit down.", "He smiled."]);
  });
});

describe("chunkSentence", () => {
  it("cuts into 5-8 chunks that join back to the sentence", () => {
    const c = chunkSentence(S)!;
    expect(c.length).toBeGreaterThanOrEqual(6);
    expect(c.length).toBeLessThanOrEqual(8);
    expect(c.join(" ")).toBe(S);
  });
  it("cuts before a preposition and keeps 'in the' together", () => {
    const c = chunkSentence("The old man lived in the small house by the river and fished for trout in the cold water.")!;
    expect(c).toContain("in the small house");
    expect(c.some((x) => x === "in" || x === "the")).toBe(false);
  });
  it("is null when it can't reach 6", () => {
    expect(chunkSentence("Birds sing loudly every single morning today.")).toBeNull();
  });
  it("is deterministic", () => {
    expect(chunkSentence(S)).toEqual(chunkSentence(S));
  });
});

describe("extractScrambleSentences", () => {
  const lookup = vocabLookup(new Set(["want", "find"]), true);
  it("keeps 8-18 word sentences with a liked word (inflected too)", () => {
    const md = [
      "---",
      "rf-source: story",
      "---",
      S,
      "",
      "He wanted it.",
      "",
      "A cat slept on the warm mat in the sun near the old house on the hill. It was calm.",
    ].join("\n");
    const out = extractScrambleSentences(md, lookup);
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe(S);
    // "wanted" comes first in the sentence, "want" is the heart word.
    expect(out[0].lemma).toBe("want");
    expect(out[0].surface).toBe("wanted");
    expect(S.slice(out[0].at, out[0].at + out[0].surface.length)).toBe("wanted");
    expect(out[0].seq).toBe(0);
  });
  it("drops sentences over 18 words and ones that can't be chunked", () => {
    const long = "She wanted " + "very ".repeat(20) + "much to go home today.";
    const flat = "Birds wanted loudly every single morning today.";
    expect(extractScrambleSentences(`${long}\n\n${flat}`, lookup)).toEqual([]);
  });
  it("is empty without a lookup hit", () => {
    expect(extractScrambleSentences(S, vocabLookup(new Set(["zebra"]), true))).toEqual([]);
  });
});

describe("shuffle and verdict", () => {
  const chunks = chunkOptions(chunkSentence(S)!);
  it("is deterministic and never the right order", () => {
    const a = shuffleChunks(chunks, "seed1");
    expect(shuffleChunks(chunks, "seed1")).toEqual(a);
    for (const seed of ["a", "b", "c", "d", "e", "f", "g"]) {
      expect(shuffleChunks(chunks, seed).map((c) => c.id).join(",")).not.toBe(chunks.map((c) => c.id).join(","));
    }
    expect([...a].sort((x, y) => x.id.localeCompare(y.id))).toEqual([...chunks].sort((x, y) => x.id.localeCompare(y.id)));
  });
  it("judges the order; equal texts swap freely", () => {
    expect(isScrambleRight(chunks, chunks.map((c) => c.id))).toBe(true);
    expect(isScrambleRight(chunks, [...chunks].reverse().map((c) => c.id))).toBe(false);
    expect(isScrambleRight(chunks, chunks.slice(1).map((c) => c.id))).toBe(false);
    const dup = chunkOptions(["a b", "c", "c", "d", "e", "f"]);
    expect(isScrambleRight(dup, ["c0", "c2", "c1", "c3", "c4", "c5"])).toBe(true);
  });
  it("writes given with ' / '", () => {
    expect(scrambleGiven(["a", "b"])).toBe("a / b");
    expect(scrambleGiven(["a", "b"], "find")).toBe("a / b / [find]");
  });
});

describe("stages", () => {
  it("turns to stage 2 after 2 right answers of stage 1 only", () => {
    const ids = scrambleIds("n.md", S);
    expect(ids.s1.startsWith("scramble:")).toBe(true);
    expect(ids.s2.startsWith("scramble2:")).toBe(true);
    const ev = [
      { questionId: ids.s1, result: "correct" as const },
      { questionId: ids.s1, result: "wrong" as const },
      { questionId: ids.s2, result: "correct" as const },
    ];
    expect(stage1Correct(ev, ids.s1)).toBe(1);
    expect(scrambleStageOf(1)).toBe(1);
    expect(scrambleStageOf(2)).toBe(2);
    expect(scrambleStageOf(stage1Correct([...ev, { questionId: ids.s1, result: "correct" }], ids.s1))).toBe(2);
  });
  it("asks the not-yet-twice-right first, in note order, and skips done ones", () => {
    const items = [{ seq: 0 }, { seq: 1 }, { seq: 2 }, { seq: 3 }];
    const correct = (s: { seq: number }) => (s.seq === 0 ? 2 : 0);
    expect(orderScramble(items, correct, (s) => s.seq === 2).map((s) => s.seq)).toEqual([1, 3, 0]);
  });
});

describe("buildScrambleQuestion", () => {
  const sentence = extractScrambleSentences(S, vocabLookup(new Set(["find"]), true))[0];
  const base = { path: "Stories/a.md", scene: "A", sentence, focusId: "e1", now: "2026-12-17T00:00:00.000Z" };
  it("stage 1 follows the PracticeKind notes", () => {
    const q = buildScrambleQuestion({ ...base, stage: 1 });
    expect(q.kind).toBe("scramble");
    expect(q.text).toBe(S);
    expect(q.options.map((o) => o.id)).toEqual(sentence.chunks.map((_, i) => `c${i}`));
    expect(q.options.map((o) => o.text).join(" ")).toBe(S);
    expect(q.answerId).toBe(q.options.map((o) => o.id).join(","));
    expect(q.id).toBe(scrambleIds("Stories/a.md", S).s1);
    expect(q.scenario).toEqual({ id: "scramble:Stories/a.md", scene: "A", seq: 0 });
    expect(q.focus).toEqual({ kind: "word", id: "e1" });
    expect(q.explanation).toBe("");
  });
  it("stage 2 blanks the word in its chunks; text stays the whole sentence, explanation empty", () => {
    const q = buildScrambleQuestion({ ...base, stage: 2 });
    expect(q.id).toBe(scrambleIds("Stories/a.md", S).s2);
    expect(q.text).toBe(S);
    expect(q.options.map((o) => o.text).join(" ")).toBe(blankText(sentence));
    expect(blankText(sentence)).toContain("____");
    expect(q.explanation).toBe("");
    expect(blankChunks(sentence).filter((c) => c.includes("____"))).toHaveLength(1);
  });
});

describe("unwrapQuotes (2026-12-17)", () => {
  it("drops a quote left without its pair, keeps balanced ones", () => {
    expect(unwrapQuotes('The whole decade in ordinary things: menus, bowls, photographs."')).toBe("The whole decade in ordinary things: menus, bowls, photographs.");
    expect(unwrapQuotes('"Somebody left this for you, he said and smiled.')).toBe("Somebody left this for you, he said and smiled.");
    expect(unwrapQuotes('"Come in," she said.')).toBe('"Come in," she said.');
    expect(unwrapQuotes('"Come in."')).toBe("Come in.");
  });
});
