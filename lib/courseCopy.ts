// Duplicating a course makes a self-contained copy: its own lessons, decks, quizzes, NeXTBox exercises
// and Drive files, with nothing pointing back at the original's records or files. That way each course
// (and the group of students it's for) can be changed or deleted without touching any other.
//
// The copy is built by giving every record and Drive file a new id, then swapping every old id for its
// new one wherever it appears in the copied data: links, fileIds, lessonIds, moduleIds and the
// "nextbox:<exerciseId>" lab evidence checkers alike. Ids are random (uuids and Drive ids), so an old id
// found anywhere in a record can only mean that thing. Pure, so it can be tested without Firestore or Drive.

import type { Course } from "@/types/course";
import type { Lesson } from "@/types/lesson";
import type { SavedProject } from "@/types/project";
import type { Concept } from "@/types/concept";
import type { Exercise } from "@/types/exercise";
import { guideFingerprint, quizFingerprint } from "@/lib/curriculum/guide";
import type { DemoVideo } from "@/lib/curriculum/demoVideo";

export interface CourseBundle {
  course: Course;
  lessons: Lesson[];
  projects: SavedProject[];
  concepts: Concept[];
  exercises: Exercise[];
}

/** Every Firestore id in the bundle that the copy needs a new one for. */
export function recordIdsIn(b: CourseBundle): string[] {
  return [
    b.course.id,
    ...(b.course.modules ?? []).map(m => m.id),
    ...(b.course.resources ?? []).map(r => r.id),
    ...b.lessons.map(l => l.id),
    ...b.projects.map(p => p.id),
    ...b.concepts.map(c => c.id),
    ...b.exercises.map(e => e.id),
  ].filter(Boolean);
}

// Drive ids are 25+ characters of letters, digits, - and _. Requiring 20+ skips the "e" in a Form's
// published /forms/d/e/<id>/ link.
const DRIVE_URL_ID = /\/(?:d|folders)\/([A-Za-z0-9_-]{20,})/g;
const DRIVE_ID_QUERY = /[?&]id=([A-Za-z0-9_-]{20,})/g;
const DRIVE_ID_FIELDS = new Set(["fileId", "driveId", "driveFolderId"]);

/** Every Drive file or folder id the value links to, from Drive URLs and fileId-style fields. */
export function driveIdsIn(value: unknown, found: Set<string> = new Set()): Set<string> {
  const walk = (v: unknown, key?: string) => {
    if (typeof v === "string") {
      if (key && DRIVE_ID_FIELDS.has(key) && /^[A-Za-z0-9_-]{20,}$/.test(v)) found.add(v);
      for (const m of v.matchAll(DRIVE_URL_ID)) found.add(m[1]);
      for (const m of v.matchAll(DRIVE_ID_QUERY)) found.add(m[1]);
    } else if (Array.isArray(v)) {
      v.forEach(x => walk(x));
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) walk(x, k);
    }
  };
  walk(value);
  return found;
}

/** A deep copy of value with every old id in `ids` swapped for its new id, in every string (object keys are left alone). */
export function remapIds<T>(value: T, ids: Map<string, string>): T {
  if (ids.size === 0) return structuredClone(value);
  const keys = [...ids.keys()].sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(keys.join("|"), "g");
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(pattern, m => ids.get(m) ?? m);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}

/** Firestore rejects explicit undefined values, so drop them before writing. */
function withoutUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

export interface CopyOptions {
  /** Old id -> new id, for every record and every Drive file that was copied. */
  ids: Map<string, string>;
  /** Whoever is duplicating: they own the copy. */
  actor: string;
  now: string;
  /** The copy's own NeXTBox join code, so its students are a separate group. */
  joinCode: string;
  title: string;
  /** The copy's new Drive folder. */
  driveFolder?: { id: string; url: string };
}

/**
 * The copied records, ready to write. The copy belongs to `actor` alone and starts with no students:
 * no studentIds, no Google Classroom link, no co-teachers, a new join code, and every lesson unreleased.
 * Lesson content, generated-file links and statuses carry over, pointing at the copied files.
 */
export function buildCourseCopy(b: CourseBundle, o: CopyOptions): CourseBundle {
  const id = (old: string) => o.ids.get(old) ?? old;
  const src = b.course;

  // Only lessons that were copied stay listed; any other id would point back at the original course.
  const copiedLessons = new Set(b.lessons.map(l => id(l.id)));
  const remapped = remapIds(src, o.ids);
  const course = withoutUndefined<Course>({
    ...remapped,
    lessonIds: (remapped.lessonIds ?? []).filter(x => copiedLessons.has(x)),
    modules: remapped.modules?.map(m => ({ ...m, lessonIds: (m.lessonIds ?? []).filter(x => copiedLessons.has(x)) })),
    id: id(src.id),
    userId: o.actor,
    title: o.title,
    teacherId: o.actor,
    joinCode: o.joinCode,
    studentIds: [],
    collaborators: undefined,
    googleClassroomId: undefined,
    googleClassroomName: undefined,
    moduleId: undefined,
    driveFolderId: o.driveFolder?.id,
    driveFolderUrl: o.driveFolder?.url,
    driveFolderShared: o.driveFolder ? true : undefined,
    copiedFrom: { courseId: src.id, at: o.now },
    createdAt: o.now,
    updatedAt: o.now,
  });

  const lessons = b.lessons.map(l => {
    const copy = remapIds(l, o.ids);
    // A guide or quiz that was up to date stays up to date, even where its content held ids that changed.
    const generated = copy.generated ? { ...copy.generated } : undefined;
    if (generated?.guide && l.generated?.guide?.fingerprint === guideFingerprint(l)) {
      generated.guide = { ...generated.guide, fingerprint: guideFingerprint(copy) };
    }
    if (generated?.quiz && l.generated?.quiz?.fingerprint === quizFingerprint(l)) {
      generated.quiz = { ...generated.quiz, fingerprint: quizFingerprint(copy) };
    }
    // Demo videos carry over with their copied Drive files. A render still running belongs to the
    // original lesson (its worker reports there), so the copy just keeps what was there before it.
    const demoVideos = copy.demoVideos
      ? Object.fromEntries(Object.entries(copy.demoVideos).map(([blockId, dv]): [string, DemoVideo] => {
          if (dv.status !== "rendering") return [blockId, dv];
          const { jobId: _job, startedAt: _started, renderingFingerprint: _fp, ...rest } = dv;
          return [blockId, { ...rest, status: dv.fileId ? "ready" : "draft" }];
        }))
      : undefined;
    return withoutUndefined<Lesson>({
      ...copy,
      demoVideos,
      id: id(l.id),
      userId: o.actor,
      courseId: course.id,
      released: false,
      publishedToClassroom: false,
      generated,
      copiedFrom: { courseId: src.id, lessonId: l.id, at: o.now },
      createdAt: o.now,
      updatedAt: o.now,
    });
  });

  const projects = b.projects.map(p => withoutUndefined<SavedProject>({
    ...remapIds(p, o.ids),
    id: id(p.id),
    userId: o.actor,
    // Every copied project belongs to the copy, so collaborators added later can see it.
    courseId: course.id,
    createdAt: o.now,
    updatedAt: o.now,
  }));

  const concepts = b.concepts.map(c => withoutUndefined<Concept>({
    ...remapIds(c, o.ids),
    id: id(c.id),
    teacherId: o.actor,
    courseId: course.id,
    classId: undefined,
    createdAt: o.now,
    updatedAt: o.now,
  }));

  const exercises = b.exercises.map(e => withoutUndefined<Exercise>({
    ...remapIds(e, o.ids),
    id: id(e.id),
    userId: o.actor,
    courseId: course.id,
    createdAt: o.now,
    updatedAt: o.now,
  }));

  return { course, lessons, projects, concepts, exercises };
}
