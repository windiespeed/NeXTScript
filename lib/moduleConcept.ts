// NeXTBox groups exercises by concept. A course module is one skill or topic, so an exercise linked to
// a lesson gets its module's concept unless the teacher picks another. Each module has one concept,
// found by Concept.moduleId and created the first time an exercise needs it; its label and order
// follow the module, so NeXTBox lists them in course-map order.

import type { Course, CourseModule } from "@/types/course";
import type { Concept } from "@/types/concept";

/** URL-safe slug, e.g. "M02 Forms & Labels" -> "m02-forms-labels". */
export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "module";
}

export function moduleForLesson(course: Pick<Course, "modules">, lessonId: string): { module: CourseModule; index: number } | null {
  const index = (course.modules ?? []).findIndex(m => m.lessonIds.includes(lessonId));
  return index < 0 ? null : { module: course.modules![index], index };
}

export function moduleConceptLabel(m: Pick<CourseModule, "code" | "title">): string {
  return m.code && !m.title.includes(m.code) ? `${m.code} · ${m.title}` : m.title;
}

/** A slug for a new module concept that no other concept in the course uses. Slugs never change once made. */
export function newModuleConceptSlug(m: Pick<CourseModule, "code" | "title">, taken: string[]): string {
  const base = slugify(m.code && !m.title.includes(m.code) ? `${m.code} ${m.title}` : m.title);
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

export type ModuleConceptPlan =
  | { kind: "none" }
  | { kind: "existing"; concept: Concept; patch: Partial<Concept> | null }
  | { kind: "create"; input: { slug: string; label: string; description: string; order: number; moduleId: string } };

/** What to do so the lesson's module has a concept. Pure, so it can be tested without Firestore. */
export function planModuleConcept(course: Pick<Course, "modules">, lessonId: string, concepts: Concept[]): ModuleConceptPlan {
  const found = moduleForLesson(course, lessonId);
  if (!found) return { kind: "none" };
  const { module: m, index } = found;
  const label = moduleConceptLabel(m);
  const description = m.outcome ?? "";
  const existing = concepts.find(c => c.moduleId === m.id);
  if (existing) {
    const patch: Partial<Concept> = {};
    if (existing.label !== label) patch.label = label;
    if (existing.order !== index) patch.order = index;
    if ((existing.description ?? "") !== description) patch.description = description;
    return { kind: "existing", concept: existing, patch: Object.keys(patch).length ? patch : null };
  }
  return {
    kind: "create",
    input: { slug: newModuleConceptSlug(m, concepts.map(c => c.slug)), label, description, order: index, moduleId: m.id },
  };
}
