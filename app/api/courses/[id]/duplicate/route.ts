import { NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { auth } from "@/lib/auth";
import { getDb } from "@/lib/firebase";
import { courseStore } from "@/lib/courseStore";
import { store } from "@/lib/store";
import { projectStore } from "@/lib/projectStore";
import { conceptStore } from "@/lib/conceptStore";
import { exerciseStore } from "@/lib/exerciseStore";
import { canAccessCourse } from "@/lib/access";
import { uniqueJoinCode } from "@/lib/joinCode";
import { serverError } from "@/lib/apiErrors";
import { buildCourseCopy, driveIdsIn, recordIdsIn, type CourseBundle } from "@/lib/courseCopy";
import { CourseDriveCopier } from "@/lib/courseCopyDrive";
import type { SavedProject } from "@/types/project";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const folderIdOf = (url?: string) => url?.match(/\/folders\/([A-Za-z0-9_-]+)/)?.[1];

/** Drive links worth copying. Course settings (the shared Slides template, default sources) and a
 * lesson's reference sources point at material the course uses, not documents it owns. */
function linkedDriveIds(b: CourseBundle): Set<string> {
  const found = new Set<string>();
  const { settings: _settings, ...course } = b.course;
  driveIdsIn(course, found);
  for (const l of b.lessons) {
    const { sources: _sources, ...rest } = l;
    driveIdsIn(rest, found);
  }
  for (const p of b.projects) driveIdsIn(p, found);
  return found;
}

/**
 * Duplicates a course with everything in it: lessons, modules, decks, quizzes, NeXTBox concepts and
 * exercises, and a copy of every Drive file and folder they link to. Nothing in the copy points back at
 * the original, so either can be changed or deleted on its own. The copy gets its own join code and no
 * students, Classroom link or co-teachers, since each course is for its own group.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    const email = session?.user?.email;
    if (!email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    if ((session as { error?: string }).error === "RefreshAccessTokenError") {
      return NextResponse.json({ error: "Your Google session has expired. Please sign out and sign in again." }, { status: 401 });
    }
    const accessToken = (session as { accessToken?: string }).accessToken;
    if (!accessToken) return NextResponse.json({ error: "No Google access token. Please sign out and sign in again." }, { status: 401 });

    const { id } = await params;
    const course = await courseStore.getById(id);
    if (!course) return NextResponse.json({ error: "Not found." }, { status: 404 });
    if (!canAccessCourse(course, email)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    const lessons = await store.getAllByCourse(id);
    const lessonIds = lessons.map(l => l.id);
    const [byCourse, byLesson, concepts, exercises] = await Promise.all([
      projectStore.getAllForCourseIds([id]),
      projectStore.getAllForLessonIds(lessonIds),
      conceptStore.getByCourse(id),
      exerciseStore.getAllByCourse(id),
    ]);
    const projects = [...new Map<string, SavedProject>([...byCourse, ...byLesson].map(p => [p.id, p])).values()];
    const bundle: CourseBundle = { course, lessons, projects, concepts, exercises };
    const title = `Copy of ${course.title}`;

    // ── Drive: the course folder, then lesson folders kept elsewhere, then any other linked file. ──
    const copier = new CourseDriveCopier(accessToken);
    const linked = linkedDriveIds(bundle);
    let driveFolder: { id: string; url: string } | undefined;
    if (linked.size > 0) {
      driveFolder = await copier.createFolder(title);
      if (course.driveFolderId) await copier.copyContents(course.driveFolderId, driveFolder.id);
      const root = driveFolder.id;
      await copier.copyLinked(lessons.map(l => folderIdOf(l.folderUrl)).filter((x): x is string => !!x), () => root);

      // A file linked from a lesson (or its deck or quiz) goes into that lesson's copied folder.
      const folderForLesson = new Map(lessons.map(l => [l.id, folderIdOf(l.folderUrl)]));
      const homeOf = new Map<string, string>();
      const claim = (value: unknown, lessonId?: string) => {
        const oldFolder = lessonId ? folderForLesson.get(lessonId) : undefined;
        const dest = oldFolder ? copier.ids.get(oldFolder) : undefined;
        if (!dest) return;
        for (const fid of driveIdsIn(value)) if (!homeOf.has(fid)) homeOf.set(fid, dest);
      };
      lessons.forEach(l => claim(l, l.id));
      projects.forEach(p => claim(p, p.lessonId ?? p.lessonIds?.[0]));
      await copier.copyLinked([...linked], fid => homeOf.get(fid) ?? root);
    }
    const drive = copier.result();

    // ── Firestore: new ids for every record, then one map for records and files together. ──
    const ids = new Map(drive.ids);
    for (const old of recordIdsIn(bundle)) ids.set(old, uuidv4());

    const courses = getDb().collection("courses");
    const joinCode = await uniqueJoinCode(async code => !(await courses.where("joinCode", "==", code).limit(1).get()).empty);
    const copy = buildCourseCopy(bundle, { ids, actor: email, now: new Date().toISOString(), joinCode, title, driveFolder });

    const db = getDb();
    const writes: [string, { id: string }][] = [
      ...copy.lessons.map(x => ["lessons", x] as [string, { id: string }]),
      ...copy.projects.map(x => ["projects", x] as [string, { id: string }]),
      ...copy.concepts.map(x => ["concepts", x] as [string, { id: string }]),
      ...copy.exercises.map(x => ["exercises", x] as [string, { id: string }]),
    ];
    for (let i = 0; i < writes.length; i += 450) {
      const batch = db.batch();
      for (const [col, rec] of writes.slice(i, i + 450)) batch.set(db.collection(col).doc(rec.id), rec);
      await batch.commit();
    }
    // The course last, so it never shows up with lessons still missing.
    await courses.doc(copy.course.id).set(copy.course);

    const notCopied = drive.failed.filter(fid => linked.has(fid));
    return NextResponse.json({
      course: copy.course,
      copied: { lessons: copy.lessons.length, files: [...drive.ids.keys()].length, exercises: copy.exercises.length },
      notCopied,
    }, { status: 201 });
  } catch (err) {
    return serverError(err, "duplicate course");
  }
}
