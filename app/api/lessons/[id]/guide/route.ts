import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { courseStore } from "@/lib/courseStore";
import { canAccessLesson } from "@/lib/access";
import { moveFileToFolder, upsertHtmlAsGoogleDoc } from "@/lib/google";
import { ensureCourseFolderId, ensureLessonFolderId } from "@/lib/lessonFolders";
import { guideFingerprint, lessonToGuideHtml } from "@/lib/curriculum/guide";
import type { Course } from "@/types/course";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The title of the lesson after `lessonId` in course order (modules first, then the course list). */
function nextLessonId(course: Course | undefined, lessonId: string): string | undefined {
  if (!course) return undefined;
  const fromModules = (course.modules ?? []).flatMap(m => m.lessonIds);
  const order = fromModules.includes(lessonId) ? fromModules : course.lessonIds ?? [];
  const i = order.indexOf(lessonId);
  return i >= 0 ? order[i + 1] : undefined;
}

/**
 * Makes or updates the lesson's student guide: a Google Doc built from its structured content.
 * Updating writes into the same Doc, so a link already shared with students keeps working.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  if ((session as { error?: string }).error === "RefreshAccessTokenError") {
    return NextResponse.json({ error: "Your Google session has expired. Please sign out and sign in again." }, { status: 401 });
  }
  const accessToken = (session as { accessToken?: string }).accessToken;
  if (!accessToken) return NextResponse.json({ error: "No Google access token. Please sign out and sign in again." }, { status: 401 });

  const lesson = await store.getById(id);
  if (!lesson) return NextResponse.json({ error: "Lesson not found." }, { status: 404 });
  if (!(await canAccessLesson(lesson, session.user.email))) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  const s = lesson.structured;
  if (!s?.blocks?.length && !s?.lab) {
    return NextResponse.json({ error: "This lesson has no teaching blocks or lab yet, so there's nothing to put in a guide." }, { status: 400 });
  }

  try {
    const course = lesson.courseId ? await courseStore.getById(lesson.courseId) : undefined;
    const nextId = nextLessonId(course, lesson.id);
    const next = nextId ? await store.getById(nextId) : undefined;
    const quizFileId = lesson.generated?.quiz?.fileId;

    const html = lessonToGuideHtml(lesson, {
      courseTitle: course?.title,
      retryPolicy: course?.settings?.retryPolicy,
      nextLessonTitle: next ? (next.structured?.code ? `${next.structured.code} ${next.title}` : next.title) : undefined,
      quizUrl: quizFileId ? `https://docs.google.com/forms/d/${quizFileId}/viewform` : undefined,
    });
    const name = `Student Guide: ${s.code ? `${s.code} ` : ""}${lesson.title}`;
    const doc = await upsertHtmlAsGoogleDoc(name, html, accessToken, lesson.generated?.guide?.fileId);

    if (!doc.replaced) {
      try {
        const courseFolderId = course ? await ensureCourseFolderId(course, accessToken, session.user.email) : undefined;
        const lessonFolderId = await ensureLessonFolderId(lesson, courseFolderId, accessToken);
        await moveFileToFolder(doc.id, lessonFolderId, accessToken);
      } catch {
        // Non-fatal: the Doc still exists at Drive's root.
      }
    }

    const guide = {
      url: `https://docs.google.com/document/d/${doc.id}/edit`,
      fileId: doc.id,
      fingerprint: guideFingerprint(lesson),
      createdAt: new Date().toISOString(),
    };
    await store.update(id, { generated: { ...lesson.generated, guide } });
    return NextResponse.json({ guide, replaced: doc.replaced });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Couldn't make the student guide.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
