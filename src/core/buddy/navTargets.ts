// 規劃書 18 P2: where 〔帶你去〕 may send the learner. The model only sees
// the list below and may only name ids from it; anything else is dropped.
// Pure.

// id: "page:<EntryFileId>" | "practice:<Track>" | "goal:<goalId>" | "topic:<topicId>"
export interface NavTarget {
  id: string;
  label: string;
  hint: string;
}

// One line per target: `id — label（hint）`.
export function navPromptList(targets: readonly NavTarget[]): string {
  return targets.map((t) => `${t.id} — ${t.label}${t.hint ? `（${t.hint}）` : ""}`).join("\n");
}

// The targets the ids name, in the ids' order; unknown ids and repeats go.
export function resolveGoTo(ids: readonly string[], targets: readonly NavTarget[]): NavTarget[] {
  const out: NavTarget[] = [];
  for (const id of ids) {
    const t = targets.find((x) => x.id === id);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}
