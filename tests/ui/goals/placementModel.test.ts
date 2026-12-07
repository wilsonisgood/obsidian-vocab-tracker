import { describe, expect, it } from "vitest";
import { placementGrammarItems, TIER_SAMPLE, estimateKnown } from "../../../src/core/learner/placement";
import { answer, answeredCount, currentItem, finish, startPlacement, type PlacementState } from "../../../src/ui/goals/placementModel";
import type { PlacementAnswer } from "../../../src/core/learner/placement";

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const fresh = (inList: (w: string) => boolean = () => false) => startPlacement({ random, inList });
const now = new Date("2026-12-07T00:00:00Z");

// Answer the current tier's words with `pick(i)`; stops when the item leaves the tier.
function runTier(s: PlacementState, pick: (i: number) => PlacementAnswer): PlacementState {
  const tier = s.tier;
  let i = 0;
  while (s.tier === tier && currentItem(s).kind === "word") s = answer(s, pick(i++));
  return s;
}

describe("placement model", () => {
  it("starts at A1 with a full sample", () => {
    const it0 = currentItem(fresh());
    expect(it0).toMatchObject({ kind: "word", tier: "A1", index: 1, of: TIER_SAMPLE });
  });

  it("A1 under 30% known jumps straight to grammar", () => {
    const s = runTier(fresh(), (i) => (i < 5 ? "known" : "unknown")); // 25%
    expect(currentItem(s).kind).toBe("grammar");
    expect(finish(s, now).vocab.A1).toEqual({ known: 5, unsure: 0, unknown: 15 });
    expect(finish(s, now).vocab.A2).toBeUndefined();
  });

  it("enough known climbs to A2", () => {
    const s = runTier(fresh(), (i) => (i < 6 ? "known" : "unknown")); // 30%
    expect(currentItem(s)).toMatchObject({ kind: "word", tier: "A2", index: 1 });
  });

  it("never asks words already in the list", () => {
    const first = new Set<string>();
    let s = fresh();
    for (let i = 0; i < TIER_SAMPLE; i++) {
      const it = currentItem(s);
      if (it.kind === "word") first.add(it.word);
      s = answer(s, "known");
    }
    expect(first.size).toBe(TIER_SAMPLE);
    const s2 = fresh((w) => first.has(w));
    let n = 0;
    for (let it = currentItem(s2); it.kind === "word" && it.tier === "A1"; it = currentItem(s2)) {
      expect(first.has(it.word)).toBe(false);
      if (++n > 1) break;
    }
  });

  it("grammar asks once per route, then done", () => {
    let s = runTier(fresh(), () => "unknown");
    const items = placementGrammarItems();
    for (let i = 0; i < items.length; i++) {
      const it = currentItem(s);
      expect(it).toMatchObject({ kind: "grammar", stageId: items[i].stageId, index: i + 1, of: items.length });
      s = answer(s, "unsure");
    }
    expect(currentItem(s).kind).toBe("done");
    expect(finish(s, now).grammar).toHaveLength(items.length);
    expect(answer(s, "known")).toBe(s);
  });

  it("knownWords only holds 認得 answers; vocab counts add up", () => {
    let s = fresh();
    const asked: string[] = [];
    const picks: PlacementAnswer[] = ["known", "unsure", "unknown", "known"];
    for (const p of picks) {
      const it = currentItem(s);
      if (it.kind === "word") asked.push(it.word);
      s = answer(s, p);
    }
    const r = finish(s, now);
    expect(r.knownWords).toEqual([asked[0], asked[3]]);
    expect(r.vocab.A1).toEqual({ known: 2, unsure: 1, unknown: 1 });
    expect(answeredCount(s)).toBe(4);
    expect(estimateKnown(r).A1).toBeGreaterThan(0);
  });

  it("finishing early keeps the answered part and is non-mutating", () => {
    const s0 = fresh();
    const s1 = answer(s0, "known");
    expect(finish(s0, now)).toMatchObject({ vocab: {}, knownWords: [], grammar: [] });
    expect(finish(s1, now).at).toBe(now.toISOString());
    expect(finish(s1, now).vocab.A1).toEqual({ known: 1, unsure: 0, unknown: 0 });
  });
});
