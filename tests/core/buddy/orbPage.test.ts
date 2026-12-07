import { describe, expect, it } from "vitest";
import { orbPageOf, type OrbPageInput } from "../../../src/core/buddy/orbPage";

const base: OrbPageInput = {
  folder: "vocab-list",
  wordsFolder: "vocab-list/words",
  grammarMapPath: "vocab-list/Grammar.md",
  entries: [
    { id: "grammar", name: "Grammar", path: "vocab-list/Grammar.md", hint: "文法地圖" },
    { id: "flashcards", name: "Card", path: "vocab-list/Card.md", hint: "複習單字卡" },
  ],
  views: [
    { type: "vt-galaxy", label: "單字星系" },
    { type: "vt-side", label: "單字側欄" },
  ],
};

describe("orbPageOf", () => {
  it("grammar map", () => {
    expect(orbPageOf({ ...base, path: "vocab-list/Grammar.md" })).toEqual({
      key: "vocab-list/Grammar.md",
      kind: "grammar-map",
      label: "Grammar",
      place: "文法地圖與我的目標（Grammar）",
    });
  });
  it("grammar topic", () => {
    expect(orbPageOf({ ...base, path: "vocab-list/Grammar/現在完成式.md" })).toMatchObject({ kind: "grammar-topic", label: "現在完成式", place: "文法主題頁：現在完成式" });
  });
  it("word page", () => {
    expect(orbPageOf({ ...base, path: "vocab-list/words/went.md" })).toMatchObject({ kind: "word", label: "went", place: "單字頁：went" });
  });
  it("entry file", () => {
    expect(orbPageOf({ ...base, path: "vocab-list/Card.md" })).toMatchObject({ kind: "entry", label: "Card", place: "Card（複習單字卡）" });
  });
  it("view, key by view type", () => {
    expect(orbPageOf({ ...base, viewType: "vt-galaxy" })).toEqual({ key: "view:vt-galaxy", kind: "view", label: "單字星系", place: "單字星系" });
    expect(orbPageOf({ ...base, viewType: "vt-side", path: "diary/a.md" })?.key).toBe("view:vt-side");
  });
  it("other note in the folder", () => {
    expect(orbPageOf({ ...base, path: "vocab-list/misc/todo.md" })).toMatchObject({ kind: "note", label: "todo", place: "vocab-list 資料夾裡的筆記：todo" });
  });
  it("outside the folder or no path → undefined", () => {
    expect(orbPageOf({ ...base, path: "diary/a.md" })).toBeUndefined();
    expect(orbPageOf({ ...base, path: "vocab-list2/a.md" })).toBeUndefined();
    expect(orbPageOf({ ...base })).toBeUndefined();
  });
});
