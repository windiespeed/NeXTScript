import { NextResponse } from "next/server";
import { courseStore } from "@/lib/courseStore";
import { store } from "@/lib/store";
import { serverError } from "@/lib/apiErrors";
import { scaffoldLevelForModule } from "@/lib/curriculum/courseMap";
import { publicLessons } from "@/lib/publicLessons";

export const dynamic = "force-dynamic";

/**
 * Public endpoint — no auth required.
 * Returns course info, released lessons (with their Student Guide and Lesson Quiz links), and the course map: every module's outcome, evidence,
 * pass rule and support level, its lesson outline (code, title, minutes) and the pace guide's study
 * hours. The map is public on purpose: students should see exactly what each module asks of them.
 * Lesson content stays limited to released lessons.
 * Used by the student view and MCA LMS integration.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const course = await courseStore.getById(id);
    if (!course) return NextResponse.json({ error: "Not found." }, { status: 404 });

    // Fetch all lessons in this course (any collaborator's), return only released ones
    const allLessons = await store.getAllByCourse(id);
    // Released lessons in course order, with their Student Guide and Lesson Quiz. No due dates:
    // courses are self-paced.
    const releasedLessons = publicLessons(course, allLessons);

    const byId = new Map(allLessons.map(l => [l.id, l]));
    const modules = (course.modules ?? []).map((m, i, all) => ({
      code: m.code ?? null,
      title: m.title,
      outcome: m.outcome ?? null,
      requiredEvidence: m.requiredEvidence ?? null,
      threshold: m.threshold ?? null,
      phase: m.phase ?? null,
      support: scaffoldLevelForModule(all, i),
      lessons: m.lessonIds
        .map(lid => byId.get(lid))
        .filter(l => l !== undefined)
        .map(l => ({ id: l.id, code: l.structured?.code ?? null, title: l.title, minutes: l.structured?.minutes ?? null, released: !!l.released })),
    }));

    return NextResponse.json({
      id: course.id,
      title: course.title,
      description: course.description,
      gradeLevel: course.gradeLevel,
      term: course.term,
      subject: course.settings?.subject,
      industry: course.settings?.industry,
      lessons: releasedLessons,
      modules,
      startHere: {
        prerequisites: course.settings?.prerequisites ?? null,
        courseOutcomes: course.settings?.courseOutcomes ?? [],
        retryPolicy: course.settings?.retryPolicy ?? null,
        paceHoursPerWeek: course.settings?.paceHoursPerWeek ?? null,
      },
    });
  } catch (err) {
    return serverError(err);
  }
}
