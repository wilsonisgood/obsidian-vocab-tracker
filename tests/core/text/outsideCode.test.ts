import { describe, expect, it } from "vitest";
import { replaceOutsideCode, wrapOutsideCode } from "../../../src/core/text/outsideCode";

describe("replaceOutsideCode", () => {
  it("replaces matches outside inline code spans", () => {
    const out = replaceOutsideCode("foo bar foo", /foo/g, "X");
    expect(out).toBe("X bar X");
  });

  it("leaves inline code spans untouched", () => {
    const out = replaceOutsideCode("foo `foo` foo", /foo/g, "X");
    expect(out).toBe("X `foo` X");
  });

  it("leaves fenced code blocks untouched", () => {
    const content = ["foo", "```", "foo", "```", "foo"].join("\n");
    const out = replaceOutsideCode(content, /foo/g, "X");
    expect(out).toBe(["X", "```", "foo", "```", "X"].join("\n"));
  });

  it("treats ~~~ as a fence too", () => {
    const content = ["foo", "~~~", "foo", "~~~", "foo"].join("\n");
    const out = replaceOutsideCode(content, /foo/g, "X");
    expect(out).toBe(["X", "~~~", "foo", "~~~", "X"].join("\n"));
  });
});

describe("wrapOutsideCode", () => {
  it("wraps matches in == highlight == markers", () => {
    expect(wrapOutsideCode("a cat sat", /cat/g)).toBe("a ==cat== sat");
  });

  it("leaves the frontmatter alone", () => {
    const fm = '---\nrf-words:\n  - {w: "cat", pos: "noun"}\n---\n';
    expect(wrapOutsideCode(`${fm}a cat sat`, /cat/g)).toBe(`${fm}a ==cat== sat`);
    const crlf = "---\r\nw: cat\r\n---\r\n";
    expect(wrapOutsideCode(`${crlf}a cat`, /cat/g)).toBe(`${crlf}a ==cat==`);
    expect(wrapOutsideCode("---\n---\ncat", /cat/g)).toBe("---\n---\n==cat==");
  });

  it("doesn't take a rule in the text, or an unclosed ---, for frontmatter", () => {
    expect(wrapOutsideCode("cat\n---\ncat\n---\n", /cat/g)).toBe("==cat==\n---\n==cat==\n---\n");
    expect(wrapOutsideCode("---\ncat", /cat/g)).toBe("---\n==cat==");
  });

  it("taking marks out still cleans the frontmatter", () => {
    expect(replaceOutsideCode("---\nw: ==cat==\n---\n==cat==", /==(cat)==/g, "$1")).toBe("---\nw: cat\n---\ncat");
  });
});
