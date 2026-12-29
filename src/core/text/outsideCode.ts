// ── ==Highlight== helpers, skipping code spans and fences ──────

export function replaceOutsideCode(content: string, re: RegExp, repl: string): string {
  const lines = content.split("\n");
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    lines[i] = lines[i].replace(
      /(`[^`]*`)|([^`]+)/g,
      (_m, code, text) => (code != null ? code : text.replace(re, repl))
    );
  }
  return lines.join("\n");
}

// Properties are data, not prose: a story's rf-words lists the very words
// that get saved, and "==chemistry==" there no longer matches the chapter's
// word. (Taking marks out still covers them, so old damage goes with the word.)
const FRONTMATTER = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function wrapOutsideCode(content: string, re: RegExp): string {
  const head = FRONTMATTER.exec(content)?.[0] ?? "";
  return head + replaceOutsideCode(content.slice(head.length), re, "==$&==");
}
