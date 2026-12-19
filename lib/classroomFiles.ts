import type { Lesson } from "@/types/lesson";
import type { SavedProject } from "@/types/project";

/** The responder link of a Form, for students. The edit link would ask them for edit access. */
export function formResponderUrl(fileId: string): string {
  return `https://docs.google.com/forms/d/${fileId}/viewform`;
}

/**
 * The Doc and quiz Form a Classroom push attaches. A structured lesson sends its Student Guide and
 * Lesson Quiz (lesson.generated), falling back to the older Overview Doc and quiz project only where
 * the new file hasn't been made yet. A prose lesson keeps the older files.
 */
export function classroomFilesFor(
  lesson: Pick<Lesson, "structured" | "generated" | "overviewUrl">,
  oldQuiz: Pick<SavedProject, "url"> | undefined,
): { docUrl?: string; docLabel: string; formUrl?: string } {
  const guide = lesson.structured ? lesson.generated?.guide : undefined;
  const quiz = lesson.structured ? lesson.generated?.quiz : undefined;
  return {
    docUrl: guide?.url ?? lesson.overviewUrl,
    docLabel: guide ? "student guide" : "overview doc",
    formUrl: quiz ? formResponderUrl(quiz.fileId) : oldQuiz?.url,
  };
}
