import { describe, expect, it } from "vitest";
import { bookNotes, compareNotes, isBookNote, isSeen, parseFeedSeen } from "../../../src/core/reading/bookPlaylist";

const none = { progress: new Set<string>(), history: new Set<string>(), visits: new Set<string>() };

describe("book notes", () => {
  it("knows books and stories", () => {
    expect(isBookNote({ "rf-source": "book" })).toBe(true);
    expect(isBookNote({ "rf-source": "story" })).toBe(true);
    expect(isBookNote({ "rf-source": "ted" })).toBe(false);
    expect(isBookNote(null)).toBe(false);
  });
  it("orders numbers by value", () => {
    expect(["b/100 x.md", "b/99 y.md", "b/9 z.md"].sort(compareNotes)).toEqual(["b/9 z.md", "b/99 y.md", "b/100 x.md"]);
  });
  it("counts any record as seen, and always the open note", () => {
    expect(isSeen("a", "a", undefined, none)).toBe(true);
    expect(isSeen("a", "b", "", none)).toBe(false);
    expect(isSeen("a", "b", "0-3", none)).toBe(true);
    for (const k of ["progress", "history", "visits"] as const) expect(isSeen("a", "b", undefined, { ...none, [k]: new Set(["a"]) })).toBe(true);
  });
  it("keeps seen book notes of the same folder", () => {
    const paths = ["B/10.md", "B/2.md", "B/3.md", "B/notes.md", "C/1.md", "B/sub/1.md"];
    const fm = (p: string) => ({ "rf-source": p === "B/notes.md" ? "ted" : "book" });
    const seen = { ...none, progress: new Set(["B/10.md", "B/notes.md", "C/1.md", "B/sub/1.md"]) };
    expect(bookNotes("B/2.md", paths, fm, seen)).toEqual(["B/2.md", "B/10.md"]);
  });
});

describe("parseFeedSeen", () => {
  it("takes only paths with something read or played", () => {
    const out = parseFeedSeen(JSON.stringify({ progress: { a: { read: "0-3" }, b: { read: "" } }, history: { c: [{}], d: [] } }));
    expect([...out.progress]).toEqual(["a"]);
    expect([...out.history]).toEqual(["c"]);
  });
  it("is empty for a broken file", () => {
    expect(parseFeedSeen("{oops").progress.size).toBe(0);
    expect(parseFeedSeen("null").history.size).toBe(0);
  });
});
