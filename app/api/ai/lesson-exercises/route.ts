import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { courseStore } from "@/lib/courseStore";
import { exerciseStore } from "@/lib/exerciseStore";
import { canAccessCourse } from "@/lib/access";
import { serverError } from "@/lib/apiErrors";
import { readBody } from "@/lib/validation";
import { userSettings } from "@/lib/userSettings";
import { courseAiInputs } from "@/lib/courseAiInputs";
import { resolveProgramContext } from "@/lib/programContext";
import { resolveAiModel, type ClaudeModelId } from "@/lib/aiModels";
import { lessonDraftContext } from "@/lib/curriculum/lessonDraft";
import {
  ExerciseDraftError,
  buildExerciseMessage,
  canDraftExercises,
  generateExerciseDrafts,
} from "@/lib/curriculum/generateExercises";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({
  lessonId: z.string().min(1).max(200),
  count: z.number().int().min(1).max(4).optional(),
  language: z.enum(["javascript", "python", "html-css"]).optional(),
  notes: z.string().max(5_000).optional(),
});

/**
 * Drafts NeXTBox exercises for one lesson from its objectives, teaching blocks and lab, with the
 * caller's own Anthropic key. Saves nothing: the Lesson page checks each draft in the browser and
 * saves the ones the teacher keeps through POST /api/exercises.
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    const parsed = await readBody(req, bodySchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const input = parsed.data;

    const lesson = await store.getById(input.lessonId);
    if (!lesson?.courseId) return NextResponse.json({ error: "Lesson not found." }, { status: 404 });
    const course = await courseStore.getById(lesson.courseId);
    if (!course) return NextResponse.json({ error: "Course not found." }, { status: 404 });
    if (!canAccessCourse(course, session.user.email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    const language = input.language ?? course.language ?? "html-css";
    if (!canDraftExercises(language)) {
      return NextResponse.json({ error: "NeXTBox can't run this language yet, so there's nothing to draft." }, { status: 400 });
    }
    if (!lesson.structured?.objectives?.length && !lesson.structured?.lab) {
      return NextResponse.json({ error: "Draft this lesson's content first; exercises are written from its objectives and lab." }, { status: 400 });
    }

    const settings = await userSettings.get(session.user.email);
    if (!settings.anthropicKey) {
      return NextResponse.json({ error: "No Anthropic API key configured. Add your key in Settings." }, { status: 402 });
    }

    const [lessons, existing] = await Promise.all([store.getAllByCourse(course.id), exerciseStore.getAllByCourse(course.id)]);
    const { studentLevel, sources, targetAudience } = courseAiInputs(course);
    const ctx = lessonDraftContext(course, lessons, lesson.id, {
      program: resolveProgramContext(course),
      studentLevel,
      audience: targetAudience,
      sources,
    });
    const message = buildExerciseMessage(ctx, lesson.structured, {
      count: input.count ?? 2,
      notes: input.notes,
      existingTitles: existing.filter(e => e.lessonId === lesson.id).map(e => e.title),
    });

    try {
      const result = await generateExerciseDrafts(settings.anthropicKey, language, message, {
        model: resolveAiModel(settings.preferredAiModel, { anthropic: true, gemini: false }, ["anthropic"]) as ClaudeModelId,
      });
      return NextResponse.json({ ...result, language, lessonId: lesson.id });
    } catch (err) {
      if (err instanceof ExerciseDraftError) return NextResponse.json({ error: err.message, reason: err.reason }, { status: 422 });
      if (err instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: "Invalid Anthropic API key." }, { status: 402 });
      if (err instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "Anthropic rate limit reached. Try again in a minute." }, { status: 429 });
      throw err;
    }
  } catch (err) {
    return serverError(err, "exercise draft");
  }
}
