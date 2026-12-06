import { grammarSkills, type GoalRecord } from "./model";

// 我的目標 M3 寫寫看 (規劃書 17 §2.6, §4.2): the writing note of one goal and
// the pure text work around it — build the note, read 「我的作品」, parse
// write.grade's answer, and write a graded version back into 「## 批改紀錄」
// without ever touching 「## 我的作品」.

export const WRITE_BLOCK_LANG = "vocab-goal-write";
export const SEC_TASK = "## 任務";
export const SEC_WORK = "## 我的作品";
export const SEC_LOG = "## 批改紀錄";
export const MAX_CORRECTIONS = 8;
export const MAX_BEST = 2;
export const SUGGESTED_WORDS = "100–150";

const TITLE_CHARS = 20;

// ── Note ───────────────────────────────────────────────────────

// 去掉檔名不合法字元、最多 20 字.
export function shortTitle(goal: Pick<GoalRecord, "title" | "text">): string {
  const raw = (goal.title.zh || goal.text || "").replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim();
  return [...raw].slice(0, TITLE_CHARS).join("").trim() || "writing";
}

export function writeNoteName(day: string, goal: Pick<GoalRecord, "title" | "text">): string {
  return `${day} ${shortTitle(goal)}.md`;
}

export interface WriteTopic {
  id: string;
  title: string;
  why: string;
}

// The goal's grammar skills, as the required patterns of the task.
export function writeTopics(goal: Pick<GoalRecord, "skills">, titleOf: (id: string) => string | undefined): WriteTopic[] {
  const seen = new Set<string>();
  const out: WriteTopic[] = [];
  for (const { skill } of grammarSkills(goal)) {
    if (seen.has(skill.topicId)) continue;
    seen.add(skill.topicId);
    out.push({ id: skill.topicId, title: titleOf(skill.topicId) ?? skill.topicId, why: skill.why.trim() });
  }
  return out;
}

export function buildWriteNote(goal: Pick<GoalRecord, "id" | "title" | "text" | "skills">, titleOf: (id: string) => string | undefined): string {
  const topics = writeTopics(goal, titleOf);
  const lines = [
    `# 寫寫看：${shortTitle(goal)}`,
    "",
    "```" + WRITE_BLOCK_LANG,
    `goal: ${goal.id}`,
    "```",
    "",
    SEC_TASK,
    "",
    `- 目標：${goal.text}`,
    `- 建議字數：${SUGGESTED_WORDS} 字（英文）`,
    "- 必用句型：",
    ...(topics.length ? topics.map((t) => `  - ${t.title}${t.why ? `：${t.why}` : ""}`) : ["  - （沒有指定）"]),
    "",
    SEC_WORK,
    "",
    "",
    SEC_LOG,
    "",
  ];
  return lines.join("\n");
}

// `goal: <id>` of the note's vocab-goal-write block; null when it has none.
export function goalIdOfNote(text: string): string | null {
  const m = /```vocab-goal-write[^\S\n]*\r?\n([\s\S]*?)```/.exec(text);
  if (!m) return null;
  const id = /^[ \t]*goal:[ \t]*(\S+)/im.exec(m[1]);
  return id ? id[1] : null;
}

// ── Sections ───────────────────────────────────────────────────

interface Range {
  // Line index of the heading, and of the next "## " heading (or the end).
  start: number;
  end: number;
}

function findSection(lines: string[], heading: string): Range | null {
  const start = lines.findIndex((l) => l.trimEnd() === heading);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i])) {
      end = i;
      break;
    }
  }
  return { start, end };
}

// The text between 「## 我的作品」 and the next "## " heading, trimmed.
export function extractWork(text: string): string {
  const lines = text.split("\n");
  const r = findSection(lines, SEC_WORK);
  if (!r) return "";
  return lines
    .slice(r.start + 1, r.end)
    .join("\n")
    .trim();
}

// English words, the way a word counter would.
export function countWords(text: string): number {
  return (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) ?? []).length;
}

// ── write.grade answer ─────────────────────────────────────────

export interface WriteScores {
  grammar: number;
  required: number;
  coherence: number;
  naturalness: number;
  vocabulary: number;
}

export interface WriteRequired {
  // "" when the model's id isn't one of the goal's topics.
  topicId: string;
  used: boolean;
  sentence: string;
  correct: boolean;
  note: string;
}

export interface WriteCorrection {
  topicId: string;
  original: string;
  fix: string;
  reason: string;
  errorTag: string;
}

export interface WriteBest {
  sentence: string;
  praise: string;
}

export interface WriteGrade {
  scores: WriteScores;
  total: number;
  required: WriteRequired[];
  corrections: WriteCorrection[];
  best: WriteBest[];
  comment: string;
}

export class WriteGradeError extends Error {}

export const SCORE_MAX: WriteScores = { grammar: 30, required: 25, coherence: 20, naturalness: 15, vocabulary: 10 };
const SCORE_KEYS = Object.keys(SCORE_MAX) as (keyof WriteScores)[];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n)));

// `allowed`: the topic ids of this goal. A topicId outside it is dropped
// (the item stays, only without its 回去練 button).
export function parseWriteGrade(raw: unknown, allowed: ReadonlySet<string>): WriteGrade {
  if (!isObj(raw)) throw new WriteGradeError("write.grade: expected an object");
  const topic = (v: unknown): string => {
    const id = str(v);
    return allowed.has(id) ? id : "";
  };
  const scores = {} as WriteScores;
  const rawScores = isObj(raw.scores) ? raw.scores : {};
  let given = 0;
  for (const k of SCORE_KEYS) {
    const n = num(rawScores[k]);
    if (n !== undefined) given++;
    scores[k] = clamp(n ?? 0, SCORE_MAX[k]);
  }
  const sum = SCORE_KEYS.reduce((a, k) => a + scores[k], 0);
  const t = num(raw.total);
  if (t === undefined && !given) throw new WriteGradeError("write.grade: no scores");
  const total = clamp(t ?? sum, 100);

  const required: WriteRequired[] = [];
  for (const x of Array.isArray(raw.required) ? raw.required : []) {
    if (!isObj(x)) continue;
    const used = x.used === true;
    required.push({
      topicId: topic(x.topicId),
      used,
      sentence: used ? str(x.sentence) : "",
      correct: used && x.correct === true,
      note: str(x.note),
    });
  }
  const corrections: WriteCorrection[] = [];
  for (const x of Array.isArray(raw.corrections) ? raw.corrections : []) {
    if (!isObj(x)) continue;
    const original = str(x.original);
    const fix = str(x.fix);
    if (!original || !fix) continue;
    corrections.push({ topicId: topic(x.topicId), original, fix, reason: str(x.reason), errorTag: str(x.errorTag) });
    if (corrections.length >= MAX_CORRECTIONS) break;
  }
  const best: WriteBest[] = [];
  for (const x of Array.isArray(raw.best) ? raw.best : []) {
    if (!isObj(x) || !str(x.sentence)) continue;
    best.push({ sentence: str(x.sentence), praise: str(x.praise) });
    if (best.length >= MAX_BEST) break;
  }
  return { scores, total, required, corrections, best, comment: str(raw.comment) };
}

// The topics the learner should go back to: a required pattern that wasn't
// used correctly, or any correction that names a topic. First seen first.
export function weakTopics(g: Pick<WriteGrade, "required" | "corrections">): string[] {
  const out: string[] = [];
  const add = (id: string) => {
    if (id && !out.includes(id)) out.push(id);
  };
  for (const r of g.required) if (!r.correct) add(r.topicId);
  for (const c of g.corrections) add(c.topicId);
  return out;
}

// ── Write back ─────────────────────────────────────────────────

const VERSION_HEAD = /^### 第 (\d+) 版 · (.*?) · (\d+) 分\s*$/;
const WEAK_LINE = /^<!-- weak: ?(.*?) ?-->\s*$/;

interface Version {
  no: number;
  score: number;
  // The block's lines, heading included, without trailing blank lines.
  lines: string[];
}

function parseVersions(logLines: string[]): Version[] {
  const out: Version[] = [];
  let cur: Version | null = null;
  for (const line of logLines) {
    const m = VERSION_HEAD.exec(line);
    if (m) {
      cur = { no: Number(m[1]), score: Number(m[3]), lines: [line] };
      out.push(cur);
    } else if (cur) cur.lines.push(line);
  }
  for (const v of out) while (v.lines.length > 1 && v.lines[v.lines.length - 1].trim() === "") v.lines.pop();
  return out;
}

export function scoreHistory(versions: readonly { no: number; score: number }[]): string {
  const ordered = [...versions].sort((a, b) => a.no - b.no);
  return `分數：${ordered.map((v) => `v${v.no} ${v.score}`).join(" → ")}`;
}

export interface RenderOpts {
  // "YYYY-MM-DD HH:mm"
  stamp: string;
  titleOf: (id: string) => string | undefined;
}

export function renderVersion(no: number, g: WriteGrade, opts: RenderOpts): string[] {
  const name = (id: string) => (id ? opts.titleOf(id) ?? id : "");
  const out: string[] = [`### 第 ${no} 版 · ${opts.stamp} · ${g.total} 分`];
  out.push(`<!-- weak: ${weakTopics(g).join(",")} -->`);
  out.push(`文法 ${g.scores.grammar}/30 · 必用句型 ${g.scores.required}/25 · 連貫 ${g.scores.coherence}/20 · 自然度 ${g.scores.naturalness}/15 · 用字 ${g.scores.vocabulary}/10`);
  if (g.required.length) {
    out.push("", "**必用句型**");
    for (const r of g.required) {
      const label = name(r.topicId) || "（句型）";
      const mark = r.correct ? "✓" : "✗";
      const quote = r.used && r.sentence ? `「${r.sentence}」` : "（沒用到）";
      out.push(`- ${mark} ${label}：${quote}${r.note ? ` — ${r.note}` : ""}`);
    }
  }
  if (g.corrections.length) {
    out.push("", "**修正建議**");
    for (const c of g.corrections) {
      const where = c.topicId ? `（${name(c.topicId)}）` : "";
      out.push(`- ${c.original} → ${c.fix}${where}${c.reason ? `：${c.reason}` : ""}`);
    }
  }
  if (g.best.length) {
    out.push("", "**寫得最好的句子**");
    for (const b of g.best) out.push(`- 「${b.sentence}」${b.praise ? ` — ${b.praise}` : ""}`);
  }
  if (g.comment) out.push("", "**評語**", g.comment);
  return out;
}

export function nextVersionNo(text: string): number {
  const lines = text.split("\n");
  const r = findSection(lines, SEC_LOG);
  const versions = r ? parseVersions(lines.slice(r.start + 1, r.end)) : [];
  return versions.reduce((a, v) => Math.max(a, v.no), 0) + 1;
}

// Puts one new version at the top of 「## 批改紀錄」, keeps the old ones as
// they are and rewrites the 分數 line. Everything outside that section —
// 「## 我的作品」 above all — comes back byte for byte.
export function applyGradeToNote(text: string, g: WriteGrade, opts: RenderOpts): string {
  const lines = text.split("\n");
  const r = findSection(lines, SEC_LOG);
  const old = r ? parseVersions(lines.slice(r.start + 1, r.end)) : [];
  const no = old.reduce((a, v) => Math.max(a, v.no), 0) + 1;
  const fresh = renderVersion(no, g, opts);
  const all = [{ no, score: g.total }, ...old.map((v) => ({ no: v.no, score: v.score }))];
  const body: string[] = [SEC_LOG, "", scoreHistory(all), "", ...fresh];
  for (const v of old) body.push("", ...v.lines);
  body.push("");
  if (!r) {
    const head = text.replace(/\n*$/, "");
    return `${head}\n\n${body.join("\n")}`;
  }
  // `body` ends with a blank line, which also separates the next heading.
  return [...lines.slice(0, r.start), ...body, ...lines.slice(r.end)].join("\n");
}

// What the block shows under the buttons: the newest version's score and
// the topics to go back to.
export interface LatestGrade {
  no: number;
  score: number;
  stamp: string;
  weak: string[];
}

export function latestGrade(text: string): LatestGrade | null {
  const lines = text.split("\n");
  const r = findSection(lines, SEC_LOG);
  if (!r) return null;
  const body = lines.slice(r.start + 1, r.end);
  const versions = parseVersions(body);
  if (!versions.length) return null;
  const top = versions.reduce((a, v) => (v.no > a.no ? v : a));
  const head = VERSION_HEAD.exec(top.lines[0]);
  const weakLine = top.lines.map((l) => WEAK_LINE.exec(l)).find((m) => m);
  const weak = weakLine ? weakLine[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
  return { no: top.no, score: top.score, stamp: head ? head[2] : "", weak };
}

// ── The grader's brief ─────────────────────────────────────────

// 〔任務書〕 for write.grade: the goal, the length and the required
// patterns (with their ids, so the answer can point back at them).
export function buildBrief(goal: Pick<GoalRecord, "text">, topics: readonly WriteTopic[]): string {
  const lines = [`題目：${goal.text}`, `建議字數：${SUGGESTED_WORDS} 字（英文）`, "必用句型："];
  if (!topics.length) lines.push("（沒有指定）");
  for (const t of topics) lines.push(`- id: ${t.id}｜${t.title}${t.why ? `｜${t.why}` : ""}`);
  return lines.join("\n");
}
