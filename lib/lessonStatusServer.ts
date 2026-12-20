import { projectStore } from "@/lib/projectStore";
import { withStatus } from "@/lib/lessonStatus";
import type { Lesson } from "@/types/lesson";
import type { SavedProject } from "@/types/project";

/**
 * Lessons as the API returns them: each with its status worked out from its documents
 * (lib/lessonStatus.ts). Loads the decks and quizzes of every lesson given in two queries:
 * by lessonId (single-lesson decks and quizzes) and by courseId (multi-lesson quizzes carry
 * only lessonIds and courseId).
 */
export async function withDocStatus(lessons: Lesson[]): Promise<Lesson[]> {
  if (lessons.length === 0) return lessons;
  const courseIds = [...new Set(lessons.map(l => l.courseId).filter((c): c is string => !!c))];
  const [byLesson, byCourse] = await Promise.all([
    projectStore.getAllForLessonIds(lessons.map(l => l.id)),
    projectStore.getAllForCourseIds(courseIds),
  ]);
  const projects = new Map<string, SavedProject>();
  for (const p of [...byLesson, ...byCourse]) projects.set(p.id, p);
  const all = [...projects.values()];
  return lessons.map(l => withStatus(l, all));
}

export async function withDocStatusOne(lesson: Lesson): Promise<Lesson> {
  return (await withDocStatus([lesson]))[0];
}
