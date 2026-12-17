import { describe, expect, it } from "vitest";
import { LearnerStore } from "../../../src/services/learner/LearnerStore";
import { MemoryStorage } from "../ai/fakes";

describe("LearnerStore.renameNotePassage (規劃書 19 §1.2)", () => {
  function setup() {
    let t = Date.parse("2026-12-17T08:00:00Z");
    const store = new LearnerStore({ storage: new MemoryStorage(), clock: () => new Date((t += 1000)) });
    return store;
  }
  const np = (path: string, checked: string[], at = "2026-12-01T00:00:00.000Z") => ({ id: path, path, text: "t", words: ["a"], checked, at });

  it("copies the passage and ticks to the new path, keeping the old record", async () => {
    const store = setup();
    await store.ensureLoaded();
    store.setNotePassage(np("a.md", ["x", "y"]));
    expect(store.renameNotePassage("a.md", "b.md")).toBe(true);
    const moved = store.notePassage("b.md");
    expect(moved?.checked).toEqual(["x", "y"]);
    expect(moved?.text).toBe("t");
    expect(moved?.path).toBe("b.md");
    expect(Date.parse(moved!.at)).toBeGreaterThan(Date.parse("2026-12-01T00:00:00.000Z"));
    expect(store.notePassage("a.md")).toBeDefined();
  });

  it("does nothing without a record, or when the new path already has one", async () => {
    const store = setup();
    await store.ensureLoaded();
    expect(store.renameNotePassage("none.md", "b.md")).toBe(false);
    store.setNotePassage(np("a.md", ["x"]));
    store.setNotePassage(np("b.md", ["z"]));
    expect(store.renameNotePassage("a.md", "b.md")).toBe(false);
    expect(store.notePassage("b.md")?.checked).toEqual(["z"]);
  });
});
