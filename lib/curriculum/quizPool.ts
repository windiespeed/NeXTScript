/**
 * A quiz built from lessons' own structured questions (no AI), for quizzes that cover one or more
 * lessons. Client-safe.
 */
import type { FormQuestion } from "@/types/form";
import type { StructuredLesson } from "./schema";
import { questionsToForm } from "./derive";

type QuizLesson = { id: string; structured?: StructuredLesson | null };

/** True when the lesson has its own quiz questions. */
export function hasOwnQuestions(lesson: QuizLesson): boolean {
  return !!lesson.structured?.quiz?.perLesson?.length;
}

/**
 * Each lesson's own quiz questions, in lesson order, as Forms questions with each option's
 * explanation as feedback. Ids are prefixed with the lesson id so questions from different
 * lessons never clash, and so adding them twice can be detected.
 */
export function lessonOwnQuestions(lessons: QuizLesson[]): FormQuestion[] {
  return lessons.flatMap(l =>
    questionsToForm(l.structured?.quiz?.perLesson ?? []).map(q => {
      const right = q.feedback?.right;
      const wrong = q.feedback?.wrong;
      // Firestore rejects undefined values, so unset feedback is left out entirely.
      const feedback = right || wrong ? { ...(right ? { right } : {}), ...(wrong ? { wrong } : {}) } : undefined;
      const { feedback: _omit, ...rest } = q;
      void _omit;
      return { ...rest, id: `${l.id}-${q.id}`, ...(feedback ? { feedback } : {}) };
    }),
  );
}
