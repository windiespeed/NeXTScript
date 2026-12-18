import { describe, expect, it } from "vitest";
import { newModuleConceptSlug, planModuleConcept, slugify } from "../moduleConcept";
import type { Concept } from "@/types/concept";

const course = {
  modules: [
    { id: "m1", title: "Page structure", code: "M01", lessonIds: ["l1", "l2"] },
    { id: "m2", title: "M02: Forms and labels", code: "M02", outcome: "Build an accessible form", lessonIds: ["l3"] },
  ],
};

const concept = (over: Partial<Concept>): Concept => ({
  id: "c", teacherId: "t", courseId: "course", slug: "x", label: "x", description: "", order: 0,
  createdAt: "", updatedAt: "", ...over,
});

describe("module concepts", () => {
  it("slugifies codes and titles", () => {
    expect(slugify("M02 Forms & Labels!")).toBe("m02-forms-labels");
    expect(newModuleConceptSlug({ code: "M01", title: "Page structure" }, ["m01-page-structure"])).toBe("m01-page-structure-2");
  });

  it("creates a concept for a lesson's module, ordered like the module", () => {
    const plan = planModuleConcept(course, "l3", []);
    expect(plan).toEqual({
      kind: "create",
      input: { slug: "m02-forms-and-labels", label: "M02: Forms and labels", description: "Build an accessible form", order: 1, moduleId: "m2" },
    });
  });

  it("reuses the module's concept and keeps its label and order in step, never its slug", () => {
    const existing = concept({ id: "c1", slug: "old-slug", label: "Old name", order: 5, moduleId: "m1" });
    const plan = planModuleConcept(course, "l2", [existing]);
    expect(plan).toEqual({ kind: "existing", concept: existing, patch: { label: "M01 · Page structure", order: 0 } });
  });

  it("does nothing for a lesson in no module", () => {
    expect(planModuleConcept(course, "nope", [])).toEqual({ kind: "none" });
  });
});
