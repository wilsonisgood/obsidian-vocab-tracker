// 規劃書 18 P2: when buddy may add a little surprise (joke / quote / poem /
// song) to an answer, and which kind. The program decides; the prompt only
// carries the hint. Pure.
import type { Song } from "./songs";
import type { SurpriseVote } from "../model/learner";
import type { SurpriseKind } from "../model/thread";
import { localDay } from "../learner/buddyGroups";

export type SurpriseMode = "off" | "sometimes" | "often";

export interface SurpriseInput {
  mode: SurpriseMode;
  lastAt?: string;
  votes: readonly SurpriseVote[];
  signals: { firstToday: boolean; tired: boolean };
  now: Date;
  random: () => number;
}

const KINDS: readonly SurpriseKind[] = ["joke", "quote", "poem", "song"];
const DAY_MS = 86_400_000;

const TIRED_RE = /累|疲|沒力|沒精神|想放棄|撐不住|好煩|\b(?:tired|exhausted|sleepy|drained|burn(?:ed|t)?[ -]?out)\b|\bgive up\b/i;

export function looksTired(text: string): boolean {
  return TIRED_RE.test(text);
}

// like +0.5 each (cap +2); more "less" than "like" → ×0.3.
function weight(kind: SurpriseKind, votes: readonly SurpriseVote[]): number {
  let like = 0;
  let less = 0;
  for (const v of votes) {
    if (v.kind !== kind) continue;
    if (v.verdict === "like") like++;
    else less++;
  }
  const w = 1 + Math.min(2, like * 0.5);
  return less > like ? w * 0.3 : w;
}

export function pickSurprise(i: SurpriseInput): SurpriseKind | null {
  if (i.mode === "off") return null;
  const last = i.lastAt ? Date.parse(i.lastAt) : NaN;
  if (!Number.isNaN(last)) {
    if (localDay(new Date(last)) === localDay(i.now)) return null;
    if (i.mode === "sometimes" && i.now.getTime() - last < 2 * DAY_MS && !i.signals.firstToday && !i.signals.tired) return null;
  }
  if (i.mode === "sometimes" && i.random() >= 0.5) return null;
  const pool = i.signals.tired ? KINDS.filter((k) => k !== "joke") : KINDS;
  const ws = pool.map((k) => weight(k, i.votes));
  const total = ws.reduce((a, b) => a + b, 0);
  let r = i.random() * total;
  for (let n = 0; n < pool.length; n++) {
    r -= ws[n];
    if (r < 0) return pool[n];
  }
  return pool[pool.length - 1];
}

const KIND_LABEL: Record<SurpriseKind, string> = { joke: "笑話", quote: "引經據典", poem: "詩詞", song: "歌曲" };

const KIND_GUIDE: Record<SurpriseKind, string> = {
  joke: "笑話：A1–A2 的學生用簡單的字並附中文解釋笑點，B1 以上直接用英文。",
  quote: "引經據典：一句英文諺語或名言，附中文對照和出處，順便帶一個可以學的字或句型。",
  poem: "詩詞：英文詩句配中文翻譯；中文古典詩詞則配英文翻譯。",
  song: "歌曲：只給曲名、歌手和推薦原因，歌詞最多引一句短句；不要編造不存在的歌。",
};

// `song`: for kind "song", the one picked from the built-in list (pickSong).
export function surpriseHintText(kind: SurpriseKind, tired: boolean, song?: Pick<Song, "title" | "artist" | "why">): string {
  const lines = [
    `〔這輪可以加一點：${KIND_LABEL[kind]}〕`,
    kind === "song" && song ? `從這首挑：${song.title} — ${song.artist}（${song.why}）。只用這一首，給曲名、歌手和推薦原因，不要放歌詞。` : KIND_GUIDE[kind],
    "放在正文最後一小段，簡短自然；名言詩句要附出處，不確定出處就不寫出處。",
  ];
  if (tired) lines.push("他說有點累，挑溫暖、安慰的內容，不要開玩笑。");
  return lines.join("\n");
}
