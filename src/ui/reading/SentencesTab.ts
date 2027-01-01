// 規劃書 20: the 愛心句 tab of 「複習這篇筆記」 — the sentences holding a
// hearted word, of this note or of every seen note of its book, playable in
// a row. The list is built ahead of any tap: iOS wants play() to happen
// inside the click, so nothing can be awaited there.

import { MarkdownView, setIcon, TFile, type App, type Component } from "obsidian";
import { t } from "../../core/i18n";
import type { VocabEntry } from "../../core/model/entry";
import { bookNotes, folderOf, isBookNote, parseFeedSeen } from "../../core/reading/bookPlaylist";
import { parseNoteParagraphs, pickSentences, playItems, type ParaPart, type PlayItem } from "../../core/reading/likedSentences";
import { segmentText, type Lookup } from "../../core/wordlists/scan";
import { vocabLookup } from "../../core/wordlists/vocabLookup";
import { jumpToLine } from "./locateWord";
import type { SentencesHub } from "./sentencesMiniBar";

export interface SentencesDeps {
  app: App;
  hub: SentencesHub;
  path: string;
  entries: () => readonly VocabEntry[];
  inflections: () => boolean;
  read: (path: string) => Promise<string | null>;
  frontmatterOf: (path: string) => Record<string, unknown> | null | undefined;
  // Notes VT itself saw the learner use.
  visited: () => Promise<readonly { path: string }[]>;
}

const RELOAD_MS = 200;
const keyOf = (i: { path: string; line: number }) => `${i.path}\n${i.line}`;

// Only which notes Reading Feed has progress / plays for; nothing else of
// its file is kept, and failures are silent.
async function feedSeen(app: App): Promise<{ progress: Set<string>; history: Set<string> }> {
  try {
    return parseFeedSeen(await app.vault.adapter.read(`${app.vault.configDir}/plugins/reading-feed/data.json`));
  } catch {
    return { progress: new Set(), history: new Set() };
  }
}

export function mountSentencesTab(el: HTMLElement, owner: Component, deps: SentencesDeps): () => void {
  const { app, hub } = deps;
  const { player } = hub;
  el.addClass("vt-ls");
  const book = isBookNote(deps.frontmatterOf(deps.path));
  const scope = () => (book ? hub.scope : "note");

  const scopeButtons = new Map<"note" | "book", HTMLButtonElement>();
  if (book) {
    const row = el.createDiv({ cls: "vt-ls-scope" });
    for (const s of ["note", "book"] as const) {
      const b = row.createEl("button", { cls: "vt-ls-scope-btn", text: t(`noteReview.sentences.${s}`) });
      b.addEventListener("click", () => {
        if (hub.scope === s) return;
        hub.scope = s;
        items = null; // the other list isn't ready yet
        lookup = null;
        draw();
        void load();
      });
      scopeButtons.set(s, b);
    }
  }
  const bar = el.createDiv({ cls: "vt-ls-bar" });
  const control = (icon: string, label: string, run: () => void) => {
    const b = bar.createEl("button", { cls: "vt-ls-btn", attr: { "aria-label": label } });
    setIcon(b, icon);
    b.addEventListener("click", run);
    return b;
  };
  const prev = control("skip-back", t("noteReview.sentences.prev"), () => player.prev());
  const play = control("play", t("noteReview.sentences.play"), () => {
    if (player.status === "playing") return player.pause();
    const cur = player.current();
    if (cur && items?.some((i) => keyOf(i) === keyOf(cur))) player.resume();
    else if (items) player.playFrom(items, 0);
  });
  const next = control("skip-forward", t("noteReview.sentences.next"), () => player.next());
  const stop = control("square", t("noteReview.sentences.stop"), () => player.stop());
  const count = bar.createSpan({ cls: "vt-ls-count" });
  const list = el.createDiv({ cls: "vt-ls-list" });

  let items: PlayItem[] | null = null;
  let lookup: Lookup | null = null;
  let rows = new Map<string, HTMLElement>();
  let shownKey = "";
  let playingShown: boolean | null = null;
  let seq = 0;
  let timer: number | null = null;

  const update = () => {
    const cur = player.current();
    const playing = player.status === "playing";
    if (playing !== playingShown) {
      playingShown = playing;
      setIcon(play, playing ? "pause" : "play");
      play.setAttribute("aria-label", t(playing ? "noteReview.sentences.pause" : "noteReview.sentences.play"));
    }
    play.disabled = !playing && !items?.length;
    prev.disabled = next.disabled = stop.disabled = !cur;
    const pos = player.position();
    count.setText(
      cur
        ? t("noteReview.sentences.progress", { n: pos.index + 1, total: pos.total })
        : items
          ? t("noteReview.sentences.total", { total: items.length })
          : ""
    );
    const key = cur ? keyOf(cur) : "";
    for (const [k, row] of rows) row.toggleClass("is-playing", k === key);
    const row = rows.get(key);
    if (row && key !== shownKey) {
      // Scroll the list only — scrollIntoView would move the note too.
      const box = list.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      if (r.top < box.top) list.scrollTop -= box.top - r.top;
      else if (r.bottom > box.bottom) list.scrollTop += Math.min(r.bottom - box.bottom, r.top - box.top);
    }
    shownKey = row ? key : "";
  };

  const jump = async (item: PlayItem) => {
    const file = app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return;
    const showing = app.workspace
      .getLeavesOfType("markdown")
      .filter((l) => l.view instanceof MarkdownView && l.view.file?.path === item.path);
    const leaf = showing.find((l) => (l.view as MarkdownView).containerEl.contains(el)) ?? showing[0] ?? app.workspace.getLeaf(false);
    if (!showing.includes(leaf)) await leaf.openFile(file, { eState: { line: item.line } });
    await app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof MarkdownView) await jumpToLine(leaf.view, item.line);
  };

  // The whole paragraph, which is what's heard; the hearted sentences stand out.
  const part = (parent: HTMLElement, { text, picked }: ParaPart) => {
    const p = parent.createSpan({ cls: picked ? "vt-ls-sentence" : "vt-ls-rest" });
    for (const s of (lookup && segmentText(text, lookup)) || [text]) {
      if (typeof s === "string") p.appendText(s);
      else p.createEl("strong", { text: s.word });
    }
  };

  const draw = () => {
    for (const [s, b] of scopeButtons) b.toggleClass("is-active", s === scope());
    const top = list.scrollTop;
    list.empty();
    rows = new Map();
    if (!items?.length) {
      const text = !items ? "loading" : scope() === "book" ? "noneBook" : "none";
      list.createDiv({ cls: "vt-ls-note", text: t(`noteReview.sentences.${text}`) });
    }
    let chapter = "";
    items?.forEach((item, i) => {
      if (scope() === "book" && item.path !== chapter) {
        chapter = item.path;
        list.createDiv({ cls: "vt-ls-chapter", text: item.title });
      }
      const row = list.createDiv({ cls: "vt-ls-row" });
      const main = row.createDiv({ cls: "vt-ls-text", attr: { role: "button", tabindex: "0" } });
      const para = main.createDiv();
      item.parts.forEach((p, k) => {
        if (k) para.appendText(" ");
        part(para, p);
      });
      const from = () => player.playFrom(items!, i);
      main.addEventListener("click", from);
      main.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          from();
        }
      });
      const source = row.createEl("button", {
        cls: "vt-ls-btn",
        attr: { "aria-label": t("noteReview.sentences.source") },
      });
      setIcon(source, "text-search");
      source.addEventListener("click", () => void jump(item));
      rows.set(keyOf(item), row);
    });
    list.scrollTop = top;
    shownKey = "";
    update();
  };

  const itemsOf = async (path: string, liked: VocabEntry[]): Promise<PlayItem[]> => {
    let markdown: string | null;
    try {
      markdown = await deps.read(path);
    } catch {
      markdown = null;
    }
    if (markdown === null) return [];
    const fm = deps.frontmatterOf(path);
    const title = typeof fm?.title === "string" && fm.title ? fm.title : path.replace(/^.*\//, "").replace(/\.md$/i, "");
    return playItems(path, title, fm, pickSentences(path, parseNoteParagraphs(markdown), liked, deps.inflections()));
  };

  const paths = async (): Promise<string[]> => {
    if (scope() === "note") return [deps.path];
    const [feed, visits] = await Promise.all([feedSeen(app), deps.visited()]);
    const saved = deps.entries().flatMap((e) => (!e.deletedAt && e.source ? [e.source.path] : []));
    const folder = folderOf(deps.path);
    const files = app.vault.getMarkdownFiles().map((f) => f.path).filter((p) => folderOf(p) === folder);
    return bookNotes(deps.path, files, deps.frontmatterOf, { ...feed, visits: new Set([...saved, ...visits.map((v) => v.path)]) });
  };

  // A newer load (or scope) wins; a playing queue is its own copy.
  const load = async () => {
    const mine = ++seq;
    const liked = deps.entries().filter((e) => e.liked === true && !e.deletedAt);
    const out: PlayItem[] = [];
    for (const path of await paths()) {
      out.push(...(await itemsOf(path, liked)));
      if (mine !== seq) return;
    }
    const nextLookup = vocabLookup(new Set(liked.map((e) => e.word.trim().toLowerCase())), deps.inflections());
    const same = items && JSON.stringify(items) === JSON.stringify(out) && lookup;
    lookup = nextLookup;
    items = out;
    if (same) update();
    else draw();
  };

  const reload = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      void load();
    }, RELOAD_MS);
  };

  owner.register(player.onChange(update));
  owner.register(hub.addTab(el));
  owner.registerEvent(
    app.metadataCache.on("changed", (f) => {
      if (folderOf(f.path) === folderOf(deps.path)) reload();
    })
  );
  owner.register(() => {
    seq++;
    if (timer !== null) window.clearTimeout(timer);
  });
  draw();
  void load();
  return reload;
}
