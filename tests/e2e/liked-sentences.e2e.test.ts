// 規劃書 20 「愛心句」：在真的 Obsidian 裡播本機伺服器的 WAV，逐格取樣 audio 元素，
// 量每一項「聽得到」的時間範圍、換篇、失敗時改系統語音、浮動列。
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { screenshotPath } from "./lib/launcher";
import { endSession, startSession, type E2eSession } from "./lib/setup";

const PORT = 9386;
const AUDIO_PORT = 9387;
const DIR = "Books/Test Book";
const SECONDS = 30;
const RATE = 8000;

// 30 s, 8 kHz, 8-bit mono, silent.
const WAV = (() => {
  const n = SECONDS * RATE;
  const b = Buffer.alloc(44 + n, 128);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write("data", 36);
  b.writeUInt32LE(n, 40);
  return b;
})();

const serve = (): Promise<Server> =>
  new Promise((resolve) => {
    const s = createServer((req, res) => {
      if (!req.url?.startsWith("/ch")) return void res.writeHead(404).end();
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
      const from = m ? Number(m[1]) : 0;
      const to = m?.[2] ? Number(m[2]) : WAV.length - 1;
      res.writeHead(m ? 206 : 200, {
        "content-type": "audio/wav",
        "accept-ranges": "bytes",
        "content-length": to - from + 1,
        ...(m ? { "content-range": `bytes ${from}-${to}/${WAV.length}` } : {}),
      });
      res.end(WAV.subarray(from, to + 1));
    }).listen(AUDIO_PORT, "127.0.0.1", () => resolve(s));
  });

const note = (title: string, audio: string, paras: string[], extra = "") =>
  ["---", "rf-source: book", `title: ${title}`, `rf-audio: "http://127.0.0.1:${AUDIO_PORT}/${audio}"`, ...(extra ? [extra] : []), "---", "", "## 00:00 Start", "", ...paras.flatMap((p) => [p, ""]), "---", "Source: a zebra book"].join("\n");

const P = (t: number, text: string) => `${text} %%rf:${t.toFixed(2)}%%`;
const FILES: Record<string, string> = {
  [`${DIR}/1 One.md`]: note("ONE", "ch1.wav", [
    P(0.5, "Nothing to see here at all."),
    P(4, "The zebra was asleep."),
    // The next paragraph follows straight on: no seek.
    P(5.5, "It rained. A lantern hung over the door. Nobody came."),
    P(7, "Nobody said anything."),
    P(12, "Another zebra walked past."),
    P(20, "Two wombats looked up."),
    P(21.5, "The end."),
  ]),
  [`${DIR}/2 Two.md`]: note("TWO", "ch2.wav", [P(1, "Quiet."), P(10, "She played the trombone badly."), P(11.5, "He left."), ...Array.from({ length: 40 }, (_, i) => P(21.5 + i / 10, `Filler ${i}. ${"The road went on and on. ".repeat(8)}`)), P(26, "At last a walrus appeared.")]),
  [`${DIR}/3 Three.md`]: note("THREE", "ch3.wav", [P(1, "An unread zebra with a lantern.")]),
  [`${DIR}/10 Ten.md`]: note("TEN", "missing.wav", [P(2, "The walrus sang.")], "rf-read: 2026-12-01"),
  "Books/Other.md": "# Other\n\nA plain note.\n",
};

interface Sample {
  at: number;
  key: string;
  time: number;
  src: string;
  audible: boolean;
  status: string;
}

describe("愛心句：連續播放", () => {
  let session: E2eSession;
  let server: Server;
  const js = <T>(body: string) => session.cdp.evaluate<T>(`(async () => { ${body} })()`);
  const PRE = `const plugin = app.plugins.plugins["vocab-tracker"]; const pl = plugin.sentences.player; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const tab = () => [...document.querySelectorAll(".vt-ls")].find((e) => e.getClientRects().length);`;
  // A real mouse click: it's a user gesture, like the learner's.
  const click = async (find: string) => {
    const r = JSON.parse(await js<string>(`${PRE} const e = ${find}; if (!e) throw new Error("not found"); const b = e.getBoundingClientRect(); return JSON.stringify({ x: b.left + b.width / 2, y: b.top + b.height / 2 });`)) as { x: number; y: number };
    for (const type of ["mousePressed", "mouseReleased"]) await session.cdp.send("Input.dispatchMouseEvent", { type, ...r, button: "left", clickCount: 1 });
  };
  const record = () =>
    js(`${PRE} window.__s = []; clearInterval(window.__t); window.__t = setInterval(() => { const a = pl.element; const c = pl.current();
      window.__s.push({ at: Math.round(performance.now()), key: c ? c.title + ":" + c.start : "", time: a ? a.currentTime : -1, src: a ? a.src.split("/").pop() : "", audible: !!a && !a.paused && !a.muted && !a.seeking, status: pl.status }); }, 20); return true;`);
  const samples = async (): Promise<Sample[]> => JSON.parse(await js<string>(`return JSON.stringify(window.__s);`)) as Sample[];
  const until = async (cond: string, ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await js<boolean>(`${PRE} return !!(${cond});`)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("timeout: " + cond);
  };

  beforeAll(async () => {
    server = await serve();
    session = await startSession(PORT);
    await js(`${PRE}
      const files = ${JSON.stringify(FILES)};
      await app.vault.createFolder("Books").catch(() => {});
      await app.vault.createFolder(${JSON.stringify(DIR)}).catch(() => {});
      for (const [p, c] of Object.entries(files)) await app.vault.create(p, c);
      await app.vault.adapter.mkdir(app.vault.configDir + "/plugins/reading-feed").catch(() => {});
      await app.vault.adapter.write(app.vault.configDir + "/plugins/reading-feed/data.json", JSON.stringify({ progress: { ${JSON.stringify(`${DIR}/2 Two.md`)}: { read: "0-1" }, ${JSON.stringify(`${DIR}/3 Three.md`)}: { read: "" } }, history: {} }));
      for (const w of ["zebra", "lantern", "wombat", "trombone", "walrus"]) {
        const e = plugin.newEntry("e2e-" + w, w, { liked: true, definitionZh: "測試", ...(w === "zebra" ? { source: { path: ${JSON.stringify(`${DIR}/1 One.md`)}, line: 15 } } : {}) });
        await plugin.store.addEntry(e);
      }
      // The system voice, quick and recorded.
      window.__said = [];
      const sp = plugin.speaker; sp.speak = (text, ev) => { window.__said.push(text); setTimeout(() => ev?.onEnd?.(), 300); return true; }; sp.cancel = () => {};
      plugin.noteReviewPanels.setPrefs(${JSON.stringify(`${DIR}/1 One.md`)}, { open: true, tab: "sentences" });
      await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(${JSON.stringify(`${DIR}/1 One.md`)}), { state: { mode: "preview" } });
      return true;`);
    await until(`tab()?.querySelectorAll(".vt-ls-row").length`, 15_000);
  });

  afterAll(async () => {
    await endSession(session);
    server?.close();
  });

  it("這篇: one paragraph per word, shown whole with its sentence standing out", async () => {
    const rows = JSON.parse(await js<string>(`${PRE} return JSON.stringify([...tab().querySelectorAll(".vt-ls-text")].map((e) => e.textContent));`)) as string[];
    expect(rows).toHaveLength(3);
    expect(rows).toContain("It rained. A lantern hung over the door. Nobody came.");
    expect(await js(`${PRE} return [...tab().querySelectorAll(".vt-ls-sentence")].map((e) => e.textContent).includes("A lantern hung over the door.");`)).toBe(true);
    expect(rows).toContain("Two wombats looked up.");
    await session.cdp.screenshot(screenshotPath("liked-sentences-note.png"));
  });

  it("整本書: seen chapters in order, played through; a broken recording is read out", async () => {
    await click(`tab().querySelectorAll(".vt-ls-scope-btn")[1]`);
    await until(`tab().querySelectorAll(".vt-ls-chapter").length`, 5000);
    const chapters = JSON.parse(await js<string>(`${PRE} return JSON.stringify([...tab().querySelectorAll(".vt-ls-chapter")].map((e) => e.textContent));`)) as string[];
    expect(chapters).toEqual(["ONE", "TWO", "TEN"]);
    await record();
    await click(`tab().querySelectorAll(".vt-ls-bar .vt-ls-btn")[1]`);
    await until(`pl.current()?.title === "TWO"`, 15_000);
    await session.cdp.screenshot(screenshotPath("liked-sentences-book.png"));
    await until(`pl.status === "idle"`, 20_000);
    const s = await samples();
    const queue = [...new Set(s.map((x) => x.key).filter(Boolean))];
    const heard = Object.fromEntries(
      queue.map((k) => {
        const t = s.filter((x) => x.key === k && x.audible).map((x) => x.time);
        return [k, t.length ? [Math.min(...t), Math.max(...t)].map((n) => Math.round(n * 100) / 100) : null];
      })
    );
    const said = JSON.parse(await js<string>(`return JSON.stringify(window.__said);`)) as string[];
    console.log("[liked-sentences]", JSON.stringify(heard), "said", said);
    expect(queue.at(-1)).toBe("TEN:2");
    expect(said).toEqual(["The walrus sang."]);
    const ends: Record<string, number> = { "ONE:4": 5.5, "ONE:5.5": 7, "ONE:12": 20, "ONE:20": 21.5, "TWO:10": 11.5, "TWO:26": 30 };
    for (const [k, r] of Object.entries(heard)) {
      if (k === "TEN:2") continue;
      const start = Number(k.split(":")[1]);
      expect(r, k).not.toBeNull();
      expect(r![0], k).toBeGreaterThanOrEqual(start - 0.1);
      expect(r![1], k).toBeLessThanOrEqual(ends[k] + 0.2);
      expect(r![1], k).toBeGreaterThanOrEqual(ends[k] - 0.3);
    }
  });

  it("看原文: scrolls to the paragraph in this note, opens the other chapter at it", async () => {
    const seen = (file: string, text: string) =>
      `app.workspace.getActiveFile()?.path === ${JSON.stringify(`${DIR}/`)} + ${JSON.stringify(file)} && [...document.querySelectorAll(".markdown-preview-view p")].some((p) => { const r = p.getBoundingClientRect(); return p.textContent.startsWith(${JSON.stringify(text)}) && r.height > 0 && r.top > 0 && r.bottom < innerHeight; })`;
    await click(`[...tab().querySelectorAll(".vt-ls-row")].find((r) => r.textContent.startsWith("Two wombats")).querySelector("button")`);
    await until(seen("1 One.md", "Two wombats"), 5000);
    await js(`${PRE} const r = [...document.querySelectorAll(".vt-ls-row")].find((x) => x.textContent.startsWith("At last a walrus")); r.querySelector("button").click(); return true;`);
    await until(seen("2 Two.md", "At last a walrus"), 8000);
    await js(`await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(${JSON.stringify(`${DIR}/1 One.md`)}), { state: { mode: "preview" } }); return true;`);
    await until(`tab()?.querySelectorAll(".vt-ls-row").length`, 8000);
    await js(`${PRE} tab().scrollIntoView(); return true;`);
  });

  it("keeps playing after leaving the note, with a bar to stop it", async () => {
    await click(`tab().querySelectorAll(".vt-ls-text")[0]`);
    await until(`pl.status === "playing"`, 3000);
    expect(await js(`${PRE} return !!document.querySelector(".vt-ls-mini");`)).toBe(false);
    await js(`await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath("Books/Other.md")); return true;`);
    await until(`document.querySelector(".vt-ls-mini") && pl.status === "playing"`, 3000);
    await session.cdp.screenshot(screenshotPath("liked-sentences-mini.png"));
    await click(`document.querySelectorAll(".vt-ls-mini button")[0]`);
    await until(`pl.status === "paused" && pl.element.paused`, 2000);
    await click(`document.querySelectorAll(".vt-ls-mini button")[1]`);
    await until(`pl.status === "idle" && !document.querySelector(".vt-ls-mini")`, 2000);
  });
});
