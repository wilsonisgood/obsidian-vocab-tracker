import { describe, expect, it } from "vitest";
import { badgeCount, clampDrag, orbFace, orbScope, parseOrbPos, placeOrb, popoverPlacement, serializeOrbPos, snapPosition } from "../../../src/ui/buddy/orbModel";
import type { Thread } from "../../../src/core/model/thread";

const base = { folder: "vocab-list", buddyPath: "vocab-list/Buddy.md", viewTypes: ["vt-galaxy", "vt-side"] };

describe("orbScope", () => {
  it("shows in notes of the vocab-list folder", () => {
    expect(orbScope({ ...base, path: "vocab-list/Usage.md" })).toBe(true);
    expect(orbScope({ ...base, path: "vocab-list/sub/x.md", folder: "vocab-list/" })).toBe(true);
  });
  it("not on the Buddy page", () => expect(orbScope({ ...base, path: "vocab-list/Buddy.md" })).toBe(false));
  it("not outside the folder (own notes, look-alike folder)", () => {
    expect(orbScope({ ...base, path: "diary/a.md" })).toBe(false);
    expect(orbScope({ ...base, path: "vocab-list2/a.md" })).toBe(false);
    expect(orbScope({ ...base, path: undefined })).toBe(false);
  });
  it("shows in the two plugin views", () => {
    expect(orbScope({ ...base, viewType: "vt-galaxy" })).toBe(true);
    expect(orbScope({ ...base, viewType: "vt-side", path: "diary/a.md" })).toBe(true);
    expect(orbScope({ ...base, viewType: "markdown", path: "diary/a.md" })).toBe(false);
  });
});

describe("snap and place", () => {
  it("snaps to the nearer side", () => {
    expect(snapPosition(10, 100, 1000, 800, 52, false).side).toBe("left");
    expect(snapPosition(900, 100, 1000, 800, 52, false).side).toBe("right");
  });
  it("keeps the height as a fraction and round-trips through placeOrb", () => {
    const pos = snapPosition(900, 400, 1000, 800, 52, false);
    const at = placeOrb(pos, 1000, 800, 52, false);
    expect(at.left).toBe(1000 - 52 - 12);
    expect(Math.abs(at.top - 400)).toBeLessThanOrEqual(1);
  });
  it("mobile: 12px from the edge, 80px clear at the bottom", () => {
    const low = placeOrb({ side: "left", yFrac: 1 }, 400, 800, 52, true);
    expect(low.left).toBe(12);
    expect(low.top).toBe(800 - 52 - 80);
    expect(clampDrag(0, 790, 400, 800, 52, true)).toEqual({ left: 12, top: 668 });
    expect(snapPosition(5, 5000, 400, 800, 52, true).yFrac).toBe(1);
  });
});

describe("saved position", () => {
  it("round-trips", () => expect(parseOrbPos(serializeOrbPos({ side: "left", yFrac: 0.25 }))).toEqual({ side: "left", yFrac: 0.25 }));
  it("falls back to right / 0.8 on bad data", () => {
    for (const raw of [null, "", "{", "[]", '{"side":"top","yFrac":1}', '{"side":"left","yFrac":"x"}'])
      expect(parseOrbPos(raw)).toEqual({ side: "right", yFrac: 0.8 });
  });
  it("clamps yFrac", () => expect(parseOrbPos('{"side":"left","yFrac":9}').yFrac).toBe(1));
});

describe("face and badge", () => {
  const th = (turns: object[]) => ({ id: "t", turns } as unknown as Thread);
  it("B without emoji, else the latest live emoji", () => {
    expect(orbFace(undefined)).toBe("B");
    expect(orbFace(th([{ role: "assistant" }]))).toBe("B");
    expect(orbFace(th([{ role: "assistant", emoji: "😄" }, { role: "user" }, { role: "assistant", emoji: "🤔" }]))).toBe("🤔");
    expect(orbFace(th([{ role: "assistant", emoji: "😄" }, { role: "assistant", emoji: "🤔", deletedAt: "x" }]))).toBe("😄");
  });
  it("counts open items", () => {
    const mk = (done: boolean) => ({ kind: "review" as const, label: "", done, go: "" });
    expect(badgeCount([mk(true), mk(false), mk(false)])).toBe(2);
    expect(badgeCount([mk(true)])).toBe(0);
  });
});

describe("popoverPlacement", () => {
  it("sits on the orb's side, above it", () => {
    const p = popoverPlacement({ left: 936, top: 600, size: 52, side: "right" }, 1000, 800, false);
    expect(p.left + p.width).toBe(988);
    expect(p.top + p.height).toBeLessThan(600);
  });
  it("goes below the orb when there is no room above, and stays inside", () => {
    const p = popoverPlacement({ left: 12, top: 20, size: 52, side: "left" }, 1000, 800, false);
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.left).toBe(12);
    const small = popoverPlacement({ left: 12, top: 100, size: 52, side: "left" }, 300, 400, false);
    expect(small.width).toBeLessThanOrEqual(284);
    expect(small.top + small.height).toBeLessThanOrEqual(392);
  });
  it("mobile: a bottom sheet 78% high", () => {
    const p = popoverPlacement({ left: 12, top: 100, size: 52, side: "left" }, 400, 800, true);
    expect(p).toEqual({ left: 0, top: 176, width: 400, height: 624, sheet: true });
  });
});
