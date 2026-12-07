// 精選歌單 (規劃書 18 §3-G): the only songs the 小驚喜 may suggest. Titles and
// artists only — no lyrics. `why` stays general: what to listen for.
export type SongLevel = "A2" | "B1" | "B2";
export interface Song {
  title: string;
  artist: string;
  level: SongLevel;
  why: string;
}

export const SONGS: readonly Song[] = [
  { title: "Yesterday Once More", artist: "Carpenters", level: "A2", why: "咬字清楚、速度慢，很適合聽聽看過去式怎麼唱出來。" },
  { title: "Top of the World", artist: "Carpenters", level: "A2", why: "節奏輕快、句子短，適合跟著哼，練習連音和語調。" },
  { title: "Take Me Home, Country Roads", artist: "John Denver", level: "A2", why: "地名和日常用字很多，聽起來親切，適合練習跟唱。" },
  { title: "Let It Be", artist: "The Beatles", level: "A2", why: "用字簡單、句子重複，容易抓到祈使句的語氣。" },
  { title: "Yellow Submarine", artist: "The Beatles", level: "A2", why: "旋律好記、句型簡單，適合當作輕鬆的聽力暖身。" },
  { title: "What a Wonderful World", artist: "Louis Armstrong", level: "A2", why: "速度很慢，適合留意形容詞和名詞怎麼搭配。" },
  { title: "Count On Me", artist: "Bruno Mars", level: "A2", why: "常見的日常片語不少，適合聽聽看朋友之間的說法。" },
  { title: "Lemon Tree", artist: "Fool's Garden", level: "A2", why: "節奏穩、咬字清楚，適合練習聽出一個一個句子的停頓。" },
  { title: "Hey Jude", artist: "The Beatles", level: "B1", why: "鼓勵人的語氣很典型，可以留意祈使句怎麼用。" },
  { title: "Here Comes the Sun", artist: "The Beatles", level: "B1", why: "句子短但有點變化，適合留意現在進行與時間的說法。" },
  { title: "Imagine", artist: "John Lennon", level: "B1", why: "整首圍繞「想像」的假設語氣，適合留意條件句的感覺。" },
  { title: "Perfect", artist: "Ed Sheeran", level: "B1", why: "敘事感強，適合聽聽看過去與現在的時態怎麼切換。" },
  { title: "Photograph", artist: "Ed Sheeran", level: "B1", why: "情感細膩、咬字清楚，適合留意弱讀和連音。" },
  { title: "Someone Like You", artist: "Adele", level: "B1", why: "情緒起伏大，適合聽聽完成式和一般過去式的搭配。" },
  { title: "Fix You", artist: "Coldplay", level: "B1", why: "節奏漸進，適合留意助動詞和比較長一點的句子。" },
  { title: "You Raise Me Up", artist: "Josh Groban", level: "B1", why: "長音多、發音清楚，適合練習母音的拉長與氣息。" },
  { title: "Heal the World", artist: "Michael Jackson", level: "B1", why: "祈使句和呼籲的口吻很多，適合留意 let's 和 make 的用法。" },
  { title: "Viva la Vida", artist: "Coldplay", level: "B2", why: "敘事比較有畫面，適合留意過去式和比喻的說法。" },
  { title: "Tears in Heaven", artist: "Eric Clapton", level: "B2", why: "問句和假設的語氣出現得自然，適合慢慢聽。" },
  { title: "Bohemian Rhapsody", artist: "Queen", level: "B2", why: "段落變化很大，適合挑戰聽力，留意不同段的語速與口氣。" },
  { title: "The Sound of Silence", artist: "Simon & Garfunkel", level: "B2", why: "詩意的用字多，適合留意抽象名詞和修飾的說法。" },
  { title: "Vincent", artist: "Don McLean", level: "B2", why: "敘述與呼告交錯，適合留意第二人稱的語氣和長句。" },
];

const ORDER: readonly SongLevel[] = ["A2", "B1", "B2"];

// Unknown level counts as A2; an empty level falls back one level down.
export function pickSong(level: string, random: () => number = Math.random): Song {
  let i = ORDER.indexOf(level as SongLevel);
  if (i < 0) i = 0;
  for (; i >= 0; i--) {
    const pool = SONGS.filter((s) => s.level === ORDER[i]);
    if (pool.length) return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  }
  return SONGS[0];
}
