/**
 * What a structured lesson still needs before a student can do it alone.
 *
 * The schema checks shape and size. These are the rules it can't express: references that must
 * point at something real, and the minimum a self-paced lesson needs. Every lesson is written to be
 * completed self-paced, so these apply to every lesson.
 */
import type { StructuredLesson } from "./schema";

export interface LessonIssue {
  /** Where the problem is, e.g. "progressChecks.0.afterBlock". */
  path: string;
  message: string;
}

export function lessonIssues(s: StructuredLesson): LessonIssue[] {
  const issues: LessonIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  const objectives = s.objectives ?? [];
  const blocks = s.blocks ?? [];
  const objectiveIds = new Set(objectives.map(o => o.id));
  const blockIds = new Set(blocks.map(b => b.id));

  dupes(objectives.map(o => o.id)).forEach(id => add("objectives", `Two objectives share the id "${id}".`));
  dupes(blocks.map(b => b.id)).forEach(id => add("blocks", `Two blocks share the id "${id}".`));

  // ── What every self-paced lesson needs ──
  if (objectives.length < 3) add("objectives", "Add at least 3 objectives.");
  if (blocks.length < 3) add("blocks", "Add at least 3 teaching blocks.");
  if (!s.progressChecks?.length) add("progressChecks", "Add at least 1 progress check, so students can test their own work.");
  if ((s.troubleshooting?.length ?? 0) < 3) add("troubleshooting", "Add at least 3 troubleshooting entries.");
  if (!s.lab) add("lab", "Add a lab.");
  if ((s.quiz?.perLesson?.length ?? 0) < 3) add("quiz.perLesson", "Add at least 3 quiz questions on this lesson.");
  if (!s.minutes) add("minutes", "Add the lesson's estimated time.");

  // ── References ──
  s.progressChecks?.forEach((c, i) => {
    if (!blockIds.has(c.afterBlock)) add(`progressChecks.${i}.afterBlock`, `Progress check "${c.id}" follows block "${c.afterBlock}", which doesn't exist.`);
  });

  const questions = [...(s.quiz?.perLesson ?? []), ...(s.quiz?.spacedReview ?? [])];
  const spaced = new Set((s.quiz?.spacedReview ?? []).map(q => q.id));
  questions.forEach(q => {
    if (!q.options.some(o => o.id === q.answerId)) add(`quiz.${q.id}`, `Question "${q.id}" has no option with the answer id "${q.answerId}".`);
    // Spaced-review questions cover the previous lesson, so their objectives live there.
    if (q.objectiveRef && !spaced.has(q.id) && !objectiveIds.has(q.objectiveRef)) {
      add(`quiz.${q.id}`, `Question "${q.id}" points at objective "${q.objectiveRef}", which doesn't exist.`);
    }
  });

  s.lab?.rubric?.forEach((c, i) => {
    if (c.check === "auto" && !c.checker) add(`lab.rubric.${i}`, `Criterion "${c.id}" is checked automatically but names no checker.`);
    if (c.objectiveRef && !objectiveIds.has(c.objectiveRef)) add(`lab.rubric.${i}`, `Criterion "${c.id}" points at objective "${c.objectiveRef}", which doesn't exist.`);
  });

  blocks.forEach((b, i) => {
    if (b.type === "table") {
      b.rows.forEach((row, r) => {
        if (row.length !== b.columns.length) add(`blocks.${i}.rows.${r}`, `Each row of "${b.title}" needs ${b.columns.length} cells.`);
      });
    }
  });

  return issues;
}

function dupes(ids: string[]): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  ids.forEach(id => (seen.has(id) ? out.add(id) : seen.add(id)));
  return [...out];
}
