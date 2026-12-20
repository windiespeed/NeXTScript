import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { courseStore } from "@/lib/courseStore";
import { canAccessLesson } from "@/lib/access";
import { serverError } from "@/lib/apiErrors";
import { readBody } from "@/lib/validation";
import { ensureCourseFolderId, ensureLessonFolderId } from "@/lib/lessonFolders";
import { updateDemoVideo } from "@/lib/demoVideoStore";
import { sendRenderJob, videoWorkerConfigured } from "@/lib/videoWorker";
import { RENDER_TIMEOUT_MS, demoFingerprint, demoScriptIssues, toRenderSpec, type DemoVideo } from "@/lib/curriculum/demoVideo";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ blockId: z.string().min(1).max(64) });

/** The Drive file id in a drive.google.com/file/d/<id>/... link. */
function fileIdOf(url?: string): string | undefined {
  return url?.match(/\/file\/d\/([A-Za-z0-9_-]+)/)?.[1];
}

/**
 * Starts making one code block's demo video from its saved narration. The worker records it and
 * uploads the MP4 and thumbnail to the lesson's Drive folder with this teacher's Google access, then
 * calls /api/video-worker/callback. Re-making writes into the same Drive files.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    if ((session as { error?: string }).error === "RefreshAccessTokenError") {
      return NextResponse.json({ error: "Your Google session has expired. Please sign out and sign in again." }, { status: 401 });
    }
    const accessToken = (session as { accessToken?: string }).accessToken;
    if (!accessToken) return NextResponse.json({ error: "No Google access token. Please sign out and sign in again." }, { status: 401 });
    if (!videoWorkerConfigured()) {
      return NextResponse.json({ error: "Demo videos aren't set up on this server yet (VIDEO_WORKER_URL and VIDEO_WORKER_SECRET)." }, { status: 503 });
    }

    const lesson = await store.getById(id);
    if (!lesson) return NextResponse.json({ error: "Lesson not found." }, { status: 404 });
    if (!(await canAccessLesson(lesson, session.user.email))) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    const parsed = await readBody(req, bodySchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const blockId = parsed.data.blockId;
    const block = lesson.structured?.blocks?.find(b => b.id === blockId);
    if (block?.type !== "code") return NextResponse.json({ error: "That code block isn't in this lesson anymore." }, { status: 404 });
    const demo = lesson.demoVideos?.[blockId];
    if (!demo) return NextResponse.json({ error: "Draft the narration first." }, { status: 400 });
    const issues = demoScriptIssues(demo.script, block);
    if (issues.length) {
      return NextResponse.json({ error: `The code changed since the narration was written. Draft the narration again. (${issues[0]})` }, { status: 409 });
    }
    if (demo.status === "rendering" && demo.startedAt && Date.now() - Date.parse(demo.startedAt) < RENDER_TIMEOUT_MS) {
      return NextResponse.json({ error: "This video is already being made." }, { status: 409 });
    }

    const course = lesson.courseId ? await courseStore.getById(lesson.courseId) : undefined;
    let folderId: string | undefined;
    try {
      const courseFolderId = course ? await ensureCourseFolderId(course, accessToken, session.user.email) : undefined;
      folderId = await ensureLessonFolderId(lesson, courseFolderId, accessToken);
    } catch {
      // Non-fatal: the video lands at the teacher's Drive root instead.
    }

    const jobId = randomUUID();
    const startedAt = new Date().toISOString();
    const fingerprint = demoFingerprint(block, demo.script, lesson.title);
    const saved = await updateDemoVideo(lesson.id, blockId, current => current ? ({
      ...current,
      status: "rendering",
      jobId,
      startedAt,
      // What this render is made from; the callback stores it as renderedFingerprint.
      renderingFingerprint: fingerprint,
      error: undefined,
      updatedAt: startedAt,
    } as DemoVideo) : null);

    const origin = process.env.VIDEO_WORKER_CALLBACK_ORIGIN || new URL(req.url).origin;
    const code = lesson.structured?.code;
    try {
      await sendRenderJob({
        job: { id: jobId, lessonId: lesson.id, blockId },
        spec: toRenderSpec(block, demo.script, { lessonTitle: lesson.title, lessonCode: code, courseTitle: course?.title }),
        drive: {
          accessToken,
          folderId,
          videoFileId: demo.fileId,
          thumbnailFileId: fileIdOf(demo.thumbnailUrl),
          name: `Demo: ${code ? `${code} ` : ""}${block.title}`,
        },
        callback: { url: `${origin}/api/video-worker/callback` },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't reach the video worker.";
      await updateDemoVideo(lesson.id, blockId, current => current?.jobId === jobId
        ? ({ ...current, status: "failed", error: message, updatedAt: new Date().toISOString() } as DemoVideo)
        : null);
      return NextResponse.json({ error: `Couldn't start the video: ${message}` }, { status: 502 });
    }
    return NextResponse.json({ demo: JSON.parse(JSON.stringify(saved ?? null)) }, { status: 202 });
  } catch (err) {
    return serverError(err, "demo video render");
  }
}
