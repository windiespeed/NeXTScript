import type { Course } from "@/types/course";
import type { Lesson } from "@/types/lesson";

/** A released lesson as the public student view shows it. No dates: courses are self-paced. */
export interface PublicLesson {
  id: string;
  code: string | null;
  title: string;
  subtitle?: string;
  topics?: string;
  tag?: string;
  minutes: number | null;
  /** The Student Guide Doc. Opens for students it's shared with (a Classroom push shares it). */
  guideUrl: string | null;
  /** The Lesson Quiz's responder link (never the edit link). */
  quizUrl: string | null;
  folderUrl?: string;
}

/** Each lesson's place in the course: modules in order, their lessons in order, then the rest. */
function lessonOrder(course: Pick<Course, "modules" | "lessonIds">): Map<string, number> {
  const at = new Map<string, number>();
  const add = (id: string) => { if (!at.has(id)) at.set(id, at.size); };
  (course.modules ?? []).forEach(m => m.lessonIds.forEach(add));
  (course.lessonIds ?? []).forEach(add);
  return at;
}

/** The course's released lessons, in course order, with links to what students use. */
export function publicLessons(course: Pick<Course, "modules" | "lessonIds">, lessons: Lesson[]): PublicLesson[] {
  const at = lessonOrder(course);
  const pos = (l: Lesson) => at.get(l.id) ?? Number.MAX_SAFE_INTEGER;
  return lessons
    .filter(l => l.released)
    .sort((a, b) => pos(a) - pos(b) || a.title.localeCompare(b.title))
    .map(l => ({
      id: l.id,
      code: l.structured?.code ?? null,
      title: l.title,
      subtitle: l.subtitle || undefined,
      topics: l.topics || undefined,
      tag: l.tag || undefined,
      minutes: l.structured?.minutes ?? null,
      guideUrl: l.structured ? l.generated?.guide?.url ?? null : null,
      quizUrl: l.structured && l.generated?.quiz ? `https://docs.google.com/forms/d/${l.generated.quiz.fileId}/viewform` : null,
      folderUrl: l.folderUrl || undefined,
    }));
}
