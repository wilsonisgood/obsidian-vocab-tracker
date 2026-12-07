import { describe, expect, it } from "vitest";
import { pickSong } from "../../../src/core/buddy/songs";
import { surpriseHintText } from "../../../src/core/buddy/surprise";

describe("surpriseHintText with a picked song (規劃書 18 P3 精選歌單)", () => {
  it("names the picked song with title, artist and why", () => {
    const song = pickSong("B1", () => 0);
    const h = surpriseHintText("song", false, song);
    expect(h).toContain(`從這首挑：${song.title} — ${song.artist}（${song.why}）`);
    expect(h).toContain("〔這輪可以加一點：歌曲〕");
  });
  it("keeps the general guide without a song or for other kinds", () => {
    expect(surpriseHintText("song", false)).toContain("不要編造不存在的歌");
    expect(surpriseHintText("poem", false, pickSong("A2", () => 0))).not.toContain("從這首挑");
  });
});
