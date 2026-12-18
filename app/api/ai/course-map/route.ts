import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { courseStore } from "@/lib/courseStore";
import { canAccessCourse } from "@/lib/access";
import { serverError } from "@/lib/apiErrors";
import { readBody } from "@/lib/validation";
import { userSettings } from "@/lib/userSettings";
import { courseAiInputs } from "@/lib/courseAiInputs";
import { resolveProgramContext } from "@/lib/programContext";
import { resolveAiModel, type ClaudeModelId } from "@/lib/aiModels";
import { CourseMapGenerationError, generateCourseMap } from "@/lib/curriculum/generateCourseMap";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const draftSchema = z.object({
  courseId: z.string().min(1).max(200),
  modules: z.number().int().min(1).max(60).optional(),
  lessonsPerModule: z.number().int().min(1).max(7).optional(),
  hoursPerModule: z.number().min(1).max(200).optional(),
  notes: z.string().max(60_000).optional(),
});

/**
 * Drafts a course map for a course, with the caller's own Anthropic key. Saves nothing: the
 * instructor reviews and edits the draft on the Course Map page (/courses/[id]/map) and saves it there.
 */
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

    const parsed = await readBody(req, draftSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const input = parsed.data;

    const course = await courseStore.getById(input.courseId);
    if (!course) return NextResponse.json({ error: "Course not found." }, { status: 404 });
    if (!canAccessCourse(course, session.user.email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    const settings = await userSettings.get(session.user.email);
    if (!settings.anthropicKey) {
      return NextResponse.json({ error: "No Anthropic API key configured. Add your key in Settings." }, { status: 402 });
    }

    // Student Level, Sources and the audience (Grade Level) come from Course Settings only.
    const { studentLevel, sources, targetAudience } = courseAiInputs(course);
    try {
      const result = await generateCourseMap(settings.anthropicKey, {
        courseTitle: course.title,
        program: resolveProgramContext(course),
        studentLevel,
        audience: targetAudience,
        description: course.description,
        sources,
        existingModules: (course.modules ?? []).map(m => ({ code: m.code, title: m.title })),
        modules: input.modules,
        lessonsPerModule: input.lessonsPerModule,
        hoursPerModule: input.hoursPerModule,
        learnerTerm: course.settings?.learnerTerm,
        notes: input.notes,
        model: resolveAiModel(settings.preferredAiModel, { anthropic: true, gemini: false }, ["anthropic"]) as ClaudeModelId,
      });
      return NextResponse.json(result);
    } catch (err) {
      if (err instanceof CourseMapGenerationError) return NextResponse.json({ error: err.message, reason: err.reason }, { status: 422 });
      if (err instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: "Invalid Anthropic API key." }, { status: 402 });
      if (err instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "Anthropic rate limit reached. Try again in a minute." }, { status: 429 });
      throw err;
    }
  } catch (err) {
    return serverError(err, "course map draft");
  }
}
