import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("../../../perf/support/obsidian"));

import { Component } from "obsidian";
import { TypedEmitter } from "../../../../src/core/events";
import { setLocale } from "../../../../src/core/i18n";
import { grammarTab, type GoalPractice, type GrammarTabDeps } from "../../../../src/ui/blocks/practice/grammarTab";
import type { GrammarPracticeApi } from "../../../../src/ui/grammar/practiceTypes";
import { installDom, type FakeElement } from "../../../perf/support/dom";

// The practice hub's 文法 tab mounted in the fake DOM. Regression: since
// 規劃書 17 M2 the `api` getter called itself whenever no goal was being
// practised, so the tab stayed blank (stack overflow) outside goal mode.

const flush = () => new Promise((r) => setTimeout(r, 0));

function fakeApi() {
  return {
    poolQuestions: () => [],
    mistakeQuestions: () => [],
    isRefilling: () => false,
    refill: vi.fn(async () => {}),
    applyFilter: vi.fn((_f: unknown) => {}),
    answer: vi.fn(),
    skip: vi.fn(),
    retire: vi.fn(),
    events: new TypedEmitter() as never,
  } satisfies GrammarPracticeApi;
}

function mount(filter: unknown, goalPractice?: GrammarTabDeps["goalPractice"]) {
  const api = fakeApi();
  const deps: GrammarTabDeps = {
    api,
    mountPlayer: (el) => {
      el.createDiv({ cls: "fake-player" });
      return { refresh: () => {}, unload: () => {} } as never;
    },
    ready: async () => {},
    level: () => "",
    sightings: () => [],
    progress: () => undefined,
    weakTopicIds: () => [],
    aiStatus: () => "disabled",
    goalPractice,
  };
  const doc = installDom();
  const el = doc.createElement("div") as unknown as FakeElement;
  const store: Record<string, unknown> = { grammar: filter };
  const component = new Component();
  component.load();
  grammarTab(deps).mount(el as unknown as HTMLElement, {
    app: {} as never,
    filters: { get: (t: string) => store[t], set: (t: string, v: unknown) => (store[t] = v) } as never,
    component,
  });
  return { el, api, store };
}

beforeEach(() => {
  installDom();
  setLocale("zh-TW");
});

describe("practice hub 文法 tab", () => {
  it("normal practice (no goal in the filter) mounts on the hub's own api", async () => {
    const { el, api } = mount({ stages: [], topics: [], routes: ["time"] });
    await flush();
    expect(el.querySelector(".fake-player")).not.toBeNull();
    expect(el.querySelector(".vt-pr-goal-bar")).toBeNull();
    expect(api.applyFilter).toHaveBeenCalled();
  });

  it("a goal filter whose goal is gone falls back to normal practice", async () => {
    const { el, api } = mount({ stages: [], topics: [], goal: "g-deleted" }, () => undefined);
    await flush();
    expect(el.querySelector(".fake-player")).not.toBeNull();
    expect(api.applyFilter).toHaveBeenCalled();
  });

  it("goal mode uses the goal's lane; 一般練習 drops the goal and remounts on the hub api", async () => {
    const goalApi = fakeApi();
    const goal: GoalPractice = {
      goalId: "g1",
      title: "寫過去的工作經歷",
      api: goalApi,
      missing: () => ["past-simple"],
      all: () => ["past-simple"],
      status: () => "learning",
      objectives: () => ({ stable: 0, total: 1 }),
      back: vi.fn(),
    };
    const { el, api, store } = mount({ stages: [], topics: [], goal: "g1" }, () => goal);
    await flush();
    expect(el.querySelector(".vt-pr-goal-bar")).not.toBeNull();
    expect(goalApi.applyFilter).toHaveBeenCalled();
    expect(api.applyFilter).not.toHaveBeenCalled();

    (el.querySelector(".vt-pr-goal-normal") as unknown as { click(): void }).click();
    await flush();
    expect((store.grammar as { goal?: string }).goal).toBeUndefined();
    expect(el.querySelector(".vt-pr-goal-bar")).toBeNull();
    expect(el.querySelector(".fake-player")).not.toBeNull();
    expect(api.applyFilter).toHaveBeenCalled();
  });
});
