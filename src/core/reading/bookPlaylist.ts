// 規劃書 20 §2.2: which notes make up a book, in what order, and which of
// them the learner has seen. Pure: no obsidian.

export function isBookNote(frontmatter: Record<string, unknown> | null | undefined): boolean {
  const source = frontmatter?.["rf-source"];
  return source === "book" || source === "story";
}

export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf("/")));

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

// By file name, numbers by value (100 after 99).
export function compareNotes(a: string, b: string): number {
  const name = (p: string) => p.slice(p.lastIndexOf("/") + 1).replace(/\.md$/i, "");
  return collator.compare(name(a), name(b));
}

export interface SeenSources {
  progress: ReadonlySet<string>; // Reading Feed: paragraphs read
  history: ReadonlySet<string>; // Reading Feed: play records
  visits: ReadonlySet<string>; // looked up / saved a word there
}

// Read any part of it, by any record. The open note always counts.
export function isSeen(path: string, current: string, rfRead: unknown, seen: SeenSources): boolean {
  if (path === current) return true;
  if (typeof rfRead === "string" ? rfRead.trim() !== "" : Array.isArray(rfRead) ? rfRead.length > 0 : typeof rfRead === "number" || rfRead === true)
    return true;
  return seen.progress.has(path) || seen.history.has(path) || seen.visits.has(path);
}

// The seen book notes of `current`'s folder, in order.
export function bookNotes(
  current: string,
  paths: readonly string[],
  frontmatterOf: (path: string) => Record<string, unknown> | null | undefined,
  seen: SeenSources
): string[] {
  const folder = folderOf(current);
  return paths
    .filter((p) => {
      if (folderOf(p) !== folder) return false;
      const fm = frontmatterOf(p);
      return isBookNote(fm) && isSeen(p, current, fm?.["rf-read"], seen);
    })
    .sort(compareNotes);
}

// Reading Feed's data.json → only the paths of `progress` / `history`.
// Nothing else is taken out of it (it holds addresses with passwords).
export function parseFeedSeen(json: string): { progress: Set<string>; history: Set<string> } {
  const out = { progress: new Set<string>(), history: new Set<string>() };
  let data: { progress?: unknown; history?: unknown };
  try {
    data = (JSON.parse(json) ?? {}) as typeof data;
  } catch {
    return out; // never report the parse error: it quotes the file
  }
  const entries = (v: unknown) => (v && typeof v === "object" ? Object.entries(v as Record<string, unknown>) : []);
  for (const [path, v] of entries(data.progress)) {
    const read = (v as { read?: unknown } | null)?.read;
    if (typeof read === "string" && read !== "") out.progress.add(path);
  }
  for (const [path, v] of entries(data.history)) if (Array.isArray(v) && v.length > 0) out.history.add(path);
  return out;
}
