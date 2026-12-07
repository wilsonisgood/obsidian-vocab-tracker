// 規劃書 18 P2 §6.2 ②: which knowledge points a tidied batch of eight buddy
// groups touched — kept in learner.json for the knowledge cards (P3). Pure.
import type { FocusRef } from "../model/learner";

export interface TopicLogEntry {
  at: string;
  threadId: string;
  start: number;
  notePath?: string;
  refs: FocusRef[];
  topics: string[];
}

export const MAX_TOPIC_LOG = 500;

export function topicLogKey(e: Pick<TopicLogEntry, "threadId" | "start">): string {
  return `${e.threadId}|${e.start}`;
}

// Union by threadId+start (the newer `at` wins), newest MAX_TOPIC_LOG kept, oldest first.
export function mergeTopicLog(a: readonly TopicLogEntry[], b: readonly TopicLogEntry[]): TopicLogEntry[] {
  const seen = new Map<string, TopicLogEntry>();
  for (const e of [...a, ...b]) {
    const old = seen.get(topicLogKey(e));
    if (!old || Date.parse(e.at) > Date.parse(old.at)) seen.set(topicLogKey(e), e);
  }
  return [...seen.values()].sort((x, y) => Date.parse(x.at) - Date.parse(y.at)).slice(-MAX_TOPIC_LOG);
}
