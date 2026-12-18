import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { courseStore } from "@/lib/courseStore";
import { canAccessCourse } from "@/lib/access";
import { moveFileToFolder, upsertHtmlAsGoogleDoc } from "@/lib/google";
import { ensureCourseFolderId } from "@/lib/lessonFolders";
import { courseMapFingerprint, courseMapHtml, courseMapOutline } from "@/lib/curriculum/mapExport";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Makes or updates the course map outline as a Google Doc in the course's Drive folder, built from
 * the saved map. Updating writes into the same Doc, so a link already shared keeps working.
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

  const course = await courseStore.getById(id);
  if (!course) return NextResponse.json({ error: "Course not found." }, { status: 404 });
  if (!canAccessCourse(course, session.user.email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  if (!course.modules?.length) return NextResponse.json({ error: "This course has no modules yet, so there's no map to export." }, { status: 400 });

  try {
    const lessons = await store.getAllByCourse(id);
    const outline = courseMapOutline(course, Object.fromEntries(lessons.map(l => [l.id, l])));
    const doc = await upsertHtmlAsGoogleDoc(`Course Map: ${course.title}`, courseMapHtml(outline), accessToken, course.generated?.courseMap?.fileId);

    if (!doc.replaced) {
      try {
        await moveFileToFolder(doc.id, await ensureCourseFolderId(course, accessToken, session.user.email), accessToken);
      } catch {
        // Non-fatal: the Doc still exists at Drive's root.
      }
    }

    const courseMap = {
      url: `https://docs.google.com/document/d/${doc.id}/edit`,
      fileId: doc.id,
      fingerprint: courseMapFingerprint(outline),
      createdAt: new Date().toISOString(),
    };
    // Re-read: ensureCourseFolderId may have just stored the course's folder.
    const fresh = await courseStore.getById(id);
    await courseStore.update(id, { generated: { ...fresh?.generated, courseMap } });
    return NextResponse.json({ courseMap, replaced: doc.replaced });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Couldn't make the course map Doc.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
