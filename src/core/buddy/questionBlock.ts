// 規劃書 18 P2: the 〔這一題〕 block of a buddy prompt. Until the learner has
// answered, the right answer is never put in. Pure.
import type { QuestionRef } from "../model/thread";

export function formatQuestion(q: QuestionRef): string {
  const lines: string[] = [];
  if (q.tag) lines.push(q.tag);
  lines.push(q.source === "flashcard" ? `單字卡：${q.text}` : `題目：${q.text}`);
  if (q.options?.length) {
    lines.push("選項：");
    for (const o of q.options) lines.push(`- ${o}`);
  }
  if (!q.answered) {
    lines.push("狀態：還沒作答（只給提示，不要給答案）");
  } else {
    const parts = ["狀態：已作答"];
    if (q.given) parts.push(`他選／答的是：${q.given}`);
    if (q.correct !== undefined) parts.push(q.correct ? "結果：答對" : "結果：答錯");
    lines.push(parts.join("；"));
    if (q.answer) lines.push(`正確答案：${q.answer}`);
  }
  return lines.join("\n");
}
