import type { App } from "obsidian";
import type { ClozeWord } from "../../core/reading/storyCloze";

// 規劃書 19: a story chapter's 生字 (`rf-words`) and its unit's, shared by
// 挖空 (StoryCloze) and 拼句's second stage.

export function wordsOf(fm: Record<string, unknown> | null | undefined): ClozeWord[] {
  const raw = fm?.["rf-words"];
  if (!Array.isArray(raw)) return [];
  const out: ClozeWord[] = [];
  for (const r of raw) {
    if (typeof r === "object" && r !== null && typeof (r as { w?: unknown }).w === "string") {
      const o = r as { w: string; pos?: unknown };
      out.push({ w: o.w, pos: typeof o.pos === "string" ? o.pos : "" });
    }
  }
  return out;
}

const UNIT_TTL_MS = 5000;

// The other chapters of the same book and unit (`book`, `rf-unit`). Cached a
// few seconds: a page of blanks asks once per paragraph.
export class UnitWords {
  private cache = new Map<string, { at: number; words: ClozeWord[] }>();

  constructor(private app: App) {}

  of(path: string, fm: Record<string, unknown> | null | undefined): ClozeWord[] {
    const book = fm?.["book"];
    const unit = fm?.["rf-unit"];
    if (book === undefined || unit === undefined) return [];
    const key = `${path}\n${String(book)}\n${String(unit)}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < UNIT_TTL_MS) return hit.words;
    const words: ClozeWord[] = [];
    const { vault, metadataCache } = this.app;
    for (const f of vault.getMarkdownFiles()) {
      if (f.path === path) continue;
      const o = metadataCache.getFileCache(f)?.frontmatter;
      if (o?.["rf-source"] === "story" && o["book"] === book && o["rf-unit"] === unit) words.push(...wordsOf(o));
    }
    this.cache.set(key, { at: Date.now(), words });
    return words;
  }
}
