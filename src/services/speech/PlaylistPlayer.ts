// 規劃書 20 §2.3: plays a list of paragraphs one after another — a stretch
// of the chapter's recording, or the system voice. One for the whole
// plugin; no DOM, both outputs are injected.
//
// - The first play() / speak() happens synchronously inside playFrom() /
//   resume() (iOS only allows it from within the tap).
// - The same audio element is reused; the same URL is only seeked.
// - Jumping while it sounds: pause, seek, play once it's there. A playing
//   element goes on with the old position until the seek is done (WebKit:
//   some tenths of a second of the paragraph that isn't on the list).
// - A paragraph whose recording fails is read by the system voice.
// - `gen` changes with every start / pause / stop, so late callbacks of an
//   earlier attempt are ignored.

import type { PlayItem } from "../../core/reading/likedSentences";
import type { SynthPort } from "./Pronouncer";

// The part of HTMLAudioElement that's used.
export interface PlaylistAudio {
  src: string;
  currentTime: number;
  muted: boolean;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly seeking: boolean;
  readonly readyState: number; // >= 1: metadata is there
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, cb: () => void): void;
  removeEventListener(type: string, cb: () => void): void;
}

export interface PlaylistDeps {
  // Called once, when a recording is first played.
  createAudio: () => PlaylistAudio;
  synth: SynthPort;
  online?: () => boolean;
}

export type PlayerStatus = "idle" | "playing" | "paused";

export const START_TIMEOUT_MS = 8000;
export const TICK_MS = 50;
// Stop this much before the next paragraph: its speech starts right at its
// time stamp, so even a slightly late stop lets its first sound through.
export const END_LEAD_S = 0.08;
// An utterance that never reports its end must not stall the list.
const SYNTH_BASE_MS = 8000;
const SYNTH_PER_CHAR_MS = 150;

export class PlaylistPlayer {
  status: PlayerStatus = "idle";
  private queue: readonly PlayItem[] = [];
  private index = 0;
  private gen = 0;
  private mode: "none" | "audio" | "synth" = "none";
  private url: string | null = null; // loaded into the element
  private pendingSeek = false;
  private cueing = false; // paused by us until the seek is done
  private armed = false; // the position is inside this item
  private started = false; // and it's moving
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private tick: ReturnType<typeof setInterval> | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private handlers: [string, () => void][];
  private element: PlaylistAudio | null = null;

  constructor(private deps: PlaylistDeps) {
    this.handlers = [
      ["loadedmetadata", () => this.onMetadata()],
      ["timeupdate", () => this.check()],
      ["seeked", () => this.onSeeked()],
      ["ended", () => this.onEnded()],
      ["error", () => this.onError()],
      ["pause", () => this.onPause()],
    ];
  }

  private get audio(): PlaylistAudio {
    if (!this.element) {
      this.element = this.deps.createAudio();
      for (const [type, cb] of this.handlers) this.element.addEventListener(type, cb);
    }
    return this.element;
  }

  current(): PlayItem | null {
    return this.status === "idle" ? null : (this.queue[this.index] ?? null);
  }

  position(): { index: number; total: number } {
    return { index: this.index, total: this.queue.length };
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  playFrom(items: readonly PlayItem[], index = 0): void {
    if (!items[index]) return;
    this.queue = [...items];
    this.start(index, false);
  }

  toggle(): void {
    if (this.status === "playing") this.pause();
    else this.resume();
  }

  pause(): void {
    if (this.status !== "playing") return;
    this.status = "paused";
    this.gen++;
    this.clearTimers();
    if (this.mode === "audio") this.audio.pause();
    else this.deps.synth.cancel?.();
    this.emit();
  }

  resume(): void {
    if (this.status !== "paused") return;
    const item = this.queue[this.index];
    if (this.mode !== "audio" || this.url !== item.audio) {
      this.start(this.index, false);
      return;
    }
    this.status = "playing";
    this.gen++;
    this.watchAudio();
    this.playAudio();
    this.emit();
  }

  next(): void {
    if (this.status === "idle") return;
    if (this.index + 1 >= this.queue.length) this.stop();
    else this.start(this.index + 1, false);
  }

  prev(): void {
    if (this.status === "idle") return;
    this.start(Math.max(0, this.index - 1), false);
  }

  stop(): void {
    if (this.status === "idle") return;
    this.status = "idle";
    this.gen++;
    this.clearTimers();
    const mode = this.mode;
    this.mode = "none";
    if (mode === "synth") this.deps.synth.cancel?.();
    this.element?.pause();
    if (this.element) this.element.muted = false;
    this.emit();
  }

  dispose(): void {
    this.stop();
    for (const [type, cb] of this.handlers) this.element?.removeEventListener(type, cb);
    this.listeners.clear();
  }

  private emit(): void {
    for (const fn of [...this.listeners]) fn();
  }

  private clearTimers(): void {
    if (this.tick !== null) clearInterval(this.tick);
    if (this.timeout !== null) clearTimeout(this.timeout);
    if (this.stopTimer !== null) clearTimeout(this.stopTimer);
    this.tick = this.timeout = this.stopTimer = null;
    this.cueing = false;
  }

  // Starts item `index`; one that nothing can voice is passed over, and the
  // list stops after the last.
  private start(index: number, contiguous: boolean): void {
    this.gen++;
    this.clearTimers();
    const wasSynth = this.mode === "synth";
    this.status = "playing";
    for (let i = index; i < this.queue.length; i++) {
      this.index = i;
      const item = this.queue[i];
      if (item.audio && item.start !== null && (this.deps.online?.() ?? true)) {
        if (wasSynth) this.deps.synth.cancel?.();
        this.startAudio(item, contiguous && i === index);
        this.emit();
        return;
      }
      if (this.startSynth(item)) return;
    }
    this.stop();
  }

  private startAudio(item: PlayItem, contiguous: boolean): void {
    const audio = this.audio;
    const from = item.start!;
    if (contiguous && this.mode === "audio" && this.url === item.audio && !audio.paused) {
      // The very next paragraph: keep playing, a seek would be heard.
      this.armed = this.started = true;
      this.watchAudio();
      return;
    }
    this.mode = "audio";
    this.armed = this.started = false;
    if (this.url !== item.audio) {
      this.url = item.audio!;
      this.pendingSeek = true;
      audio.muted = from > 0; // not the head of the file before the seek
      audio.src = item.audio!;
    } else if (audio.readyState >= 1) {
      this.pendingSeek = false;
      audio.muted = false;
      if (!audio.paused) {
        this.watchAudio();
        this.cue(from);
        return;
      }
      audio.currentTime = from;
    } else {
      this.pendingSeek = true;
      audio.muted = from > 0;
    }
    this.watchAudio();
    this.playAudio();
  }

  // onSeeked() goes on from here.
  private cue(from: number): void {
    this.cueing = true;
    this.audio.pause();
    this.audio.currentTime = from;
  }

  private onSeeked(): void {
    if (this.cueing && !this.audio.seeking) {
      this.cueing = false;
      this.audio.muted = false;
      this.playAudio();
    }
    this.check();
  }

  private watchAudio(): void {
    this.tick = setInterval(() => this.check(), TICK_MS);
    if (!this.started) this.timeout = setTimeout(() => this.fail(), START_TIMEOUT_MS);
  }

  private playAudio(): void {
    const gen = this.gen;
    this.audio.play().catch((e: unknown) => {
      if (gen !== this.gen) return;
      const name = (e as { name?: string } | null)?.name;
      if (name === "AbortError") return;
      if (name === "NotAllowedError") this.pause(); // needs a tap, not broken
      else this.fail();
    });
  }

  private startSynth(item: PlayItem): boolean {
    this.mode = "synth";
    this.element?.pause();
    const gen = ++this.gen;
    const done = () => {
      if (gen !== this.gen || this.status !== "playing") return;
      this.advance();
    };
    // Before speak(): its end may be reported at once.
    this.timeout = setTimeout(done, SYNTH_BASE_MS + item.text.length * SYNTH_PER_CHAR_MS);
    this.emit();
    if (this.deps.synth.speak(item.text, { onEnd: done })) return true;
    clearTimeout(this.timeout);
    this.timeout = null;
    return false;
  }

  private advance(): void {
    if (!this.queue[this.index + 1]) return this.stop();
    this.start(this.index + 1, this.mode === "audio" && !this.audio.ended && this.runsOn());
  }

  // The next item is the very next paragraph of the same recording.
  private runsOn(): boolean {
    const cur = this.queue[this.index];
    const next = this.queue[this.index + 1];
    if (!next || cur.audio !== next.audio || cur.end === null || next.start === null) return false;
    return Math.abs(next.start - cur.end) < 0.01;
  }

  // The recording can't be used for this item: the system voice reads it.
  private fail(): void {
    if (this.status !== "playing" || this.mode !== "audio") return;
    this.url = null; // load it afresh next time
    this.gen++;
    this.clearTimers();
    this.audio.muted = false;
    if (this.startSynth(this.queue[this.index])) return;
    if (this.index + 1 >= this.queue.length) this.stop();
    else this.start(this.index + 1, false);
  }

  private onMetadata(): void {
    if (this.mode !== "audio" || !this.pendingSeek) return;
    this.pendingSeek = false;
    const from = this.queue[this.index].start!;
    // Playing since the tap (muted): the same clean start as any other jump.
    if (this.status === "playing" && from > 0) this.cue(from);
    else this.audio.currentTime = from;
  }

  // The end of the stretch (timeupdate, and a finer timer so the next
  // paragraph isn't heard; timeupdate alone still works when throttled).
  private check(): void {
    const audio = this.audio;
    if (this.status !== "playing" || this.mode !== "audio" || this.pendingSeek || this.cueing || audio.seeking) return;
    const { start, end } = this.queue[this.index];
    const at = audio.currentTime;
    if (!this.armed) {
      if (at < start! - 0.5) return;
      this.armed = true;
      audio.muted = false;
    }
    if (!this.started && !audio.paused && at > start! + 0.05) {
      this.started = true;
      if (this.timeout !== null) clearTimeout(this.timeout);
      this.timeout = null;
    }
    if (end === null) return;
    const left = (this.runsOn() ? end : end - END_LEAD_S) - at;
    if (left <= 0) this.advance();
    else if (left * 1000 < TICK_MS && this.stopTimer === null) {
      // Sooner than the next tick.
      this.stopTimer = setTimeout(() => {
        this.stopTimer = null;
        this.check();
      }, left * 1000);
    }
  }

  private onEnded(): void {
    // `ended` is false again once the element was seeked or reloaded.
    if (this.status !== "playing" || this.mode !== "audio" || this.pendingSeek || !this.audio.ended) return;
    this.advance();
  }

  private onError(): void {
    if (this.mode !== "audio") return;
    if (this.status === "playing") this.fail();
    else this.url = null;
  }

  // Paused from outside (headphones out, a call, the system's controls).
  private onPause(): void {
    const audio = this.audio;
    if (this.status !== "playing" || this.mode !== "audio" || this.cueing || !audio.paused || audio.ended) return;
    this.status = "paused";
    this.gen++;
    this.clearTimers();
    this.emit();
  }
}
