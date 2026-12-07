import { describe, expect, it } from "vitest";
import type { VocabEntry } from "../../../src/core/model/entry";
import { SrsState } from "../../../src/core/model/srs";
import { wordStageStateOf } from "../../../src/core/vocab/goalProvider";

const e = (word: string, extra: object = {}) => ({ id: word, word, liked: true, ...extra }) as unknown as VocabEntry;

describe("wordStageStateOf", () => {
  const entries = [
    e("fresh", { srs: { state: SrsState.New } }),
    e("nosrs"),
    e("seen", { srs: { state: SrsState.Review } }),
    e("gone", { deletedAt: "2026-12-01T00:00:00Z" }),
    e("unliked", { liked: false }),
    e("both"),
  ];
  const state = wordStageStateOf(() => entries, () => new Set(["both", "known"]));
  it("maps each case", () => {
    expect(state("known")).toBe("known");
    expect(state("both")).toBe("known");
    expect(state("Seen")).toBe("studied");
    expect(state("fresh")).toBe("added");
    expect(state("nosrs")).toBe("added");
    expect(state("gone")).toBe("none");
    expect(state("unliked")).toBe("none");
    expect(state("missing")).toBe("none");
  });
});
