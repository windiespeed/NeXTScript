import type { Lesson } from "@/types/lesson";
import type { SavedProject } from "@/types/project";

/**
 * A lesson's status comes from its documents, never from a stored flag:
 * - "draft": none of its required documents has been made yet
 * - "in_progress": some, but not all, have been made
 * - "done": every required document has been made
 *
 * The required documents depend on how the lesson is written:
 * - structured lesson: a slide deck, the Student Guide and the Lesson Quiz
 * - prose lesson: a slide deck, the Overview Doc and a quiz
 *
 * A document counts once it exists in Drive. One that is out of date (the lesson changed after it
 * was made) still counts; the lesson page shows that separately.
 */
export type LessonStatus = "draft" | "in_progress" | "done";

export interface RequiredDoc {
  key: "deck" | "guide" | "quiz" | "overview";
  label: string;
  made: boolean;
}

type StatusInput = Pick<Lesson, "id" | "structured" | "generated" | "overviewUrl" | "deck">;

/** True when a project is one of this lesson's (by its single lessonId or a multi-lesson list). */
function linksTo(p: SavedProject, lessonId: string): boolean {
  return p.lessonId === lessonId || !!p.lessonIds?.includes(lessonId);
}

/** The documents this lesson needs, and which of them exist. `projects` may hold other lessons' too. */
export function requiredDocs(lesson: StatusInput, projects: SavedProject[]): RequiredDoc[] {
  const mine = projects.filter(p => linksTo(p, lesson.id));
  const hasDeck =
    mine.some(p => p.type === "deck" && !!p.url && p.status !== "draft" && !p.earlierVersion) ||
    !!lesson.deck?.renders?.length;

  if (lesson.structured) {
    return [
      { key: "deck", label: "Slide deck", made: hasDeck },
      { key: "guide", label: "Student Guide", made: !!lesson.generated?.guide },
      { key: "quiz", label: "Lesson Quiz", made: !!lesson.generated?.quiz },
    ];
  }
  const hasQuiz = mine.some(p => p.type === "form" && p.isQuiz && p.status !== "draft" && !!p.url);
  return [
    { key: "deck", label: "Slide deck", made: hasDeck },
    { key: "overview", label: "Overview Doc", made: !!lesson.overviewUrl },
    { key: "quiz", label: "Quiz", made: hasQuiz },
  ];
}

export function statusFromDocs(docs: RequiredDoc[]): LessonStatus {
  const made = docs.filter(d => d.made).length;
  if (made === 0) return "draft";
  return made === docs.length ? "done" : "in_progress";
}

/** The lesson with `status` and `requiredDocs` worked out from its documents. */
export function withStatus<T extends StatusInput>(lesson: T, projects: SavedProject[]): T & { status: LessonStatus; requiredDocs: RequiredDoc[] } {
  const docs = requiredDocs(lesson, projects);
  return { ...lesson, status: statusFromDocs(docs), requiredDocs: docs };
}

/** "2 of 3 made · missing Lesson Quiz", for a tooltip. */
export function docsSummary(docs: RequiredDoc[] | undefined): string {
  if (!docs?.length) return "";
  const made = docs.filter(d => d.made).length;
  const missing = docs.filter(d => !d.made).map(d => d.label);
  return `${made} of ${docs.length} documents made${missing.length ? ` · missing ${missing.join(", ")}` : ""}`;
}

export const STATUS_LABEL: Record<LessonStatus, string> = {
  draft: "Draft",
  in_progress: "In progress",
  done: "Done",
};
