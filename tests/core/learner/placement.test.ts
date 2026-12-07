import { describe, expect, it } from "vitest";
import { ROUTES } from "../../../src/core/grammar/routes";
import { STOP_BELOW, TIER_SAMPLE, continueAfter, estimateKnown, placementGrammarItems, placementSummary, samplePlacementWords, tierSize } from "../../../src/core/learner/placement";

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

describe("placement", () => {
  it("samples distinct single words, repeatably, skipping excluded", () => {
    const a = samplePlacementWords("A1", new Set(), rng(1));
    expect(a).toHaveLength(TIER_SAMPLE);
    expect(new Set(a).size).toBe(TIER_SAMPLE);
    for (const w of a) expect(w).toMatch(/^[^\s'.]+$/);
    expect(samplePlacementWords("A1", new Set(), rng(1))).toEqual(a);
    const b = samplePlacementWords("A1", new Set(a), rng(2));
    expect(b.some((w) => a.includes(w))).toBe(false);
    expect(samplePlacementWords("B2", new Set(), () => 0.999999)).toHaveLength(TIER_SAMPLE);
  });

  it("stops going higher below 30% known", () => {
    expect(STOP_BELOW).toBe(0.3);
    expect(continueAfter({ known: 6, unsure: 0, unknown: 14 })).toBe(true);
    expect(continueAfter({ known: 5, unsure: 5, unknown: 10 })).toBe(false);
    expect(continueAfter({ known: 0, unsure: 0, unknown: 0 })).toBe(false);
  });

  it("estimates known words per tier", () => {
    const est = estimateKnown({ vocab: { A1: { known: 10, unsure: 10, unknown: 0 }, A2: { known: 0, unsure: 0, unknown: 0 } } });
    expect(est.A1).toBe(Math.round(0.75 * tierSize("A1")));
    expect(est.A2).toBeUndefined();
    expect(est.B1).toBeUndefined();
  });

  it("offers one grammar item per route", () => {
    const items = placementGrammarItems();
    expect(items).toHaveLength(ROUTES.length);
    expect(items[0].stageId).toBe(ROUTES[0].stages[0].id);
    expect(items[0].examples.length).toBeLessThanOrEqual(2);
  });

  it("summarises in Chinese", () => {
    const s = placementSummary({ at: "2026-12-01T00:00:00Z", vocab: { A1: { known: 18, unsure: 1, unknown: 1 } }, knownWords: [], grammar: [{ stageId: ROUTES[0].stages[0].id, answer: "known" }] });
    expect(s).toContain("A1 認得 18");
    expect(s).toContain(ROUTES[0].title);
  });
});
