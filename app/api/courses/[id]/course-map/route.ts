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
import { CourseMapSchema, lessonStub, moduleFromMap } from "@/lib/curriculum/courseMap";
import type { Course, CourseModule } from "@/types/course";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const applySchema = z.object({ map: CourseMapSchema });

/**
 * Applies a reviewed course map: creates a draft lesson for each map lesson and appends the map's
 * modules to the course, in order. Existing modules and lessons are never changed or removed. The
 * map's prerequisites and outcomes go to the course settings for the Start Here page.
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
    const newModules: CourseModule[] = [];
    const newLessonIds: string[] = [];
    for (const m of map.modules) {
      const ids: string[] = [];
      for (const l of m.lessons) {
        const lesson = await store.create(lessonStub(l, id), email);
        ids.push(lesson.id);
      }
      newLessonIds.push(...ids);
      newModules.push(moduleFromMap(m, ids));
    }

    // One transaction for the course, so a concurrent edit to its modules isn't lost.
    const updated = await mergeDoc<Course>(getDb().collection("courses").doc(id), existing => ({
      ...existing,
      lessonIds: [...(existing.lessonIds ?? []), ...newLessonIds.filter(l => !(existing.lessonIds ?? []).includes(l))],
      modules: [...(existing.modules ?? []), ...newModules],
      settings: { ...existing.settings, prerequisites: map.prerequisites, courseOutcomes: map.courseOutcomes },
      updatedAt: new Date().toISOString(),
    }));

    return NextResponse.json({ course: updated, modulesAdded: newModules.length, lessonsAdded: newLessonIds.length }, { status: 201 });
  } catch (err) {
    return serverError(err, "course map apply");
  }
}
