import { describe, expect, it } from "vitest";
import { looksTired, pickSurprise, surpriseHintText } from "../../../src/core/buddy/surprise";
import type { SurpriseVote } from "../../../src/core/model/learner";

const now = new Date(2026, 11, 7, 10, 0, 0);
const base = { votes: [] as SurpriseVote[], signals: { firstToday: true, tired: false }, now, random: () => 0 };
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

describe("pickSurprise", () => {
  it("off never adds", () => {
    expect(pickSurprise({ ...base, mode: "off" })).toBeNull();
  });
  it("at most once a local day", () => {
    const earlier = new Date(2026, 11, 7, 0, 5).toISOString();
    expect(pickSurprise({ ...base, mode: "often", lastAt: earlier })).toBeNull();
    expect(pickSurprise({ ...base, mode: "sometimes", lastAt: earlier })).toBeNull();
  });
  it("sometimes: under 2 days needs a signal; then a coin flip", () => {
    const quiet = { firstToday: false, tired: false };
    expect(pickSurprise({ ...base, mode: "sometimes", lastAt: ago(1), signals: quiet })).toBeNull();
    expect(pickSurprise({ ...base, mode: "sometimes", lastAt: ago(1) })).toBe("joke");
    expect(pickSurprise({ ...base, mode: "sometimes", lastAt: ago(1), random: () => 0.9 })).toBeNull();
    expect(pickSurprise({ ...base, mode: "sometimes", lastAt: ago(3), signals: quiet })).toBe("joke");
    expect(pickSurprise({ ...base, mode: "sometimes" })).toBe("joke");
  });
  it("often: the first ask of a new day always adds", () => {
    expect(pickSurprise({ ...base, mode: "often", lastAt: ago(1), random: () => 0.99 })).not.toBeNull();
  });
  it("tired never picks a joke", () => {
    for (const r of [0, 0.1, 0.3, 0.6, 0.99]) {
      expect(pickSurprise({ ...base, mode: "often", signals: { firstToday: false, tired: true }, random: () => r })).not.toBe("joke");
    }
  });
  it("less outweighs like: a disliked kind is rarely picked, liked more", () => {
    const at = "2026-12-01T00:00:00.000Z";
    const votes: SurpriseVote[] = [{ kind: "joke", verdict: "less", at }, { kind: "poem", verdict: "like", at }, { kind: "poem", verdict: "like", at: "2026-12-02T00:00:00.000Z" }];
    // weights: joke 0.3, quote 1, poem 2, song 1 (total 4.3)
    const at0 = (r: number) => pickSurprise({ ...base, mode: "often", votes, random: () => r });
    expect(at0(0.05)).toBe("joke");
    expect(at0(0.08)).toBe("quote"); // 0.08*4.3=0.344 > 0.3
    expect(at0(0.5)).toBe("poem");
    expect(at0(0.99)).toBe("song");
  });
});

describe("looksTired / hint", () => {
  it("spots tiredness in both languages", () => {
    for (const s of ["我好累", "有點疲倦", "沒力了", "想放棄", "I'm so tired", "Exhausted today"]) expect(looksTired(s)).toBe(true);
    for (const s of ["教我現在完成式", "what is retired", "hello"]) expect(looksTired(s)).toBe(false);
  });
  it("hint names the kind; tired adds a warm note", () => {
    expect(surpriseHintText("poem", false)).toContain("〔這輪可以加一點：詩詞〕");
    expect(surpriseHintText("joke", false)).not.toContain("不要開玩笑");
    expect(surpriseHintText("quote", true)).toContain("溫暖");
  });
});
