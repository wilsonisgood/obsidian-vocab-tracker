import { describe, expect, it } from "vitest";
import { parseNoteParagraphs, pickSentences, playableAudio, playItems } from "../../../src/core/reading/likedSentences";

const NOTE = [
  "---", // 0
  "rf-source: story",
  "---", // 2
  "# Title",
  "", // 4
  "The lamp was bright. A fox ran home. %%rf:0%%", // 5
  "## 02:41 A heading",
  "Nobody spoke at all. %%rf:-%%", // 7
  "She carried the lantern. %%rf:12.5%%", // 8
  "",
  "The lamps were out. The fox slept. %%rf:20%%", // 10
  "Source: [site](http://x) fox",
].join("\n");

const pick = (words: { word: string; source?: { path: string; line: number } }[], inflections = true) =>
  pickSentences("a.md", parseNoteParagraphs(NOTE), words, inflections);

describe("parseNoteParagraphs", () => {
  it("keeps the file's line numbers and the stamps, without the Source line", () => {
    const p = parseNoteParagraphs(NOTE);
    expect(p.map((x) => [x.line, x.start, x.end])).toEqual([
      [5, 0, 12.5],
      [7, null, null],
      [8, 12.5, 20],
      [10, 20, null],
    ]);
    expect(p[0].sentences).toEqual(["The lamp was bright.", "A fox ran home."]);
  });
  it("counts lines the same with CRLF", () => {
    expect(parseNoteParagraphs(NOTE.replace(/\n/g, "\r\n"))[0].line).toBe(5);
  });
});

describe("pickSentences", () => {
  it("takes the first appearance of a word not hearted here", () => {
    expect(pick([{ word: "lamp", source: { path: "b.md", line: 10 } }])).toMatchObject([
      { line: 5, sentences: ["The lamp was bright."] },
    ]);
  });
  it("takes the appearance nearest the source line, which may have drifted", () => {
    expect(pick([{ word: "Lamp", source: { path: "a.md", line: 40 } }])).toMatchObject([
      { line: 10, start: 20, sentences: ["The lamps were out."] },
    ]);
  });
  it("matches inflected forms only when asked", () => {
    expect(pick([{ word: "lamp", source: { path: "a.md", line: 10 } }], false)[0].line).toBe(5);
  });
  it("merges one sentence and one paragraph, in the note's order", () => {
    const items = pick([{ word: "slept" }, { word: "fox" }, { word: "lamp" }, { word: "bright" }]);
    expect(items.map((i) => i.sentences)).toEqual([
      ["The lamp was bright.", "A fox ran home."],
      ["The fox slept."],
    ]);
  });
  it("gives the whole paragraph as written, the chosen sentences marked", () => {
    const text = '"Come in." He lit the lamp. "I waited," he said, "for hours."';
    const [item] = pickSentences("a.md", parseNoteParagraphs(`${text} %%rf:3%%`), [{ word: "lamp" }], true);
    expect(item.parts.map((p) => p.text).join(" ")).toBe(text);
    expect(item.parts.filter((p) => p.picked).map((p) => p.text)).toEqual(["He lit the lamp."]);
  });
  it("ignores the Source line and words that aren't there", () => {
    expect(pick([{ word: "site" }, { word: "zebra" }])).toEqual([]);
  });
});

describe("playItems", () => {
  const items = pick([{ word: "spoke" }, { word: "lantern" }]);
  it("uses the recording only for stamped paragraphs", () => {
    const out = playItems("a.md", "T", { "rf-audio": "http://h/a.mp3" }, items);
    expect(out.map((i) => i.audio)).toEqual([null, "http://h/a.mp3"]);
    expect(out[0].text).toBe("Nobody spoke at all.");
  });
  it("leaves HLS to the system voice", () => {
    expect(playableAudio("http://h/x/master.m3u8?t=1")).toBeNull();
    expect(playableAudio(undefined)).toBeNull();
  });
});

describe("a paragraph discussed with the AI", () => {
  it("keeps its time and loses the ^vt-… block id", () => {
    const [a, b] = parseNoteParagraphs('Look down for "no." %%rf:180.61%% ^vt-qdtcxl\n\nThe zebra slept. %%rf:190.00%%\n');
    expect(a).toMatchObject({ start: 180.61, end: 190, text: 'Look down for "no."' });
    expect(a.sentences.join(" ")).not.toContain("vt-");
    expect(b.sentences).toEqual(["The zebra slept."]);
  });
});
