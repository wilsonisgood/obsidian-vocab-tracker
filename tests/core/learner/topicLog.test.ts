import { describe, expect, it } from "vitest";
import { MAX_TOPIC_LOG, mergeTopicLog, type TopicLogEntry } from "../../../src/core/learner/topicLog";
import { emptyLearnerShard, learnerFingerprint, mergeLearner, normalizeLearnerShard } from "../../../src/services/learner/learnerMerge";

const e = (threadId: string, start: number, at: string, topics: string[] = []): TopicLogEntry => ({ at, threadId, start, refs: [{ kind: "word", id: "w1" }], topics });

describe("topicLog", () => {
  it("dedupes by threadId+start, newer at wins", () => {
    const m = mergeTopicLog([e("t", 0, "2026-12-01T00:00:00.000Z", ["a"])], [e("t", 0, "2026-12-02T00:00:00.000Z", ["b"]), e("t", 8, "2026-12-03T00:00:00.000Z")]);
    expect(m.map((x) => `${x.threadId}${x.start}`)).toEqual(["t0", "t8"]);
    expect(m[0].topics).toEqual(["b"]);
  });
  it("keeps the newest 500", () => {
    const many = Array.from({ length: 510 }, (_, i) => e("t", i, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()));
    const m = mergeTopicLog(many, []);
    expect(m).toHaveLength(MAX_TOPIC_LOG);
    expect(m[0].start).toBe(10);
  });
  it("normalizes, merges across shards and shows in the fingerprint", () => {
    const raw = { ...emptyLearnerShard(), topicLog: [e("t", 0, "2026-12-01T00:00:00.000Z"), { bad: 1 }, { ...e("u", 1, "2026-12-01T00:00:00.000Z"), refs: [{ kind: "nope", id: "x" }] }] };
    const local = normalizeLearnerShard(raw);
    expect(local.topicLog).toHaveLength(2);
    expect(local.topicLog![1].refs).toEqual([]);
    const merged = mergeLearner(local, { ...emptyLearnerShard(), topicLog: [e("t", 0, "2026-12-01T00:00:00.000Z"), e("t", 8, "2026-12-02T00:00:00.000Z")] });
    expect(merged.topicLog).toHaveLength(3);
    expect(learnerFingerprint(merged)).toContain("T|t|8");
  });
});
