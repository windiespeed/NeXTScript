import { describe, expect, it } from "vitest";
import { checkLessonFile, droppedKeys, placeLessons, planImport, type CheckedLesson } from "../lessonFile";
import formsAndLabels from "@/curriculum/html-css/m02-l01-forms-and-labels";
import type { Course } from "@/types/course";
import type { Lesson } from "@/types/lesson";

const minimal = (code: string, extra: Record<string, unknown> = {}) => ({
  title: `Lesson ${code}`,
  structured: { code, objectives: [{ id: "a", text: "Do a thing" }] },
  ...extra,
});

const checked = (file: string, raw: unknown): CheckedLesson => {
  const r = checkLessonFile(file, raw);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.value;
};

const course = (patch: Partial<Course> = {}): Course =>
  ({
    id: "c1",
    userId: "owner@example.com",
    title: "HTML & CSS",
    lessonIds: ["old"],
    modules: [
      { id: "m1", title: "Week 01: Pages", code: "M01", lessonIds: ["old"] },
      { id: "m2", title: "Week 02: Forms", code: "M02", lessonIds: [] },
    ],
    ...patch,
  }) as Course;

describe("checkLessonFile", () => {
  it("accepts the worked example with nothing left for self-paced use", () => {
    const r = checkLessonFile("forms.ts", formsAndLabels);
    expect(r.ok && r.value.warnings).toEqual([]);
  });

  it("rejects misspelt or retired keys anywhere instead of dropping them", () => {
    const raw = minimal("1.1");
    (raw.structured as Record<string, unknown>).blocks = [
      { id: "b", type: "concept", title: "T", bullets: ["x"], kicker: "old name" },
    ];
    const r = checkLessonFile("f.ts", raw);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors).toEqual(["structured.blocks.0.kicker: not a field of this schema (misspelt or renamed?)"]);
  });

  it("rejects unknown top-level keys", () => {
    const r = checkLessonFile("f.ts", minimal("1.1", { exercises: [] }));
    expect(r.ok).toBe(false);
  });

  it("refuses prose for a section the structured content derives", () => {
    const r = checkLessonFile("f.ts", minimal("1.1", { sections: { learningTargets: "• x", vocabulary: "term: def" } }));
    expect(!r.ok && r.errors.join()).toMatch(/learningTargets.*generated from the structured content/);
  });

  it("refuses an unknown section id but allows custom ones", () => {
    expect(checkLessonFile("f.ts", minimal("1.1", { sections: { vocab: "x" } })).ok).toBe(false);
    expect(checkLessonFile("f.ts", minimal("1.1", { sections: { s_123: "x", warmUp: "y" } })).ok).toBe(true);
  });

  it("requires a lesson code", () => {
    expect(checkLessonFile("f.ts", { title: "T", structured: {} }).ok).toBe(false);
  });

  it("reports schema limits with their path", () => {
    const r = checkLessonFile("f.ts", minimal("1.1", { structured: { code: "1.1", minutes: 1 } }));
    expect(!r.ok && r.errors[0]).toMatch(/^structured\.minutes:/);
  });
});

describe("droppedKeys", () => {
  it("walks objects and arrays", () => {
    expect(droppedKeys({ a: 1, b: [{ c: 1, d: 2 }] }, { a: 1, b: [{ c: 1 }] })).toEqual(["b.0.d"]);
    expect(droppedKeys({ a: undefined }, {})).toEqual([]);
  });
});

describe("planImport", () => {
  it("creates new lessons with blank prose fields and finds the module by code or title", () => {
    const plan = planImport(course(), [], [
      checked("a.ts", minimal("2.1", { module: "M02" })),
      checked("b.ts", minimal("2.2", { module: "Week 02: Forms" })),
    ]);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.lessons.map(l => [l.code, l.existingId, l.moduleId])).toEqual([["2.1", undefined, "m2"], ["2.2", undefined, "m2"]]);
    expect(plan.lessons[0].fields).toMatchObject({ courseId: "c1", sections: {}, vocabulary: "", title: "Lesson 2.1" });
    expect(plan.lessons[0].fields).not.toHaveProperty("module");
  });

  it("updates the lesson with the same code and keeps prose sections the file doesn't mention", () => {
    const existing = { id: "L1", title: "Old", structured: { code: "2.1" }, sections: { s_custom: "keep", warmUp: "old" } } as unknown as Lesson;
    const plan = planImport(course(), [existing], [checked("a.ts", minimal("2.1", { sections: { warmUp: "new" } }))]);
    expect(plan.ok && plan.lessons[0].existingId).toBe("L1");
    expect(plan.ok && plan.lessons[0].fields.sections).toEqual({ s_custom: "keep", warmUp: "new" });
    expect(plan.ok && plan.lessons[0].fields).not.toHaveProperty("courseId");
  });

  it("fails as a whole on a duplicate code, an ambiguous match or an unknown module", () => {
    const twins = [{ id: "x", structured: { code: "3.1" } }, { id: "y", structured: { code: "3.1" } }] as Lesson[];
    const plan = planImport(course(), twins, [
      checked("a.ts", minimal("2.1")),
      checked("b.ts", minimal("2.1")),
      checked("c.ts", minimal("3.1")),
      checked("d.ts", minimal("4.1", { module: "M09" })),
    ]);
    expect(plan.ok).toBe(false);
    const errors = !plan.ok ? plan.errors.join("\n") : "";
    expect(errors).toMatch(/b\.ts: lesson code "2\.1" is also used by a\.ts/);
    expect(errors).toMatch(/c\.ts: 2 lessons in this course already have code "3\.1"/);
    expect(errors).toMatch(/d\.ts: no module with code or title "M09"/);
  });

  it("produces a body the app's own create schema keeps in full", () => {
    const plan = planImport(course(), [], [checked("forms.ts", formsAndLabels)]);
    expect(plan.ok).toBe(true);
  });
});

describe("placeLessons", () => {
  it("appends new lessons and moves a lesson into its named module", () => {
    const out = placeLessons(course(), [
      { lessonId: "new", moduleId: "m2" },
      { lessonId: "old", moduleId: "m2" },
      { lessonId: "loose" },
    ]);
    expect(out.lessonIds).toEqual(["old", "new", "loose"]);
    expect(out.modules?.map(m => m.lessonIds)).toEqual([[], ["new", "old"]]);
  });

  it("leaves a lesson already in place where it is", () => {
    const c = course({ lessonIds: ["a", "b"], modules: [{ id: "m2", title: "W2", lessonIds: ["a", "b"] }] });
    expect(placeLessons(c, [{ lessonId: "a", moduleId: "m2" }])).toEqual({ lessonIds: ["a", "b"], modules: [{ id: "m2", title: "W2", lessonIds: ["a", "b"] }] });
  });
});
