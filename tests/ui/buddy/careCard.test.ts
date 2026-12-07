import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "../../../src/core/i18n";
import { agreeReduce, careCardView, declineCare, lastAnswerAt, startHoliday } from "../../../src/ui/buddy/careCardModel";
import { effectiveDailyWords } from "../../../src/core/buddy/care";
import type { LearnEvent } from "../../../src/core/model/learner";

const NOW = new Date("2026-12-08T10:00:00Z");
const none = { accuracyDrop: false, slower: false, dueHeavy: false };
const ev = (at: string) => ({ id: at, at, track: "vocab", focus: { kind: "word", id: "a" }, result: "correct" }) as unknown as LearnEvent;
const recent = [ev("2026-12-07T10:00:00Z")];

describe("careCardView (規劃書 18 P3 照顧心態)", () => {
  beforeEach(() => setLocale("zh-TW"));
  afterEach(() => setLocale("en"));
  it("asks to reduce when a signal fires", () => {
    expect(careCardView({ signals: { ...none, dueHeavy: true }, care: undefined, events: recent, dueCount: 90, now: NOW })?.kind).toBe("reduce");
    expect(careCardView({ signals: none, care: undefined, events: recent, dueCount: 3, now: NOW })).toBeNull();
  });
  it("does not ask again within 7 days or during a holiday", () => {
    const asked = { lastAskedAt: "2026-12-05T00:00:00Z", updatedAt: "x" };
    expect(careCardView({ signals: { ...none, slower: true }, care: asked, events: recent, dueCount: 0, now: NOW })).toBeNull();
    const holiday = { holidayUntil: "2026-12-10T00:00:00Z", updatedAt: "x" };
    expect(careCardView({ signals: { ...none, slower: true }, care: holiday, events: [ev("2026-11-01T00:00:00Z")], dueCount: 0, now: NOW })).toBeNull();
  });
  it("welcomes back after 4+ days without saying how far behind", () => {
    const old = [ev("2026-12-02T10:00:00Z")];
    const v = careCardView({ signals: none, care: undefined, events: old, dueCount: 120, now: NOW });
    expect(v).toEqual({ kind: "welcome", text: "歡迎回來，今天先複習 10 張就好" });
    expect(v?.text).not.toMatch(/落後|積了|120/);
    expect(careCardView({ signals: none, care: undefined, events: old, dueCount: 4, now: NOW })?.text).toContain("4 張");
    expect(careCardView({ signals: none, care: undefined, events: old, dueCount: 4, now: NOW, welcomed: true })).toBeNull();
    expect(careCardView({ signals: none, care: undefined, events: [], dueCount: 0, now: NOW })).toBeNull();
  });
  it("lastAnswerAt picks the newest event", () => {
    expect(lastAnswerAt([ev("2026-12-01T00:00:00Z"), ev("2026-12-03T00:00:00Z")])).toBe(Date.parse("2026-12-03T00:00:00Z"));
  });
});

describe("care state helpers", () => {
  it("yes → 7 days at half; holiday → 0 words; no → only lastAskedAt", () => {
    const r = agreeReduce(undefined, NOW);
    expect(effectiveDailyWords(10, r, NOW)).toBe(5);
    expect(effectiveDailyWords(10, r, new Date("2026-12-16T00:00:00Z"))).toBe(10);
    const h = startHoliday(r, NOW, 3);
    expect(effectiveDailyWords(10, h, NOW)).toBe(0);
    const d = declineCare(undefined, NOW);
    expect(d.lastAskedAt).toBe(NOW.toISOString());
    expect(d.reduceUntil).toBeUndefined();
  });
});
