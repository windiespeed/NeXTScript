import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CourseMapView, { type PublicModule } from "@/components/CourseMapView";

const modules: PublicModule[] = [
  {
    code: "M01", title: "Your first web page", outcome: "By the end of this module, you can build a two-page site.",
    requiredEvidence: "Two linked HTML files", threshold: "Every checklist item met", phase: null, support: "high",
    lessons: [
      { id: "a", code: "1.1", title: "How the web works", minutes: 240, released: true },
      { id: "b", code: "1.2", title: "The skeleton of every page", minutes: 360, released: false },
    ],
  },
  { code: "M02", title: "Styling", outcome: null, requiredEvidence: null, threshold: null, phase: null, support: "medium", lessons: [{ id: "c", code: "2.1", title: "Selectors", minutes: 600, released: false }] },
];

describe("CourseMapView (student view)", () => {
  it("shows outcomes, evidence, pass rules, support, lesson outline and pace", () => {
    const html = renderToStaticMarkup(
      <CourseMapView modules={modules} startHere={{ prerequisites: "None", courseOutcomes: ["Publish a site"], retryPolicy: "Resubmit as often as needed.", paceHoursPerWeek: 10 }} />,
    );
    for (const text of [
      "By the end of this course, you can:", "Publish a site", "Before you start: </span>None",
      "About 20 hours in all. At 10 hours a week, that&#x27;s about 2 weeks",
      "M01", "By the end of this module, you can build a two-page site.", "Two linked HTML files", "Every checklist item met",
      "Full step-by-step instructions", "1.2", "not released yet", "about 10 h", "on pace: done by about week 1", "on pace: done by about week 2",
      "Resubmit as often as needed.",
    ]) expect(html).toContain(text);
  });

  it("renders nothing for a course with no map", () => {
    expect(renderToStaticMarkup(<CourseMapView modules={[]} />)).toBe("");
  });
});
