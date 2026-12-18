// NeXTBox results as lab evidence. A lab rubric criterion marked `check: "auto"` can name a NeXTBox
// checker instead of a script:
//   checker "nextbox"              met when every NeXTBox exercise linked to the lesson is completed
//   checker "nextbox:<exerciseId>" met when that one exercise is completed
// Client-safe: no Firestore here, so the progress page and tests can use it directly.

import type { RubricCriterion } from "./schema";

export const NEXTBOX_CHECKER = "nextbox";

export type EvidenceStatus = "met" | "in_progress" | "not_started";

interface ExerciseRef { id: string; title: string; lessonId?: string }
interface ProgressRef { studentId: string; exerciseId: string; status: "completed" | "in_progress" }
interface LessonRef {
  id: string;
  title: string;
  structured?: { code?: string; lab?: { rubric?: RubricCriterion[] } };
}

/** True when the criterion is checked by NeXTBox. */
export function isNextboxCriterion(c: Pick<RubricCriterion, "check" | "checker">): boolean {
  if (c.check !== "auto" || !c.checker) return false;
  const name = c.checker.trim();
  return name === NEXTBOX_CHECKER || name.startsWith(`${NEXTBOX_CHECKER}:`);
}

/** The exercises a NeXTBox criterion counts. An unknown exercise id counts as no exercises. */
export function criterionExercises(
  c: Pick<RubricCriterion, "check" | "checker">,
  lessonId: string,
  exercises: ExerciseRef[],
): ExerciseRef[] {
  if (!isNextboxCriterion(c)) return [];
  const name = c.checker!.trim();
  if (name === NEXTBOX_CHECKER) return exercises.filter(e => e.lessonId === lessonId);
  const id = name.slice(NEXTBOX_CHECKER.length + 1).trim();
  return exercises.filter(e => e.id === id);
}

/** One student's status on a set of exercises: met only when every one is completed. */
export function evidenceStatus(exerciseIds: string[], studentProgress: Map<string, ProgressRef["status"]>): EvidenceStatus {
  if (exerciseIds.length === 0) return "not_started";
  const statuses = exerciseIds.map(id => studentProgress.get(id));
  if (statuses.every(s => s === "completed")) return "met";
  return statuses.some(s => s) ? "in_progress" : "not_started";
}

export interface EvidenceColumn {
  lessonId: string;
  /** e.g. "2.3 · Label every input" */
  label: string;
  criterionId: string;
  criterionText: string;
  exerciseIds: string[];
  /** Set when the criterion counts no exercises, so the teacher can fix it. */
  problem?: string;
}

/** Every NeXTBox criterion in the course's lessons, in the order given. */
export function evidenceColumns(lessons: LessonRef[], exercises: ExerciseRef[]): EvidenceColumn[] {
  const columns: EvidenceColumn[] = [];
  for (const lesson of lessons) {
    for (const c of lesson.structured?.lab?.rubric ?? []) {
      if (!isNextboxCriterion(c)) continue;
      const counted = criterionExercises(c, lesson.id, exercises);
      const code = lesson.structured?.code;
      columns.push({
        lessonId: lesson.id,
        label: code ? `${code} · ${lesson.title}` : lesson.title,
        criterionId: c.id,
        criterionText: c.text,
        exerciseIds: counted.map(e => e.id),
        problem: counted.length ? undefined
          : c.checker!.trim() === NEXTBOX_CHECKER ? "No NeXTBox exercises are linked to this lesson yet."
          : `No exercise in this course has the id in "${c.checker}".`,
      });
    }
  }
  return columns;
}

/** Per student, per column: the status. Keyed `${studentId}` then column index. */
export function evidenceGrid(columns: EvidenceColumn[], studentIds: string[], progress: ProgressRef[]): Record<string, EvidenceStatus[]> {
  const byStudent = new Map<string, Map<string, ProgressRef["status"]>>();
  for (const p of progress) {
    if (!byStudent.has(p.studentId)) byStudent.set(p.studentId, new Map());
    byStudent.get(p.studentId)!.set(p.exerciseId, p.status);
  }
  const grid: Record<string, EvidenceStatus[]> = {};
  for (const s of studentIds) {
    const mine = byStudent.get(s) ?? new Map();
    grid[s] = columns.map(col => evidenceStatus(col.exerciseIds, mine));
  }
  return grid;
}
