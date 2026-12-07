// 18b (docs/plans/18b-buddy-orb-ux.md): the page the orb is on. Pure types;
// task O fills in the resolver (orbPageOf) next to them.

export type OrbPageKind =
  | "grammar-map" // Grammar.md: the grammar map and 我的目標
  | "grammar-topic" // a grammar topic page under Grammar/
  | "word" // a word page under the words folder
  | "entry" // any other entry file (Card, Galaxy, Usage, Eureka, DNA, practice hub, polysemy)
  | "view" // the plugin's own views (word galaxy, word sidebar)
  | "note"; // any other note in the vocab-list folder

export interface OrbPage {
  // Stable per page: the note path, or `view:<viewType>`. Stored as
  // TurnContext.page; the orb shows only today's turns with the same key.
  key: string;
  kind: OrbPageKind;
  // Short, for the popover header (「Grammar」「went」「現在完成式」).
  label: string;
  // Descriptive, for the prompt's 〔你現在在〕 (TurnContext.place).
  place: string;
}

export interface OrbPageInput {
  path?: string;
  viewType?: string;
  // The vocab-list folder, its words folder, and the grammar map's path.
  folder: string;
  wordsFolder: string;
  grammarMapPath: string;
  // Entry files (Card, Galaxy, Usage…), `hint` is the short description.
  entries: readonly { id: string; name: string; path: string; hint: string }[];
  // The plugin's own views, with their short label (「單字星系」).
  views: readonly { type: string; label: string }[];
}

const norm = (p: string) => p.replace(/\/+$/, "");
const baseName = (p: string) => (p.split("/").pop() ?? p).replace(/\.md$/, "");

// 18b U1/U3: which page the orb is on. undefined = outside the plugin's
// folder (the orb isn't shown there anyway).
export function orbPageOf(input: OrbPageInput): OrbPage | undefined {
  const view = input.viewType ? input.views.find((v) => v.type === input.viewType) : undefined;
  if (view) return { key: `view:${view.type}`, kind: "view", label: view.label, place: view.label };
  const { path } = input;
  if (!path) return undefined;
  const folder = norm(input.folder);
  if (!folder || !path.startsWith(`${folder}/`) || !path.endsWith(".md")) return undefined;
  const name = baseName(path);
  if (path === input.grammarMapPath) {
    const entry = input.entries.find((e) => e.path === path);
    const label = entry?.name ?? name;
    return { key: path, kind: "grammar-map", label, place: `文法地圖與我的目標（${label}）` };
  }
  const entry = input.entries.find((e) => e.path === path);
  if (entry) return { key: path, kind: "entry", label: entry.name, place: `${entry.name}（${entry.hint}）` };
  if (path.startsWith(`${folder}/Grammar/`)) return { key: path, kind: "grammar-topic", label: name, place: `文法主題頁：${name}` };
  const words = norm(input.wordsFolder);
  if (words && path.startsWith(`${words}/`)) return { key: path, kind: "word", label: name, place: `單字頁：${name}` };
  return { key: path, kind: "note", label: name, place: `vocab-list 資料夾裡的筆記：${name}` };
}
