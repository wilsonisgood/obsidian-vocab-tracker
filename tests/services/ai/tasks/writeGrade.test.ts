import { describe, expect, it } from "vitest";
import { defaultLearnerProfile } from "../../../../src/core/model/settings";
import { defaultTaskRegistry } from "../../../../src/services/ai/tasks/registry";
import { writeGrade, WRITE_GRADE_PROMPT, WRITE_GRADE_SCHEMA } from "../../../../src/services/ai/tasks/writeGrade";

const ctx = { profile: defaultLearnerProfile(), history: [] };
const INPUT = { brief: "題目：寫信給房東\n必用句型：\n- id: present-perfect｜現在完成式", work: "The pipe has leaked for a week." };

describe("write.grade", () => {
  it("is a smart structured task, registered", () => {
    const req = writeGrade.build(INPUT, ctx);
    expect(writeGrade).toMatchObject({ id: "write.grade", tier: "smart" });
    expect(req.tier).toBe("smart");
    expect(req.output).toEqual({ name: "write_grade", schema: WRITE_GRADE_SCHEMA });
    expect(defaultTaskRegistry().get("write.grade")).toBe(writeGrade);
  });

  it("sends the brief and the work, with the neutral writing-task prompt", () => {
    const req = writeGrade.build(INPUT, ctx);
    const user = req.messages[req.messages.length - 1].content;
    expect(user).toContain("〔任務書〕\n題目：寫信給房東");
    expect(user).toContain("- id: present-perfect｜現在完成式");
    expect(user).toContain("〔作品〕\nThe pipe has leaked for a week.");
    expect(req.system.map((b) => b.text).join("\n")).toContain(WRITE_GRADE_PROMPT);
    expect(WRITE_GRADE_PROMPT).toContain("寫作任務");
    expect(WRITE_GRADE_PROMPT).not.toContain("冒險");
  });

  it("asks for topicId on required[] and corrections[]", () => {
    const props = WRITE_GRADE_SCHEMA.properties as Record<string, { items: { required: string[] } }>;
    expect(props.required.items.required).toContain("topicId");
    expect(props.corrections.items.required).toContain("topicId");
  });
});
