import { describe, expect, it } from "vitest";
import { defaultLearnerProfile } from "../../../../src/core/model/settings";
import { notePassageWrite, parseNotePassage, type NotePassageInput } from "../../../../src/services/ai/tasks/notePassage";

const INPUT: NotePassageInput = {
  title: "The Lighthouse",
  context: "Mara climbed the stairs.",
  level: "B1",
  words: [
    { word: "ephemeral", pos: "adj." },
    { word: "budget", pos: "v.", zh: "編預算" },
  ],
};

describe("notePassage.write build", () => {
  it("is a smart-tier note task listing every word with its part of speech", () => {
    expect(notePassageWrite.id).toBe("notePassage.write");
    expect(notePassageWrite.surface).toBe("note");
    const req = notePassageWrite.build(INPUT, { profile: defaultLearnerProfile(), history: [] });
    expect(req.tier).toBe("smart");
    const user = req.messages.at(-1)?.content ?? "";
    expect(user).toContain("The Lighthouse");
    expect(user).toContain("Mara climbed");
    expect(user).toContain("B1");
    expect(user).toContain("ephemeral（adj.）");
    expect(user).toContain("budget（v.） 編預算");
  });
});

describe("parseNotePassage", () => {
  it("drops fences and headings, keeps bold and paragraphs", () => {
    const out = parseNotePassage("```\n# Title\nShe was **ephemeral**.\n\n\n\nNext.\n```");
    expect(out).toBe("She was **ephemeral**.\n\nNext.");
  });
  it("empty answer throws from parse()", () => {
    expect(() => notePassageWrite.parse!({ text: "  " } as never)).toThrow();
  });
});
