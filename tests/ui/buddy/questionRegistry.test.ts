import { describe, expect, it, vi } from "vitest";
import type { QuestionRef } from "../../../src/core/model/thread";
import { clearQuestion, currentQuestion, onQuestionChange, reportQuestion } from "../../../src/ui/buddy/questionRegistry";

// vitest runs in node: stand-in elements with only what the registry touches.
interface Fake { isConnected: boolean; children: Fake[]; contains(o: Fake): boolean }
const el = (children: Fake[] = []): Fake => {
  const f: Fake = { isConnected: true, children, contains: (o) => o === f || children.some((c) => c.contains(o)) };
  return f;
};
const q = (text: string, answered = false): QuestionRef => ({ source: "player", kind: "choice", text, answered });
const asEl = (f: Fake) => f as unknown as HTMLElement;

describe("questionRegistry", () => {
  it("returns the newest report inside the container", () => {
    const a = el(), b = el();
    const root = el([a, b]);
    reportQuestion(asEl(a), q("A"));
    reportQuestion(asEl(b), q("B"));
    expect(currentQuestion(asEl(root))?.text).toBe("B");
    reportQuestion(asEl(a), q("A2"));
    expect(currentQuestion(asEl(root))?.text).toBe("A2");
    clearQuestion(asEl(a));
    expect(currentQuestion(asEl(root))?.text).toBe("B");
    clearQuestion(asEl(b));
  });
  it("skips disconnected elements and ones outside the container", () => {
    const inside = el(), outside = el();
    const root = el([inside]);
    reportQuestion(asEl(inside), q("in"));
    reportQuestion(asEl(outside), q("out"));
    expect(currentQuestion(asEl(root))?.text).toBe("in");
    inside.isConnected = false;
    expect(currentQuestion(asEl(root))).toBeUndefined();
    clearQuestion(asEl(outside));
  });
  it("tells listeners about changes", () => {
    const fn = vi.fn();
    const off = onQuestionChange(fn);
    const a = el();
    reportQuestion(asEl(a), q("A"));
    clearQuestion(asEl(a));
    expect(fn).toHaveBeenCalledTimes(2);
    off();
    reportQuestion(asEl(a), q("A"));
    expect(fn).toHaveBeenCalledTimes(2);
    clearQuestion(asEl(a));
  });
});
