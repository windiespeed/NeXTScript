import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { exerciseStore } from "@/lib/exerciseStore";
import { courseStore } from "@/lib/courseStore";
import { canAccessCourse } from "@/lib/access";
import type { ExerciseInput, ExerciseConcept } from "@/types/exercise";
import { serverError } from "@/lib/apiErrors";
import { exerciseCreateSchema, readBody } from "@/lib/validation";
import { ensureModuleConcept } from "@/lib/moduleConceptStore";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    const { searchParams } = new URL(req.url);
    const concept = searchParams.get("concept") as ExerciseConcept | null;
    const courseId = searchParams.get("courseId");

    if (courseId) {
      const course = await courseStore.getById(courseId);
      if (!course) return NextResponse.json({ error: "Course not found." }, { status: 404 });
      if (!canAccessCourse(course, session.user.email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
      const exercises = await exerciseStore.getAllByCourse(courseId, concept ?? undefined);
      return NextResponse.json(exercises);
    }

    const exercises = await exerciseStore.getUnassigned(session.user.email);
    return NextResponse.json(exercises);
  } catch (err) {
    return serverError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    const parsed = await readBody(req, exerciseCreateSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const body = parsed.data as ExerciseInput & { courseId: string };
    const course = await courseStore.getById(body.courseId);
    if (!course) return NextResponse.json({ error: "Course not found." }, { status: 404 });
    if (!canAccessCourse(course, session.user.email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    // No concept picked: use the concept of the lesson's module.
    if (!body.concept && body.lessonId) {
      body.concept = (await ensureModuleConcept(course, body.lessonId)) ?? "";
      if (!body.concept) return NextResponse.json({ error: "This lesson isn't in a module yet. Pick a concept, or add the lesson to a module on the Course Map." }, { status: 400 });
    }
    const exercise = await exerciseStore.create(body, session.user.email);
    return NextResponse.json(exercise, { status: 201 });
  } catch (err) {
    return serverError(err);
  }
}
