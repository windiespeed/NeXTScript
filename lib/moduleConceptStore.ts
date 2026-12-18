import { conceptStore } from "@/lib/conceptStore";
import { planModuleConcept } from "@/lib/moduleConcept";
import type { Course } from "@/types/course";

/**
 * The concept slug for the lesson's module, creating or refreshing the module's concept as needed.
 * Returns null when the lesson is in no module.
 */
export async function ensureModuleConcept(course: Course, lessonId: string): Promise<string | null> {
  const concepts = await conceptStore.getByCourse(course.id);
  const plan = planModuleConcept(course, lessonId, concepts);
  if (plan.kind === "none") return null;
  if (plan.kind === "existing") {
    if (plan.patch) await conceptStore.update(plan.concept.id, plan.patch);
    return plan.concept.slug;
  }
  const created = await conceptStore.create(plan.input, course.teacherId ?? course.userId, course.id);
  return created.slug;
}
