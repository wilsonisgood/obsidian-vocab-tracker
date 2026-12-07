import { describe, expect, it } from "vitest";
import { parseEmoji, parseGoTo, stripMarkers } from "../../../src/core/learner/buddyMarkers";
import { stripSuggestions } from "../../../src/core/learner/buddySuggestions";

describe("parseGoTo", () => {
  it("splits on ｜ or |, trims, dedupes, caps at 3", () => {
    expect(parseGoTo("答案\n〔帶你去〕page:buddy｜ practice:grammar | page:buddy|goal:a|topic:b")).toEqual(["page:buddy", "practice:grammar", "goal:a"]);
  });
  it("is empty without the marker", () => {
    expect(parseGoTo("沒有")).toEqual([]);
    expect(parseGoTo("〔帶你去〕")).toEqual([]);
  });
});

describe("parseEmoji", () => {
  it("takes one emoji", () => {
    expect(parseEmoji("好\n〔表情〕😄")).toBe("😄");
    expect(parseEmoji("〔表情〕 ❤️ ")).toBe("❤️");
  });
  it("takes ZWJ and skin-tone sequences", () => {
    expect(parseEmoji("〔表情〕👩‍💻")).toBe("👩‍💻");
    expect(parseEmoji("〔表情〕👍🏽")).toBe("👍🏽");
  });
  it("rejects text, several emoji, or nothing", () => {
    expect(parseEmoji("〔表情〕開心")).toBeUndefined();
    expect(parseEmoji("〔表情〕😄😄")).toBeUndefined();
    expect(parseEmoji("〔表情〕😄 ok")).toBeUndefined();
    expect(parseEmoji("〔表情〕")).toBeUndefined();
    expect(parseEmoji("無")).toBeUndefined();
  });
});

describe("stripMarkers", () => {
  it("removes trailing marker lines in any order", () => {
    expect(stripMarkers("正文\n\n〔接著聊〕a｜b\n〔帶你去〕page:buddy\n〔表情〕😄")).toBe("正文");
    expect(stripMarkers("正文\n〔表情〕😄\n〔接著聊〕a")).toBe("正文");
    expect(stripMarkers("正文\n〔帶你去〕page:buddy\n")).toBe("正文");
  });
  it("leaves a marker-looking line in the middle alone", () => {
    const t = "甲\n〔表情〕😄\n乙是正文";
    expect(stripMarkers(t)).toBe(t);
    expect(stripMarkers("沒有這行 〔註〕 ok")).toBe("沒有這行 〔註〕 ok");
  });
  it("hides a half-written marker while streaming", () => {
    expect(stripMarkers("答案\n〔")).toBe("答案");
    expect(stripMarkers("答案\n〔帶你")).toBe("答案");
    expect(stripMarkers("答案\n〔接著聊〕a｜b\n〔表")).toBe("答案");
    expect(stripMarkers("答案\n〔帶你去〕page:bu")).toBe("答案");
  });
  it("is kept as stripSuggestions", () => {
    expect(stripSuggestions).toBe(stripMarkers);
  });
});
