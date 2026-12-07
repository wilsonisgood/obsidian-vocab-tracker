// 規劃書 18 P2: the marker lines a buddy answer may end with —
// 〔接著聊〕 topics, 〔帶你去〕 target ids, 〔表情〕 one emoji. Pure.
// (〔接著聊〕 itself is parsed in buddySuggestions.)

export const GOTO_MARK = "〔帶你去〕";
export const EMOJI_MARK = "〔表情〕";
// Same literal as SUGGESTION_MARK (not imported: buddySuggestions re-exports from here).
const MARKS = ["〔接著聊〕", GOTO_MARK, EMOJI_MARK];
const MAX_GOTO = 3;
const MAX_EMOJI_UNITS = 8;

function markLine(text: string, mark: string): string | undefined {
  const m = new RegExp(`(?:^|\\n)[ \\t]*${mark}([^\\n]*)`).exec(text);
  return m ? m[1] : undefined;
}

// `page:buddy｜practice:grammar` → ["page:buddy", "practice:grammar"].
export function parseGoTo(text: string): string[] {
  const line = markLine(text, GOTO_MARK);
  if (line === undefined) return [];
  const out: string[] = [];
  for (const raw of line.split(/[｜|]/)) {
    const s = raw.trim();
    if (!s || out.includes(s)) continue;
    out.push(s);
    if (out.length === MAX_GOTO) break;
  }
  return out;
}

const EMOJI_RE = /^\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?(?:‍\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier})?)*$/u;

// Exactly one emoji (VS16 / skin tone / ZWJ sequences allowed); else undefined.
export function parseEmoji(text: string): string | undefined {
  const line = markLine(text, EMOJI_MARK);
  const s = line?.trim();
  if (!s || s.length > MAX_EMOJI_UNITS || !EMOJI_RE.test(s)) return undefined;
  return s;
}

function isMarkerLine(line: string): boolean {
  const t = line.trim();
  return MARKS.some((m) => t.startsWith(m));
}

// A half-written marker still streaming in: "〔", "〔帶你".
function isPartialMark(line: string): boolean {
  const t = line.trim();
  return t.length > 0 && MARKS.some((m) => m.startsWith(t) && t !== m);
}

// The answer without its trailing marker lines (any order). Only the run of
// marker/blank lines at the very end goes; a marker-looking line in the
// middle of the text stays. A half-written marker at the end is hidden too.
export function stripMarkers(text: string): string {
  if (!text.includes("〔")) return text;
  const lines = text.split("\n");
  let removed = false;
  while (lines.length) {
    const last = lines[lines.length - 1];
    if (isMarkerLine(last) || isPartialMark(last)) {
      lines.pop();
      removed = true;
    } else if (!last.trim()) lines.pop();
    else break;
  }
  return removed ? lines.join("\n").replace(/\s+$/, "") : text;
}
