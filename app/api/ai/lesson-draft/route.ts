import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { courseStore } from "@/lib/courseStore";
import { canAccessCourse } from "@/lib/access";
import { serverError } from "@/lib/apiErrors";
import { readBody } from "@/lib/validation";
import { userSettings } from "@/lib/userSettings";
import { courseAiInputs } from "@/lib/courseAiInputs";
import { resolveProgramContext } from "@/lib/programContext";
import { resolveAiModel, type ClaudeModelId } from "@/lib/aiModels";
import { PendingDraftSchema, lessonDraftContext, presentParts } from "@/lib/curriculum/lessonDraft";
import { LessonDraftError, generateLessonDraft } from "@/lib/curriculum/generateLesson";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const draftSchema = z.object({
  lessonId: z.string().min(1).max(200),
  notes: z.string().max(20_000).optional(),
  /** Unsaved drafts of earlier lessons from the same run, so this one can build on them. */
  pending: z.array(PendingDraftSchema).max(60).optional(),
});

/**
 * Drafts one lesson's full structured content from the course map, with the caller's own
 * Anthropic key. Saves nothing: the instructor reviews the draft on the Draft Lessons page and saves
 * it through PUT /api/lessons/[id]/structured-draft, which keeps existing parts unless told otherwise.
 * A whole module is drafted by calling this once per lesson, so no request runs past the time limit.
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

    const parsed = await readBody(req, draftSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const input = parsed.data;

    const lesson = await store.getById(input.lessonId);
    if (!lesson?.courseId) return NextResponse.json({ error: "Lesson not found." }, { status: 404 });
    const course = await courseStore.getById(lesson.courseId);
    if (!course) return NextResponse.json({ error: "Course not found." }, { status: 404 });
    if (!canAccessCourse(course, session.user.email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    const settings = await userSettings.get(session.user.email);
    if (!settings.anthropicKey) {
      return NextResponse.json({ error: "No Anthropic API key configured. Add your key in Settings." }, { status: 402 });
    }

    const lessons = await store.getAllByCourse(course.id);
    const { studentLevel, sources, targetAudience } = courseAiInputs(course);
    const ctx = lessonDraftContext(course, lessons, lesson.id, {
      program: resolveProgramContext(course),
      studentLevel,
      audience: targetAudience,
      sources,
      pending: input.pending,
    });

    try {
      const result = await generateLessonDraft(settings.anthropicKey, ctx, {
        notes: input.notes,
        model: resolveAiModel(settings.preferredAiModel, { anthropic: true, gemini: false }, ["anthropic"]) as ClaudeModelId,
      });
      // The parts saving would keep, so the review screen can say so before anything is saved.
      return NextResponse.json({ ...result, lessonId: lesson.id, existingParts: presentParts(lesson.structured) });
    } catch (err) {
      if (err instanceof LessonDraftError) return NextResponse.json({ error: err.message, reason: err.reason }, { status: 422 });
      if (err instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: "Invalid Anthropic API key." }, { status: 402 });
      if (err instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "Anthropic rate limit reached. Try again in a minute." }, { status: 429 });
      throw err;
    }
  } catch (err) {
    return serverError(err, "lesson draft");
  }
}
