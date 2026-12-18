import { describe, expect, it } from "vitest";
import { hasOwnQuestions, lessonOwnQuestions } from "../quizPool";
import { quizCreateSchema } from "@/lib/validation";

describe("lessonOwnQuestions", () => {
  const q = (id: string, explanations = true) => ({
    id, stem: `Stem ${id}`, answerId: "a",
    options: [
      { id: "a", text: "A", explanation: explanations ? "Because A" : "x" },
      { id: "b", text: "B", explanation: "Not B" },
    ],
  });
  const lessons = [
    { id: "l1", structured: { quiz: { perLesson: [q("q1"), q("q2")] } } },
    { id: "l2", structured: {} },
    { id: "l3", structured: { quiz: { perLesson: [q("q1")], spacedReview: [q("r1")] } } },
  ];

  it("pools each lesson's own questions in order, with ids that can't clash", () => {
    const qs = lessonOwnQuestions(lessons);
    expect(qs.map(x => x.id)).toEqual(["l1-q1", "l1-q2", "l3-q1"]);
    expect(qs[0]).toMatchObject({ type: "multiple_choice", correctAnswer: "A", feedback: { right: "Because A", wrong: "B: Not B" } });
  });

  it("leaves out review questions and lessons without questions", () => {
    expect(hasOwnQuestions(lessons[1])).toBe(false);
    expect(JSON.stringify(lessonOwnQuestions(lessons))).not.toContain("r1");
  });

  it("never carries undefined values (Firestore rejects them)", () => {
    expect(JSON.stringify(lessonOwnQuestions(lessons))).toBe(JSON.stringify(JSON.parse(JSON.stringify(lessonOwnQuestions(lessons)))));
    const hasUndefined = (v: unknown): boolean =>
      v === undefined || (!!v && typeof v === "object" && Object.values(v).some(hasUndefined));
    expect(lessonOwnQuestions(lessons).some(hasUndefined)).toBe(false);
  });

  it("keeps feedback through quiz save validation", () => {
    expect(quizCreateSchema.parse({ title: "T", courseId: "c", questions: lessonOwnQuestions(lessons) }).questions[0].feedback).toEqual({ right: "Because A", wrong: "B: Not B" });
  });
});
