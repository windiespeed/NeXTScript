import { describe, expect, it } from "vitest";
import { StructuredLessonSchema, type StructuredLesson } from "../schema";
import { derivedSectionText, isDerivedSection, questionsToForm } from "../derive";
import { lessonIssues } from "../issues";
import { getSectionContent } from "@/lib/sections";
import { lessonPatchSchema } from "@/lib/validation";

/** A complete, valid lesson: every self-paced requirement met. */
const lesson: StructuredLesson = {
  code: "2.3",
  minutes: 180,
  objectives: [
    { id: "labels", text: "Connect every input to a visible label" },
    { id: "types", text: "Pick the input type that matches the data" },
    { id: "submit", text: "Explain what happens when a form submits" },
  ],
  blocks: [
    { id: "why-forms", type: "concept", title: "Why forms matter", bullets: ["Forms are how users talk back"] },
    { id: "label-code", type: "code", title: "A labelled input", language: "html", lines: ['<label for="email">Email</label>', '<input id="email" type="email">'], pointOut: ["for matches id"] },
    { id: "label-rule", type: "callout", heading: "Every input gets a label" },
  ],
  progressChecks: [
    { id: "click-test", afterBlock: "label-code", instruction: "Click the label text.", expected: "The cursor jumps into the input.", ifItFails: "Check that for and id match exactly." },
  ],
  troubleshooting: [
    { symptom: "Clicking the label does nothing", cause: "for and id differ", fix: "Make them identical, including case." },
    { symptom: "The page reloads on submit", cause: "No action set", fix: "Nothing to fix.", notActuallyBroken: true },
    { symptom: "Phone field shows arrows", cause: "type=number", fix: "Use type=tel." },
  ],
  lab: {
    brief: "Build an accessible contact form.",
    minutes: 60,
    materials: ["Your portfolio repo"],
    tasks: ["Add contact.html", { text: "Commit and push", skill: "git-commit-push" }],
    doneWhen: ["Every input passes the click test", "The page validates"],
    submitTo: "Repo link in Google Classroom",
    rubric: [
      { id: "valid", text: "Page has no validation errors", check: "auto", checker: "w3c-validate", objectiveRef: "labels" },
      { id: "focus", text: "Focus order is logical", check: "manual" },
    ],
  },
  quiz: {
    perLesson: [1, 2, 3].map(n => ({
      id: `q${n}`,
      stem: `Question ${n}?`,
      options: [
        { id: "a", text: "Right", explanation: "Because." },
        { id: "b", text: "Wrong", explanation: "Because not." },
      ],
      answerId: "a",
      objectiveRef: "labels",
    })),
  },
};

describe("StructuredLessonSchema", () => {
  it("accepts a complete lesson", () => {
    expect(StructuredLessonSchema.safeParse(lesson).success).toBe(true);
  });

  it("rejects a block that would not fit its slide", () => {
    const tooLong = { ...lesson, blocks: [{ id: "x", type: "concept", title: "T", bullets: ["x".repeat(200)] }] };
    expect(StructuredLessonSchema.safeParse(tooLong).success).toBe(false);
  });

  it("is accepted and kept by the lesson save schema", () => {
    const parsed = lessonPatchSchema.safeParse({ structured: lesson });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.structured?.lab?.submitTo).toBe("Repo link in Google Classroom");
  });
});

describe("derived sections", () => {
  it("derives the five replaced sections and nothing else", () => {
    expect(derivedSectionText(lesson, "learningTargets")).toBe(
      "• Connect every input to a visible label\n• Pick the input type that matches the data\n• Explain what happens when a form submits",
    );
    expect(derivedSectionText(lesson, "guidedLab")).toContain("1. Add contact.html\n2. Commit and push");
    expect(derivedSectionText(lesson, "submissionChecklist")).toContain("Submit: Repo link in Google Classroom");
    expect(derivedSectionText(lesson, "checkpoint")).toContain("The page reloads on submit: This is expected.");
    expect(derivedSectionText(lesson, "rubric")).toBe("• Page has no validation errors (checked automatically)\n• Focus order is logical");
    expect(derivedSectionText(lesson, "vocabulary")).toBeNull();
    expect(derivedSectionText(undefined, "learningTargets")).toBeNull();
  });

  it("only derives a section whose source is present", () => {
    expect(isDerivedSection({ objectives: lesson.objectives }, "learningTargets")).toBe(true);
    expect(isDerivedSection({ objectives: lesson.objectives }, "guidedLab")).toBe(false);
    expect(isDerivedSection({ objectives: [] }, "learningTargets")).toBe(false);
  });

  it("getSectionContent prefers structured content over stored prose", () => {
    const stored = { sections: { learningTargets: "old prose", vocabulary: "Form: a thing" }, structured: lesson };
    expect(getSectionContent(stored, "learningTargets")).toContain("Connect every input");
    expect(getSectionContent(stored, "vocabulary")).toBe("Form: a thing");
  });

  it("getSectionContent still reads the legacy rubric field on old lessons", () => {
    expect(getSectionContent({ rubric: "• old rubric" } as never, "rubric")).toBe("• old rubric");
    expect(getSectionContent({ taChecklist: "• older" } as never, "rubric")).toBe("• older");
  });

  it("converts quiz questions for Google Forms", () => {
    const [q] = questionsToForm(lesson.quiz!.perLesson!);
    expect(q).toMatchObject({ type: "multiple_choice", text: "Question 1?", options: ["Right", "Wrong"], correctAnswer: "Right" });
  });
});

describe("lessonIssues", () => {
  it("finds nothing wrong with a complete lesson", () => {
    expect(lessonIssues(lesson)).toEqual([]);
  });

  it("lists what a self-paced lesson is missing", () => {
    const messages = lessonIssues({}).map(i => i.path);
    expect(messages).toEqual(expect.arrayContaining(["objectives", "blocks", "progressChecks", "troubleshooting", "lab", "quiz.perLesson", "minutes"]));
  });

  it("catches broken references", () => {
    const broken: StructuredLesson = {
      ...lesson,
      progressChecks: [{ ...lesson.progressChecks![0], afterBlock: "nowhere" }],
      lab: { ...lesson.lab!, rubric: [{ id: "c", text: "Auto with no checker", check: "auto", objectiveRef: "missing" }] },
    };
    const paths = lessonIssues(broken).map(i => i.path);
    expect(paths).toContain("progressChecks.0.afterBlock");
    expect(paths.filter(p => p === "lab.rubric.0")).toHaveLength(2);
  });
});
