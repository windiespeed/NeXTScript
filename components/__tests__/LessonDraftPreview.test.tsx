import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import LessonDraftPreview from "../LessonDraftPreview";
import type { StructuredLesson } from "@/lib/curriculum/schema";

const lesson: StructuredLesson = {
  objectives: [{ id: "labels", text: "Connect every input to a label" }],
  blocks: [
    { id: "code", type: "code", title: "A labelled input", language: "html", lines: ["<label>"], pointOut: ["for matches id"] },
    { id: "rule", type: "callout", heading: "Every input gets a label" },
  ],
  progressChecks: [{ id: "click", afterBlock: "code", instruction: "Click the label.", expected: "Focus moves.", ifItFails: "Match for and id." }],
  lab: { brief: "Build a form.", minutes: 30, tasks: [{ text: "Commit.", skill: "git-commit" }], doneWhen: ["It works"], rubric: [{ id: "r", text: "Labels", check: "manual" }] },
  quiz: { perLesson: [{ id: "q1", stem: "Which?", options: [{ id: "a", text: "Right", explanation: "Yes because." }, { id: "b", text: "Wrong", explanation: "No because." }], answerId: "a" }] },
};

describe("LessonDraftPreview", () => {
  it("shows progress checks under their block, the rubric and every option's explanation", () => {
    const html = renderToStaticMarkup(<LessonDraftPreview lesson={lesson} keptParts={["objectives"]} />);
    expect(html).toContain("Progress check:");
    expect(html.indexOf("Click the label.")).toBeGreaterThan(html.indexOf("A labelled input"));
    expect(html).toContain("No because.");
    expect(html).toContain("[git-commit]");
    expect(html).toContain("already on the lesson: kept");
  });
});
