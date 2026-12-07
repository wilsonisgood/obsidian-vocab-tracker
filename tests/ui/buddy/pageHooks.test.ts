import { describe, expect, it } from "vitest";
import { buddyPageHooks, latestEmoji, setBuddyPageHooks, type BuddyPageHooks } from "../../../src/ui/buddy/pageHooks";

const turn = (role: "user" | "assistant", emoji?: string, deleted?: boolean) => ({ role, emoji, deletedAt: deleted ? "x" : undefined }) as never;

describe("latestEmoji", () => {
  it("takes the newest assistant emoji", () => {
    expect(latestEmoji({ turns: [turn("assistant", "😀"), turn("user"), turn("assistant", "🎉"), turn("assistant")] })).toBe("🎉");
  });
  it("skips deleted turns and returns undefined when none", () => {
    expect(latestEmoji({ turns: [turn("assistant", "😀"), turn("assistant", "🎉", true)] })).toBe("😀");
    expect(latestEmoji({ turns: [turn("user", "😀")] })).toBeUndefined();
    expect(latestEmoji(undefined)).toBeUndefined();
  });
});

describe("page hooks", () => {
  it("is null until set", () => {
    expect(buddyPageHooks()).toBeNull();
    const h = {} as BuddyPageHooks;
    setBuddyPageHooks(h);
    expect(buddyPageHooks()).toBe(h);
    setBuddyPageHooks(null);
    expect(buddyPageHooks()).toBeNull();
  });
});
