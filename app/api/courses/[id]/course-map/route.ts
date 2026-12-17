import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { courseStore } from "@/lib/courseStore";
import { canAccessCourse } from "@/lib/access";
import { getDb } from "@/lib/firebase";
import { mergeDoc } from "@/lib/firestoreTx";
import { serverError } from "@/lib/apiErrors";
import { readBody } from "@/lib/validation";
import { CourseMapSchema, lessonStub, overlayMap, toStoredModule } from "@/lib/curriculum/courseMap";
import type { Course, CourseModule } from "@/types/course";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const applySchema = z.object({ map: CourseMapSchema });

/**
 * Applies a course map in one step, without the Course Map page's review (for scripts and imports).
 * The map is laid over the course's modules with overlayMap(): modules are matched by code, a
 * matched module keeps its lessons, and lessons are created only for modules that have none. So
 * applying the same map twice adds nothing the second time. Existing lessons are never changed.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    const email = session.user.email;

    const { id } = await params;
    const course = await courseStore.getById(id);
    if (!course) return NextResponse.json({ error: "Course not found." }, { status: 404 });
    if (!canAccessCourse(course, email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    const parsed = await readBody(req, applySchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { map } = parsed.data;

    // Lessons first, in map order, so the modules can list their ids.
    const laid = overlayMap(course.modules ?? [], map);
    const created = new Map<string, string[]>();
    for (const m of laid) {
      const ids: string[] = [];
      for (const l of m.plannedLessons ?? []) ids.push((await store.create(lessonStub(l, id), email)).id);
      if (ids.length) created.set(m.id, ids);
    }
    const newLessonIds = [...created.values()].flat();

    // One transaction for the course. Modules edited meanwhile keep their current lessons.
    const updated = await mergeDoc<Course>(getDb().collection("courses").doc(id), existing => {
      const current = new Map((existing.modules ?? []).map(m => [m.id, m]));
      const modules: CourseModule[] = laid.map(m => {
        const lessonIds = [...(current.get(m.id)?.lessonIds ?? m.lessonIds), ...(created.get(m.id) ?? [])];
        return toStoredModule({ ...current.get(m.id), ...m, lessonIds });
      });
      const placed = new Set(modules.map(m => m.id));
      return {
        ...existing,
        lessonIds: [...(existing.lessonIds ?? []), ...newLessonIds.filter(l => !(existing.lessonIds ?? []).includes(l))],
        modules: [...modules, ...(existing.modules ?? []).filter(m => !placed.has(m.id))],
        settings: { ...existing.settings, prerequisites: map.prerequisites, courseOutcomes: map.courseOutcomes },
        updatedAt: new Date().toISOString(),
      };
    });

    const modulesAdded = laid.filter(m => !(course.modules ?? []).some(e => e.id === m.id)).length;
    return NextResponse.json({ course: updated, modulesAdded, lessonsAdded: newLessonIds.length }, { status: 201 });
  } catch (err) {
    return serverError(err, "course map apply");
  }
}
