// 規劃書 20 §2.3: what lives at plugin level for 「愛心句」 — the one player,
// its lock-screen controls, and the small floating bar shown while it plays
// with no 愛心句 tab on screen (else a closed note couldn't be stopped).

import { setIcon } from "obsidian";
import { t } from "../../core/i18n";
import { PlaylistPlayer } from "../../services/speech/PlaylistPlayer";
import { sharedSpeaker } from "../mobile/speech";

// A tab can be hidden without any event (scrolled out of the rendered
// part, another tab group), so look now and then.
const LOOK_MS = 500;

export class SentencesHub {
  readonly player: PlaylistPlayer;
  // 這篇 / 整本書, kept while Obsidian runs (nothing is saved).
  scope: "note" | "book" = "note";
  private tabs = new Set<HTMLElement>();
  private bar: HTMLElement | null = null;
  private barTitle: HTMLElement | null = null;
  private barToggle: HTMLButtonElement | null = null;
  private timer: number | null = null;
  private sessionOn = false;

  constructor() {
    this.player = new PlaylistPlayer({
      createAudio: () => new Audio(),
      synth: sharedSpeaker(),
      online: () => navigator.onLine,
    });
    this.player.onChange(() => this.update());
  }

  addTab(el: HTMLElement): () => void {
    this.tabs.add(el);
    this.update();
    return () => {
      this.tabs.delete(el);
      // The element is still in the document while its owner unloads.
      window.setTimeout(() => this.update(), 0);
    };
  }

  dispose(): void {
    this.player.dispose();
    this.tabs.clear();
    this.update();
  }

  private update(): void {
    const active = this.player.status !== "idle";
    if (active && this.timer === null) this.timer = window.setInterval(() => this.drawBar(), LOOK_MS);
    if (!active && this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.drawBar();
    this.session();
  }

  private drawBar(): void {
    const item = this.player.current();
    const onScreen = [...this.tabs].some((el) => el.isConnected && el.getClientRects().length > 0);
    if (!item || onScreen) {
      this.bar?.remove();
      this.bar = null;
      return;
    }
    if (!this.bar) {
      this.bar = document.body.createDiv({ cls: ["vt", "vt-ls-mini"] });
      this.barTitle = this.bar.createSpan({ cls: "vt-ls-mini-title" });
      this.barToggle = this.bar.createEl("button", { cls: "vt-ls-btn" });
      this.barToggle.addEventListener("click", () => this.player.toggle());
      const stop = this.bar.createEl("button", { cls: "vt-ls-btn", attr: { "aria-label": t("noteReview.sentences.stop") } });
      setIcon(stop, "square");
      stop.addEventListener("click", () => this.player.stop());
    }
    if (this.barTitle!.textContent !== item.title) this.barTitle!.setText(item.title);
    const playing = this.player.status === "playing";
    const label = t(playing ? "noteReview.sentences.pause" : "noteReview.sentences.play");
    if (this.barToggle!.getAttribute("aria-label") !== label) {
      this.barToggle!.setAttribute("aria-label", label);
      setIcon(this.barToggle!, playing ? "pause" : "play");
    }
  }

  private session(): void {
    const ms = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
    if (!ms || typeof MediaMetadata === "undefined") return;
    const item = this.player.current();
    const actions: [MediaSessionAction, () => void][] = [
      ["play", () => this.player.resume()],
      ["pause", () => this.player.pause()],
      ["previoustrack", () => this.player.prev()],
      ["nexttrack", () => this.player.next()],
      ["stop", () => this.player.stop()],
    ];
    const set = (a: MediaSessionAction, fn: (() => void) | null) => {
      try {
        ms.setActionHandler(a, fn);
      } catch {
        // this platform doesn't have that action
      }
    };
    if (!item) {
      if (!this.sessionOn) return;
      this.sessionOn = false;
      ms.metadata = null;
      ms.playbackState = "none";
      for (const [a] of actions) set(a, null);
      return;
    }
    this.sessionOn = true;
    ms.metadata = new MediaMetadata({ title: item.title });
    ms.playbackState = this.player.status === "playing" ? "playing" : "paused";
    for (const [a, fn] of actions) set(a, fn);
  }
}
