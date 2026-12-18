import { describe, expect, it } from "vitest";
import { guideFingerprint, lessonToGuideHtml, quizFingerprint } from "../guide";
import { questionsToForm } from "../derive";
import type { StructuredLesson } from "../schema";

const structured: StructuredLesson = {
  code: "2.3",
  minutes: 120,
  prerequisites: "Lesson 2.2",
  objectives: [{ id: "labels", text: "Connect every input to a label" }],
  blocks: [
    { id: "why", type: "concept", title: "Why labels", bullets: ["Screen readers read them"], notes: "SECRET SPEAKER NOTE" },
    { id: "code", type: "code", title: "A labelled input", language: "html", lines: ['<label for="e">Email</label>', "<input id=\"e\">"], pointOut: ["for matches id"], commonTypo: "for and id differ" },
  ],
  progressChecks: [{ id: "click", afterBlock: "code", instruction: "Click the label.", expected: "The cursor moves in.", ifItFails: "Match for and id." }],
  troubleshooting: [{ symptom: "Page reloads", cause: "Form submits", fix: "Nothing to fix.", notActuallyBroken: true }],
  lab: { brief: "Build a form.", minutes: 45, tasks: ["Add a form", { text: "Commit", skill: "git-commit" }], doneWhen: ["It validates"], submitTo: "Classroom", rubric: [{ id: "v", text: "No errors", check: "auto", checker: "w3c-validate" }] },
  quiz: {
    perLesson: [{
      id: "q1", stem: "Which links a label?", answerId: "a",
      options: [
        { id: "a", text: "for/id", explanation: "for points at the input's id." },
        { id: "b", text: "name", explanation: "name is for the server, not the label." },
        { id: "c", text: "class", explanation: "class is for styling." },
      ],
    }],
  },
  selfCheck: ["Why isn't a placeholder a label?"],
  nextLessonTeaser: "Checkboxes and radios.",
  instructorNotes: { facilitation: "SECRET FACILITATION" },
};
const lesson = { title: "Forms & labels", structured };

describe("lessonToGuideHtml", () => {
  const html = lessonToGuideHtml(lesson, { courseTitle: "HTML & CSS", retryPolicy: "Resubmit any time.", nextLessonTitle: "2.4 Controls", quizUrl: "https://docs.google.com/forms/d/x/viewform" });

  it("follows Learn, Practice, Submit, then help, self-check and next", () => {
    const order = ["<h1>2.3 Forms &amp; labels</h1>", "<h2>Learn</h2>", "<h2>Practice</h2>", "<h2>Submit</h2>", "<h2>If something goes wrong</h2>", "<h2>Check your understanding</h2>", "<h2>Next</h2>"];
    const positions = order.map(o => html.indexOf(o));
    expect(positions.every(p => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("puts each progress check right after its block", () => {
    const code = html.indexOf("A labelled input");
    const check = html.indexOf("Check your work:");
    const practice = html.indexOf("<h2>Practice</h2>");
    expect(code).toBeLessThan(check);
    expect(check).toBeLessThan(practice);
  });

  it("escapes code and never shows instructor-only content", () => {
    expect(html).toContain("&lt;label for=&quot;e&quot;&gt;Email&lt;/label&gt;");
    expect(html).not.toContain("SECRET");
  });

  it("includes the lab, submission, rubric, retry rules and quiz link", () => {
    expect(html).toContain("☐ It validates");
    expect(html).toContain("No errors (checked automatically)");
    expect(html).toContain("Resubmit any time.");
    expect(html).toContain("This is expected. Nothing to fix.");
    expect(html).toContain("forms/d/x/viewform");
  });

  it("works for a lesson with almost nothing structured", () => {
    expect(lessonToGuideHtml({ title: "Empty", structured: {} })).toContain("<h1>Empty</h1>");
  });
});

describe("fingerprints", () => {
  it("change when what the output shows changes, and only then", () => {
    const base = guideFingerprint(lesson);
    expect(guideFingerprint({ ...lesson, structured: { ...structured, instructorNotes: { facilitation: "changed" } } })).toBe(base);
    expect(guideFingerprint({ ...lesson, structured: { ...structured, quiz: undefined } })).toBe(base);
    expect(guideFingerprint({ ...lesson, structured: { ...structured, minutes: 90 } })).not.toBe(base);
    expect(guideFingerprint({ ...lesson, title: "Renamed" })).not.toBe(base);

    const q = quizFingerprint(lesson);
    expect(quizFingerprint({ ...lesson, structured: { ...structured, minutes: 90 } })).toBe(q);
    expect(quizFingerprint({ ...lesson, structured: { ...structured, quiz: { perLesson: [] } } })).not.toBe(q);
  });

  it("don't depend on key order", () => {
    const reordered = { structured: { minutes: 120, ...structured }, title: "Forms & labels" };
    expect(guideFingerprint(reordered)).toBe(guideFingerprint(lesson));
  });
});

describe("quiz feedback", () => {
  it("gives the right option's explanation, and names each wrong option with its own", () => {
    const [q] = questionsToForm(structured.quiz!.perLesson!);
    expect(q.feedback?.right).toBe("for points at the input's id.");
    expect(q.feedback?.wrong).toBe("name: name is for the server, not the label.\nclass: class is for styling.");
  });
});
