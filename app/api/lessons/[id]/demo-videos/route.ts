import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { courseStore } from "@/lib/courseStore";
import { canAccessLesson } from "@/lib/access";
import { serverError } from "@/lib/apiErrors";
import { readBody } from "@/lib/validation";
import { userSettings } from "@/lib/userSettings";
import { courseAiInputs } from "@/lib/courseAiInputs";
import { resolveAiModel, type ClaudeModelId } from "@/lib/aiModels";
import { updateDemoVideo } from "@/lib/demoVideoStore";
import { DemoDraftError, buildDemoMessage, generateDemoScript } from "@/lib/curriculum/generateDemoScript";
import {
  DemoScriptSchema,
  demoFingerprint,
  demoScriptIssues,
  fallbackDemoScript,
  type CodeBlock,
  type DemoScript,
  type DemoVideo,
} from "@/lib/curriculum/demoVideo";
import type { Lesson } from "@/types/lesson";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const draftSchema = z.object({
  blockId: z.string().min(1).max(64),
  /** Write a plain script from the block, without AI. */
  plain: z.boolean().optional(),
  notes: z.string().max(5_000).optional(),
});

const saveSchema = z.object({
  blockId: z.string().min(1).max(64),
  script: DemoScriptSchema,
});

function codeBlock(lesson: Lesson, blockId: string): CodeBlock | undefined {
  const b = lesson.structured?.blocks?.find(x => x.id === blockId);
  return b?.type === "code" ? b : undefined;
}

/** Saves a script, keeping the Drive file (and its link) from any earlier video of this block. */
async function saveScript(lesson: Lesson, block: CodeBlock, script: DemoScript): Promise<DemoVideo | undefined> {
  return updateDemoVideo(lesson.id, block.id, (current, fresh) => {
    const busy = current?.status === "rendering";
    return {
      ...current,
      script,
      fingerprint: demoFingerprint(block, script, fresh.title),
      // A render already running finishes with the script it was given; its callback sets the status.
      status: busy ? "rendering" : current?.fileId ? "ready" : "draft",
      error: undefined,
      updatedAt: new Date().toISOString(),
    } as DemoVideo;
  });
}

async function loadForUser(id: string) {
  const session = await auth();
  if (!session?.user?.email) return { error: NextResponse.json({ error: "Not authenticated." }, { status: 401 }) };
  const lesson = await store.getById(id);
  if (!lesson) return { error: NextResponse.json({ error: "Lesson not found." }, { status: 404 }) };
  if (!(await canAccessLesson(lesson, session.user.email))) return { error: NextResponse.json({ error: "Forbidden." }, { status: 403 }) };
  return { lesson, email: session.user.email };
}

/** Undefined values are dropped before the record goes to Firestore. */
function clean<T extends object>(o: T): T {
  return JSON.parse(JSON.stringify(o)) as T;
}

/**
 * Drafts the narration for one code block's demo video: with the teacher's Anthropic key, or a plain
 * script from the block itself when they ask for one or have no key. Saves it on the lesson.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const loaded = await loadForUser(id);
    if ("error" in loaded) return loaded.error;
    const { lesson, email } = loaded;
    const parsed = await readBody(req, draftSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const block = codeBlock(lesson, parsed.data.blockId);
    if (!block) return NextResponse.json({ error: "That code block isn't in this lesson anymore." }, { status: 404 });

    const settings = await userSettings.get(email);
    let script: DemoScript;
    let usedAi = false;
    if (parsed.data.plain || !settings.anthropicKey) {
      script = fallbackDemoScript(block);
    } else {
      const course = lesson.courseId ? await courseStore.getById(lesson.courseId) : undefined;
      const message = buildDemoMessage(block, {
        courseTitle: course?.title,
        lessonTitle: lesson.title,
        studentLevel: courseAiInputs(course).studentLevel ?? lesson.studentLevel,
        objectives: lesson.structured?.objectives?.map(o => o.text),
        notes: parsed.data.notes,
      });
      try {
        const result = await generateDemoScript(settings.anthropicKey, block, message, {
          model: resolveAiModel(settings.preferredAiModel, { anthropic: true, gemini: false }, ["anthropic"]) as ClaudeModelId,
        });
        script = result.script;
        usedAi = true;
      } catch (err) {
        if (err instanceof DemoDraftError) return NextResponse.json({ error: err.message, reason: err.reason }, { status: 422 });
        if (err instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: "Invalid Anthropic API key." }, { status: 402 });
        if (err instanceof Anthropic.RateLimitError) return NextResponse.json({ error: "Anthropic rate limit reached. Try again in a minute." }, { status: 429 });
        throw err;
      }
    }
    const demo = await saveScript(lesson, block, clean(script));
    return NextResponse.json({ demo, usedAi, noKey: !settings.anthropicKey });
  } catch (err) {
    return serverError(err, "demo video draft");
  }
}

/** Saves the teacher's edited narration. The code ranges must still cover the block's code. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const loaded = await loadForUser(id);
    if ("error" in loaded) return loaded.error;
    const parsed = await readBody(req, saveSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const block = codeBlock(loaded.lesson, parsed.data.blockId);
    if (!block) return NextResponse.json({ error: "That code block isn't in this lesson anymore." }, { status: 404 });
    const issues = demoScriptIssues(parsed.data.script, block);
    if (issues.length) return NextResponse.json({ error: issues.join(" ") }, { status: 400 });
    const demo = await saveScript(loaded.lesson, block, clean(parsed.data.script));
    return NextResponse.json({ demo });
  } catch (err) {
    return serverError(err, "demo video save");
  }
}
