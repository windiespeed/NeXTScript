import { describe, expect, it } from "vitest";
import { criterionExercises, evidenceColumns, evidenceGrid, isNextboxCriterion } from "../nextboxEvidence";

const exercises = [
  { id: "ex-1", title: "Label the email", lessonId: "L1" },
  { id: "ex-2", title: "Label the password", lessonId: "L1" },
  { id: "ex-3", title: "Other lesson", lessonId: "L2" },
];

describe("isNextboxCriterion", () => {
  it("accepts nextbox and nextbox:<id> on auto criteria only", () => {
    expect(isNextboxCriterion({ check: "auto", checker: "nextbox" })).toBe(true);
    expect(isNextboxCriterion({ check: "auto", checker: "nextbox:ex-1" })).toBe(true);
    expect(isNextboxCriterion({ check: "manual", checker: "nextbox" })).toBe(false);
    expect(isNextboxCriterion({ check: "auto", checker: "w3c-validate" })).toBe(false);
    expect(isNextboxCriterion({ check: "auto", checker: "nextboxes" })).toBe(false);
  });
});

describe("criterionExercises", () => {
  it("counts the lesson's exercises for plain nextbox", () => {
    expect(criterionExercises({ check: "auto", checker: "nextbox" }, "L1", exercises).map(e => e.id)).toEqual(["ex-1", "ex-2"]);
  });
  it("counts one exercise for nextbox:<id>, even from another lesson", () => {
    expect(criterionExercises({ check: "auto", checker: "nextbox:ex-3" }, "L1", exercises).map(e => e.id)).toEqual(["ex-3"]);
  });
});

describe("evidence grid", () => {
  const lessons = [
    {
      id: "L1", title: "Forms", structured: {
        code: "2.1",
        lab: { rubric: [
          { id: "all", text: "NeXTBox practice done", check: "auto" as const, checker: "nextbox" },
          { id: "w3c", text: "Valid HTML", check: "auto" as const, checker: "w3c-validate" },
        ] },
      },
    },
    { id: "L3", title: "Empty", structured: { lab: { rubric: [{ id: "x", text: "Practice", check: "auto" as const, checker: "nextbox" }] } } },
  ];

  it("builds one column per NeXTBox criterion and flags ones with no exercises", () => {
    const cols = evidenceColumns(lessons, exercises);
    expect(cols).toHaveLength(2);
    expect(cols[0]).toMatchObject({ label: "2.1 · Forms", criterionId: "all", exerciseIds: ["ex-1", "ex-2"] });
    expect(cols[0].problem).toBeUndefined();
    expect(cols[1].problem).toMatch(/No NeXTBox exercises/);
  });

  it("is met only when every counted exercise is completed", () => {
    const cols = evidenceColumns(lessons, exercises);
    const grid = evidenceGrid(cols, ["a", "b", "c"], [
      { studentId: "a", exerciseId: "ex-1", status: "completed" },
      { studentId: "a", exerciseId: "ex-2", status: "completed" },
      { studentId: "b", exerciseId: "ex-1", status: "completed" },
    ]);
    expect(grid.a[0]).toBe("met");
    expect(grid.b[0]).toBe("in_progress");
    expect(grid.c[0]).toBe("not_started");
    expect(grid.a[1]).toBe("not_started");
  });
});
