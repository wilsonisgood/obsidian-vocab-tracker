import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayItem } from "../../../src/core/reading/likedSentences";
import { END_LEAD_S, PlaylistPlayer, START_TIMEOUT_MS, TICK_MS, type PlaylistAudio } from "../../../src/services/speech/PlaylistPlayer";

class FakeAudio implements PlaylistAudio {
  muted = false;
  paused = true;
  ended = false;
  seeking = false;
  readyState = 0;
  loads: string[] = [];
  seeks: number[] = [];
  plays = 0;
  reject: string | null = null;
  private time = 0;
  private url = "";
  private on = new Map<string, () => void>();
  get src() {
    return this.url;
  }
  set src(v: string) {
    this.url = v;
    this.loads.push(v);
    this.time = 0;
    this.readyState = 0;
    this.ended = false;
    this.paused = true;
  }
  get currentTime() {
    return this.time;
  }
  set currentTime(v: number) {
    this.time = v;
    this.seeks.push(v);
    this.ended = false;
  }
  play() {
    this.plays++;
    if (this.reject) return Promise.reject(Object.assign(new Error("x"), { name: this.reject }));
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  addEventListener(type: string, cb: () => void) {
    this.on.set(type, cb);
  }
  removeEventListener(type: string) {
    this.on.delete(type);
  }
  fire(type: string) {
    this.on.get(type)?.();
  }
  meta() {
    this.readyState = 1;
    this.fire("loadedmetadata");
  }
  to(t: number) {
    this.time = t;
    this.fire("timeupdate");
  }
}

class FakeSynth {
  said: string[] = [];
  ends: (() => void)[] = [];
  works = true;
  speak(text: string, events: { onEnd?: () => void } = {}) {
    if (!this.works) return false;
    this.said.push(text);
    this.ends.push(() => events.onEnd?.());
    return true;
  }
  // Like the browser: cancelling reports the end too.
  cancel() {
    this.ends.at(-1)?.();
  }
}

const item = (line: number, start: number | null, end: number | null, audio: string | null = "a.mp3"): PlayItem => ({
  path: "a.md",
  title: "A",
  line,
  start,
  end,
  audio,
  sentences: [`s${line}`],
  parts: [{ text: `s${line}`, picked: true }],
  text: `s${line}`,
});

let audio: FakeAudio;
let synth: FakeSynth;
let player: PlaylistPlayer;
const at = () => player.current()?.line;

beforeEach(() => {
  vi.useFakeTimers();
  audio = new FakeAudio();
  synth = new FakeSynth();
  player = new PlaylistPlayer({ createAudio: () => audio, synth });
});
afterEach(() => vi.useRealTimers());

// Metadata in, and the position moving.
function run(t: number) {
  if (audio.readyState === 0) audio.meta();
  audio.fire("seeked");
  audio.to(t);
}

describe("PlaylistPlayer", () => {
  it("plays within the call, seeking only once the metadata is there, muted until then", () => {
    player.playFrom([item(1, 10, 20)]);
    expect(audio.plays).toBe(1);
    expect(audio.muted).toBe(true);
    expect(audio.seeks).toEqual([]);
    audio.meta();
    expect(audio.seeks).toEqual([10]);
    expect(audio.paused).toBe(true); // silent until it's there
    audio.fire("seeked");
    expect(audio.paused).toBe(false);
    expect(audio.muted).toBe(false);
  });

  it("jumps silently: stops before the next paragraph starts, plays again once the seek is done", () => {
    player.playFrom([item(1, 10, 20), item(2, 40, 50)]);
    run(10.2);
    audio.to(20 - END_LEAD_S - 0.02);
    expect(at()).toBe(1);
    audio.currentTime = 20 - END_LEAD_S;
    vi.advanceTimersByTime(21); // not a whole tick
    expect(at()).toBe(2);
    expect(audio.seeks.at(-1)).toBe(40);
    expect(audio.paused).toBe(true);
    audio.seeking = true;
    audio.fire("pause"); // our own, not the headphones
    audio.fire("seeked"); // an earlier seek's
    expect(player.status).toBe("playing");
    expect(audio.paused).toBe(true);
    audio.seeking = false;
    audio.fire("seeked");
    expect(audio.paused).toBe(false);
  });

  it("a pause during the jump holds; resume plays the new paragraph", () => {
    player.playFrom([item(1, 10, 20), item(2, 40, 50)]);
    run(10.2);
    player.next();
    player.pause();
    audio.fire("seeked");
    expect(audio.paused).toBe(true);
    player.resume();
    expect(audio.paused).toBe(false);
    expect(audio.seeks.at(-1)).toBe(40);
    expect(at()).toBe(2);
  });

  it("gives up on a jump that never finishes", () => {
    player.playFrom([item(1, 10, 20), item(2, 40, 50)]);
    run(10.2);
    player.next();
    vi.advanceTimersByTime(START_TIMEOUT_MS);
    expect(synth.said).toEqual(["s2"]);
    audio.fire("seeked");
    expect(audio.paused).toBe(true);
  });

  it("runs into the very next paragraph without a seek", () => {
    player.playFrom([item(1, 10, 20), item(2, 20, 30)]);
    run(10.2);
    audio.to(20.01);
    expect(at()).toBe(2);
    expect(audio.seeks).toEqual([10]);
    audio.to(20.02);
    audio.to(25);
    expect(at()).toBe(2);
  });

  it("stops at the end with the finer timer alone, and seeks over a gap", () => {
    player.playFrom([item(1, 10, 20), item(2, 40, 50)]);
    run(10.2);
    audio.currentTime = 20;
    vi.advanceTimersByTime(TICK_MS);
    expect(at()).toBe(2);
    expect(audio.seeks.at(-1)).toBe(40);
    expect(audio.loads).toEqual(["a.mp3"]);
    // Stale events of the seek / the item before don't skip anything.
    audio.seeking = true;
    audio.to(60);
    audio.seeking = false;
    audio.fire("ended");
    expect(at()).toBe(2);
  });

  it("changes src for the next chapter; old positions don't count", () => {
    player.playFrom([item(1, 10, null), item(2, 5, 8, "b.mp3")]);
    run(10.2);
    audio.ended = true;
    audio.fire("ended");
    expect(at()).toBe(2);
    expect(audio.loads).toEqual(["a.mp3", "b.mp3"]);
    audio.to(100);
    expect(at()).toBe(2);
    audio.meta();
    expect(audio.seeks.at(-1)).toBe(5);
  });

  it("reads with the system voice when the recording fails, then goes on", async () => {
    player.playFrom([item(1, 1, 2), item(2, 3, 4, "b.mp3")]);
    audio.fire("error");
    expect(synth.said).toEqual(["s1"]);
    synth.ends[0]();
    expect(at()).toBe(2);
    expect(audio.loads).toEqual(["a.mp3", "b.mp3"]);
  });

  it("does the same on a rejected play and a start that never happens", async () => {
    audio.reject = "NotSupportedError";
    player.playFrom([item(1, 1, 2)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(synth.said).toEqual(["s1"]);
    player.stop();
    audio.reject = null;
    player.playFrom([item(2, 1, 2)]);
    vi.advanceTimersByTime(START_TIMEOUT_MS);
    expect(synth.said).toEqual(["s1", "s2"]);
  });

  it("ignores AbortError and only pauses on NotAllowedError", async () => {
    audio.reject = "AbortError";
    player.playFrom([item(1, 1, 2)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.status).toBe("playing");
    audio.reject = "NotAllowedError";
    player.playFrom([item(1, 1, 2)]);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.status).toBe("paused");
    expect(synth.said).toEqual([]);
  });

  it("pauses and resumes where it was", () => {
    player.playFrom([item(1, 10, 20)]);
    run(12);
    player.pause();
    vi.advanceTimersByTime(START_TIMEOUT_MS * 2);
    expect(player.status).toBe("paused");
    player.resume();
    expect(audio.seeks).toEqual([10]);
    expect(audio.paused).toBe(false);
  });

  it("follows a pause from outside", () => {
    player.playFrom([item(1, 10, 20)]);
    run(12);
    audio.pause();
    audio.fire("pause");
    expect(player.status).toBe("paused");
  });

  it("system voice: a cancel isn't an end; resume repeats the item", () => {
    player.playFrom([item(1, null, null, null), item(2, null, null, null)]);
    player.pause();
    expect(at()).toBe(1);
    player.resume();
    expect(synth.said).toEqual(["s1", "s1"]);
    player.next();
    expect(at()).toBe(2);
    synth.ends[0]();
    synth.ends[1]();
    expect(at()).toBe(2);
    player.prev();
    expect(at()).toBe(1);
    player.stop();
    expect(player.status).toBe("idle");
  });

  it("goes on when an utterance never reports its end, and stops after the last", () => {
    player.playFrom([item(1, null, null, null), item(2, null, null, null)]);
    vi.advanceTimersByTime(8400);
    expect(at()).toBe(2);
    synth.ends[1]();
    expect(player.status).toBe("idle");
  });

  it("stops when nothing can be voiced", () => {
    synth.works = false;
    player.playFrom([item(1, null, null, null), item(2, 1, 2)]);
    expect(at()).toBe(2);
    audio.fire("error");
    expect(player.status).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses the system voice offline", () => {
    player = new PlaylistPlayer({ createAudio: () => audio, synth, online: () => false });
    player.playFrom([item(1, 1, 2)]);
    expect(synth.said).toEqual(["s1"]);
    expect(audio.plays).toBe(0);
  });
});
