import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { courseStore } from "@/lib/courseStore";
import { canAccessLesson } from "@/lib/access";
import { addFileToFolders, buildQuiz, updateQuiz } from "@/lib/google";
import { ensureCourseFolderId, ensureLessonFolderId } from "@/lib/lessonFolders";
import { quizFingerprint } from "@/lib/curriculum/guide";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Makes a Google Forms quiz from the lesson's own structured questions, with each option's
 * explanation as answer feedback, and publishes it so students can submit it. When the lesson
 * already has a quiz Form, that Form is updated in place, so its Classroom link and its responses
 * stay; a new Form is made only when the old one is gone or can't be reached.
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
  if (!lesson.structured?.quiz?.perLesson?.length) {
    return NextResponse.json({ error: "This lesson has no quiz questions in its structured content yet." }, { status: 400 });
  }

  try {
    const course = lesson.courseId ? await courseStore.getById(lesson.courseId) : undefined;
    // Both prefer the lesson's structured per-lesson questions over quizQuestions.
    const existingId = lesson.generated?.quiz?.fileId;
    const updated = existingId ? await updateQuiz(lesson, existingId, accessToken) : false;
    const formId = updated ? existingId! : await buildQuiz(lesson, accessToken);
    if (!updated) {
      try {
        const courseFolderId = course ? await ensureCourseFolderId(course, accessToken, session.user.email) : undefined;
        const lessonFolderId = await ensureLessonFolderId(lesson, courseFolderId, accessToken);
        await addFileToFolders(formId, [lessonFolderId], accessToken);
      } catch {
        // Non-fatal: the Form still exists at Drive's root.
      }
    }

    const quiz = {
      url: `https://docs.google.com/forms/d/${formId}/edit`,
      fileId: formId,
      fingerprint: quizFingerprint(lesson),
      createdAt: new Date().toISOString(),
    };
    await store.update(id, { generated: { ...lesson.generated, quiz } });
    return NextResponse.json({ quiz, updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Couldn't make the quiz.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
