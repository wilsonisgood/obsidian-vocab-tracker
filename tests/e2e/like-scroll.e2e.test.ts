// 閱讀時點單字 → 按愛心，文章不能跳走。量的是「點的那一段」在螢幕上的位置：
// 按下愛心後逐格取樣 3 秒，記最大位移與最後位移。
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { screenshotPath } from "./lib/launcher";
import { endSession, openSidebarReady, startSession, type E2eSession } from "./lib/setup";

const PORT = 9384;
const NOTE = "eng/Like scroll e2e.md";
const FILLER = "The radio was older than me, and it only had one station, with one man who had a very kind voice every single night.";
// None of them in the fixture vocab list (a saved word would be unliked instead).
const WORDS = ["zebra", "lantern", "wombat"];
// The paragraph each word is in (its text changes: a blank, a mark).
const WHERE = Object.fromEntries(WORDS.map((w, i) => [w, `Section ${i * 6 + 3} paragraph 4.`]));
const BODY = [
  "---",
  "rf-source: story",
  "rf-words:",
  ...["wombat", "bakery", "kitchen", "forest", "window", "garden"].map((w) => `  - {w: "${w}", pos: "noun", cefr: "B1", kind: core}`),
  "---",
  "# Like scroll",
  "",
  ...Array.from({ length: 24 }, (_, s) => [
    `## Part ${s}`,
    "",
    ...Array.from({ length: 8 }, (_, p) => {
      const word = s % 6 === 3 ? WORDS[(s - 3) / 6] : undefined;
      // Added from p4 (its ==mark== is written into the note); p5's plural is
      // highlighted view-only, or blanked.
      const w = !word || (p !== 4 && p !== 5) ? "" : p === 4 ? ` Then the ${word} went quiet.` : ` The ${word}s were dark.`;
      return `Section ${s} paragraph ${p}. ${FILLER.repeat((p % 3) + 1)}${w}\n`;
    }),
  ]).flat(),
].join("\n");

interface Move {
  max: number;
  end: number;
  frames: number;
  marked: boolean;
  // In the next paragraph.
  cloze: boolean;
  auto: boolean;
}

describe("按愛心時文章位置", () => {
  let session: E2eSession;

  beforeAll(async () => {
    session = await startSession(PORT);
    await openSidebarReady(session, 20_000);
    await session.cdp.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const plugin = app.plugins.plugins["vocab-tracker"];
      // Offline and repeatable.
      plugin.enrichEntry = async () => {};
      // 挖空 needs a part of speech.
      const newEntry = plugin.newEntry;
      plugin.newEntry = function (...a) { return { ...newEntry.apply(this, a), partOfSpeech: "noun" }; };
      // Reading Feed's story figures: drawn a moment after each heading.
      plugin.registerMarkdownPostProcessor((el) => {
        const h = window.__figures && el.querySelector("h2");
        if (h) setTimeout(() => { const d = createDiv(); d.style.height = "140px"; h.after(d); }, 150);
      });
      await app.vault.createFolder("eng").catch(() => {});
      const file = await app.vault.create(${JSON.stringify(NOTE)}, ${JSON.stringify(BODY)});
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file, { state: { mode: "preview" } });
      await sleep(1500);
      const where = ${JSON.stringify(WHERE)};
      window.__likeMove = async (word, click, ms) => {
        const view = leaf.view;
        const scroller = view.previewMode.containerEl.querySelector(".markdown-preview-view") ?? view.previewMode.containerEl;
        const para = () => [...scroller.querySelectorAll("p")].find((p) => p.textContent.startsWith(where[word]));
        const line = (await app.vault.read(file)).split("\\n").findIndex((l) => l.startsWith(where[word]));
        if (!para() || Math.abs(para().getBoundingClientRect().top - 300) > 200) {
          view.previewMode.applyScroll(line);
          await sleep(1200);
          scroller.scrollTop += para().getBoundingClientRect().top - 333;
          await sleep(800);
        }
        const btn = await click(word);
        await sleep(600);
        const from = para().getBoundingClientRect().top;
        let max = 0, end = 0, frames = 0;
        const until = Date.now() + ms;
        btn().click();
        while (Date.now() < until) {
          await new Promise((r) => requestAnimationFrame(r));
          const p = para();
          frames++;
          end = p ? Math.round(p.getBoundingClientRect().top - from) : 9999;
          if (Math.abs(end) > Math.abs(max)) max = end;
        }
        return JSON.stringify({ max, end, frames, cloze: !!para()?.parentElement?.nextElementSibling?.querySelector('.vt-cloze'), marked: !!para()?.querySelector("mark"), auto: !!para()?.parentElement?.nextElementSibling?.querySelector('mark.vt-vocab-auto') });
      };
      window.__openCard = async (word) => {
        await plugin.surfaces.revealWord(word, { word, sentence: "Then the " + word + " went quiet." });
        return () => {
          const root = plugin.sidebarView().containerEl;
          const row = [...root.querySelectorAll(".vt-row")].find((r) => r.querySelector(".vt-row-word")?.textContent === word);
          const b = row?.querySelector(".vt-row-like, [class*=like]:not(.vt-row)");
          if (!b) throw new Error("no heart for " + word + ": " + root.innerHTML.slice(0, 1500));
          return b;
        };
      };
      return true;
    })()`);
  });

  afterAll(async () => {
    await endSession(session);
  });

  const press = async (word: string, figures: boolean, ms = 2500): Promise<Move> =>
    JSON.parse(
      await session.cdp.evaluate<string>(
        `(async () => { window.__figures = ${figures}; return window.__likeMove(${JSON.stringify(word)}, window.__openCard, ${ms}); })()`
      )
    ) as Move;

  it.each([
    ["like a new word", WORDS[0], false, true],
    // Past the undo window, when the note's ==word== is taken out too.
    ["unlike it (deletes the word)", WORDS[0], false, false],
    ["like a new word, figures loading late", WORDS[1], true, true],
  ])("%s: the paragraph stays put", async (name, word, figures, marked) => {
    const r = await press(word, figures, marked ? 2500 : 8000);
    console.log("[like-scroll]", name, r);
    if (Math.abs(r.end) > 2) await session.cdp.screenshot(screenshotPath("like-scroll-fail.png"));
    expect(r.marked).toBe(marked);
    expect(r.auto).toBe(marked);
    expect(Math.abs(r.end)).toBeLessThanOrEqual(2);
    expect(Math.abs(r.max)).toBeLessThanOrEqual(2);
  });

  it("with 挖空 on the note re-renders for the new blank, and comes back to the same spot", async () => {
    await session.cdp.evaluate(`(() => {
      const panels = app.plugins.plugins["vocab-tracker"].noteReviewPanels;
      const path = ${JSON.stringify(NOTE)};
      panels.setPrefs(path, { ...panels.prefsFor(path), cloze: true });
      return true;
    })()`);
    const r = await press(WORDS[2], false);
    console.log("[like-scroll] cloze", r);
    expect(r.cloze).toBe(true);
    // ♡ marks the text, never the story's word list.
    const note = await session.cdp.evaluate<string>(`app.vault.adapter.read(${JSON.stringify(NOTE)})`);
    expect(note).toContain('{w: "wombat",');
    expect(note).toContain("the ==wombat== went");
    expect(Math.abs(r.end)).toBeLessThanOrEqual(2);
  });

  it("a saved word on an exam list, deleted and restored: mark → underline → clickable mark", async () => {
    const r = JSON.parse(
      await session.cdp.evaluate<string>(`(async () => {
        const plugin = app.plugins.plugins["vocab-tracker"];
        const entry = plugin.store.entries.find(
          (e) => !e.deletedAt && /^[a-z]{5,}$/.test(e.word) && plugin.wordlists.highlightLookup()(e.word).length
        );
        const file = await app.vault.create("eng/Like exam e2e.md", "One " + entry.word + " day.\\n");
        const leaf = app.workspace.getLeaf(false);
        await leaf.openFile(file, { state: { mode: "preview" } });
        await new Promise((r) => setTimeout(r, 800));
        const p = [...leaf.view.previewMode.containerEl.querySelectorAll("p")].find((x) => x.textContent.startsWith("One "));
        const look = () => [...p.querySelectorAll("mark, .vt-exam-word")].map((e) => e.className).join("|");
        const saved = look();
        await plugin.store.deleteEntry(entry.id);
        const deleted = look();
        await plugin.store.restoreEntry(entry.id);
        return JSON.stringify({ saved, deleted, restored: look(), live: p.isConnected });
      })()`)
    ) as Record<string, unknown>;
    console.log("[like-scroll] exam", r);
    expect(r).toEqual({
      saved: "vt-vocab-auto vt-tracked-mark",
      deleted: "vt-exam-word",
      restored: "vt-vocab-auto vt-tracked-mark",
      live: true,
    });
  });
});
