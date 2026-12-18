import { describe, expect, it } from "vitest";
import { courseMapFingerprint, courseMapHtml, courseMapMarkdown, courseMapOutline, type MapLesson } from "../mapExport";
import type { Course } from "@/types/course";

const lesson = (id: string, code: string, title: string, minutes?: number, summary?: string) =>
  ({ id, title, structured: { code, minutes }, sections: summary ? { lessonOverview: summary } : undefined }) as unknown as MapLesson;

const lessons: Record<string, MapLesson> = {
  a: lesson("a", "1.1", "Tags <and> elements", 120, "What a tag is."),
  b: lesson("b", "1.2", "Links", 60),
  c: lesson("c", "2.1", "Selectors", 180),
};

const course = {
  title: "HTML & CSS",
  description: "Build pages.",
  settings: { paceHoursPerWeek: 3, courseOutcomes: ["Build a page", " "], prerequisites: "None", retryPolicy: "Retry twice" },
  modules: [
    { id: "m1", code: "M01", title: "HTML basics", phase: "Foundations", outcome: "By the end of this module, you can write HTML.", requiredEvidence: "A page", threshold: "All items", scaffold: "high", lessonIds: ["a", "b"] },
    { id: "m2", code: "M02", title: "CSS basics", phase: "Foundations", lessonIds: ["c", "missing"] },
  ],
} as unknown as Course;

describe("courseMapOutline", () => {
  const o = courseMapOutline(course, lessons);
  it("collects modules, lessons, time, support and pace", () => {
    expect(o.courseOutcomes).toEqual(["Build a page"]);
    expect(o.modules.map(m => m.minutes)).toEqual([180, 180]);
    expect(o.modules[1].support).toBe("high");
    expect(o.modules[1].lessons).toHaveLength(1);
    expect(o.modules[0].lessons[0].summary).toBe("What a tag is.");
    expect(o.modules.map(m => m.byWeek)).toEqual([1, 2]);
    expect(o.pace).toBeTruthy();
  });

  it("fingerprint changes when the map changes", () => {
    const f = courseMapFingerprint(o);
    expect(courseMapFingerprint(courseMapOutline(course, lessons))).toBe(f);
    const edited = { ...course, modules: [{ ...course.modules![0], title: "HTML" }, course.modules![1]] } as Course;
    expect(courseMapFingerprint(courseMapOutline(edited, lessons))).not.toBe(f);
  });
});

describe("exports", () => {
  const o = courseMapOutline(course, lessons);
  it("HTML escapes text and shows one phase heading", () => {
    const html = courseMapHtml(o);
    expect(html).toContain("HTML &amp; CSS: Course Map");
    expect(html).toContain("Tags &lt;and&gt; elements");
    expect(html).not.toContain("<and>");
    expect(html.match(/<h2>Foundations<\/h2>/g)).toHaveLength(1);
    expect(html).toContain("What you hand in:");
  });
  it("Markdown lists modules and numbered lessons", () => {
    const md = courseMapMarkdown(o);
    expect(md).toContain("### M01 · HTML basics");
    expect(md).toContain("1. 1.1 Tags <and> elements (2 h)");
    expect(md).toContain("   What a tag is.");
    expect(md).toContain("- **To pass:** All items");
  });
});
