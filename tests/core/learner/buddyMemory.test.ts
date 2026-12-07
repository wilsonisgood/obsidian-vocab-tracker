import { describe, expect, it } from "vitest";
import { appendMemory, digestIsEmpty, parseDigest, parseMemory, surpriseVoteMemory } from "../../../src/core/learner/buddyDigest";
import { BUDDY_DIGEST_PROMPT } from "../../../src/services/ai/tasks/buddy";

const NOW = new Date("2026-12-08T10:00:00Z");

describe("digest memory (規劃書 18 P3)", () => {
  it("parses memory, drops unknown kinds, clips to 30 chars", () => {
    const long = "字".repeat(40);
    const d = parseDigest(`{"topics":["a"],"memory":[{"kind":"likes","text":"喜歡詩詞"},{"kind":"nope","text":"x"},{"kind":"stress","text":"${long}"},{"kind":"likes","text":""}]}`);
    expect(d?.memory).toEqual([
      { kind: "likes", text: "喜歡詩詞" },
      { kind: "stress", text: "字".repeat(30) },
    ]);
  });
  it("has no memory field when none is given, and a memory-only digest is not empty", () => {
    expect(parseDigest('{"topics":["a"]}')?.memory).toBeUndefined();
    const d = parseDigest('{"memory":[{"kind":"motivation","text":"想去旅行"}]}');
    expect(d && digestIsEmpty(d)).toBe(false);
    expect(parseMemory("junk")).toEqual([]);
  });
  it("the digest prompt asks for memory", () => {
    expect(BUDDY_DIGEST_PROMPT).toContain("memory");
  });
});

describe("appendMemory", () => {
  it("adds notes, refreshes duplicates, keeps the newest 5 per kind", () => {
    let m = appendMemory(undefined, [{ kind: "likes", text: "貓" }], new Date("2026-12-01T00:00:00Z"));
    for (let i = 0; i < 6; i++) m = appendMemory(m, [{ kind: "likes", text: `話題${i}` }], new Date(Date.UTC(2026, 11, 2 + i)));
    const likes = m.notes.filter((n) => n.kind === "likes").map((n) => n.text);
    expect(likes).toEqual(["話題1", "話題2", "話題3", "話題4", "話題5"]);
    m = appendMemory(m, [{ kind: "motivation", text: "旅行" }, { kind: "likes", text: "話題2" }], NOW);
    expect(m.notes.filter((n) => n.kind === "likes").map((n) => n.text)).toEqual(["話題1", "話題3", "話題4", "話題5", "話題2"]);
    expect(m.notes.some((n) => n.kind === "motivation")).toBe(true);
    expect(m.updatedAt).toBe(NOW.toISOString());
  });
  it("turns a surprise vote into one line", () => {
    expect(surpriseVoteMemory("poem", "like")).toEqual({ kind: "surprise", text: "喜歡詩詞" });
    expect(surpriseVoteMemory("joke", "less").text).toContain("笑話");
  });
});
