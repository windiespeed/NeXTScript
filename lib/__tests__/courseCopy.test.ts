import { describe, expect, it } from "vitest";
import { buildCourseCopy, driveIdsIn, recordIdsIn, remapIds, type CourseBundle } from "@/lib/courseCopy";
import type { Course } from "@/types/course";
import type { Lesson } from "@/types/lesson";
import { DEFAULT_COURSE_SETTINGS } from "@/types/course";

const DOC = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const FORM = "1FoRmIdAbCdEfGhIjKlMnOpQrStUvWx99";
const FOLDER = "1FoLdErAbCdEfGhIjKlMnOpQrStUvW77";
const COURSE_FOLDER = "1CoUrSeFoLdErAbCdEfGhIjKlMnOp55";

function bundle(): CourseBundle {
  const course = {
    id: "course-1", userId: "owner@x.org", title: "Web 1", description: "", gradeLevel: "", term: "Jan 2027",
    settings: { ...DEFAULT_COURSE_SETTINGS, defaultTemplateUrl: "https://docs.google.com/presentation/d/1TeMpLaTeAbCdEfGhIjKlMnOpQrS/edit" },
    lessonIds: ["lesson-1", "stray-lesson"],
    modules: [{ id: "mod-1", title: "M01", lessonIds: ["lesson-1"] }],
    driveFolderId: COURSE_FOLDER, driveFolderUrl: `https://drive.google.com/drive/folders/${COURSE_FOLDER}`,
    joinCode: "ABC234", studentIds: ["kid@x.org"], collaborators: ["co@x.org"], googleClassroomId: "gc1",
    createdAt: "2026-01-01", updatedAt: "2026-01-01",
  } as Course;
  const lesson = {
    id: "lesson-1", userId: "owner@x.org", courseId: "course-1", title: "Forms", released: true, status: "done",
    folderUrl: `https://drive.google.com/drive/folders/${FOLDER}`,
    overviewUrl: `https://docs.google.com/document/d/${DOC}/edit`,
    generated: { quiz: { url: `https://docs.google.com/forms/d/${FORM}/edit`, fileId: FORM, fingerprint: "stale", createdAt: "x" } },
    structured: { lab: { rubric: [{ checker: "nextbox:ex-1" }] } },
    sources: `https://docs.google.com/document/d/1SoUrCeAbCdEfGhIjKlMnOpQrStUv/edit`,
  } as unknown as Lesson;
  return {
    course, lessons: [lesson],
    projects: [{ id: "proj-1", userId: "co@x.org", lessonId: "lesson-1", type: "form", title: "Quiz", url: `https://docs.google.com/forms/d/${FORM}/viewform`, createdAt: "x" }],
    concepts: [{ id: "con-1", teacherId: "owner@x.org", courseId: "course-1", slug: "m01", label: "M01", description: "", order: 0, moduleId: "mod-1", createdAt: "x", updatedAt: "x" }],
    exercises: [{ id: "ex-1", userId: "owner@x.org", courseId: "course-1", lessonId: "lesson-1", title: "E", description: "", language: "html-css", concept: "m01", difficulty: "beginner", type: "exercise", order: 0, starterCode: "", tests: [], hints: [], solution: "", createdAt: "x", updatedAt: "x" }],
  };
}

describe("driveIdsIn", () => {
  it("finds ids in Drive links and fileId fields, skipping short segments like a published Form's 'e'", () => {
    const ids = driveIdsIn({ a: `https://docs.google.com/forms/d/${FORM}/edit`, b: "https://docs.google.com/forms/d/e/x/viewform", fileId: DOC, c: "https://example.com/d/short" });
    expect([...ids].sort()).toEqual([DOC, FORM].sort());
  });
});

describe("remapIds", () => {
  it("swaps ids inside strings anywhere in the value, leaving keys alone", () => {
    const out = remapIds({ [DOC]: `x/d/${DOC}/edit`, list: ["a", "nextbox:ex-1"] }, new Map([[DOC, "NEW"], ["ex-1", "ex-2"]]));
    expect(out).toEqual({ [DOC]: "x/d/NEW/edit", list: ["a", "nextbox:ex-2"] });
  });
});

describe("buildCourseCopy", () => {
  const b = bundle();
  const ids = new Map<string, string>([[DOC, "NEWDOC"], [FORM, "NEWFORM"], [FOLDER, "NEWFOLDER"], [COURSE_FOLDER, "NEWCF"]]);
  for (const id of recordIdsIn(b)) ids.set(id, `new-${id}`);
  const copy = buildCourseCopy(b, { ids, actor: "me@x.org", now: "2026-12-20", joinCode: "XYZ789", title: "Copy of Web 1", driveFolder: { id: "NEWCF", url: "https://drive.google.com/drive/folders/NEWCF" } });
  // copiedFrom is the one deliberate pointer back at the original.
  const text = JSON.stringify(copy, (k, v) => (k === "copiedFrom" ? undefined : v));

  it("leaves no reference to the original's records or copied files", () => {
    for (const old of ["course-1", "lesson-1", "mod-1", "proj-1", "con-1", "ex-1", DOC, FORM, FOLDER, COURSE_FOLDER]) {
      expect(text).not.toMatch(new RegExp(`"${old}"|/${old}/|:${old}"`));
    }
  });

  it("starts the copy as its own group: new join code, no students, Classroom or co-teachers", () => {
    expect(copy.course).toMatchObject({ id: "new-course-1", userId: "me@x.org", joinCode: "XYZ789", studentIds: [], copiedFrom: { courseId: "course-1" } });
    expect(copy.course.collaborators).toBeUndefined();
    expect(copy.course.googleClassroomId).toBeUndefined();
  });

  it("drops lessons that weren't copied from the course's lists", () => {
    expect(copy.course.lessonIds).toEqual(["new-lesson-1"]);
    expect(copy.course.modules![0].lessonIds).toEqual(["new-lesson-1"]);
  });

  it("points lessons, projects, concepts and exercises at the copies", () => {
    const l = copy.lessons[0];
    expect(l).toMatchObject({ courseId: "new-course-1", released: false, status: "done", folderUrl: "https://drive.google.com/drive/folders/NEWFOLDER", overviewUrl: "https://docs.google.com/document/d/NEWDOC/edit" });
    expect(l.generated?.quiz).toMatchObject({ fileId: "NEWFORM", fingerprint: "stale" });
    expect(JSON.stringify(l.structured)).toContain("nextbox:new-ex-1");
    expect(copy.projects[0]).toMatchObject({ lessonId: "new-lesson-1", courseId: "new-course-1", url: "https://docs.google.com/forms/d/NEWFORM/viewform" });
    expect(copy.concepts[0]).toMatchObject({ courseId: "new-course-1", moduleId: "new-mod-1", slug: "m01" });
    expect(copy.exercises[0]).toMatchObject({ courseId: "new-course-1", lessonId: "new-lesson-1" });
  });

  it("keeps the shared Slides template and reference sources as they were", () => {
    expect(copy.course.settings.defaultTemplateUrl).toBe(b.course.settings.defaultTemplateUrl);
    expect(copy.lessons[0].sources).toBe(b.lessons[0].sources);
  });

  it("writes no undefined fields", () => {
    for (const rec of [copy.course, ...copy.lessons, ...copy.projects]) {
      expect(Object.values(rec).some(v => v === undefined)).toBe(false);
    }
  });
});

describe("buildCourseCopy: demo videos", () => {
  const VIDEO = "1ViDeOAbCdEfGhIjKlMnOpQrStUvWx11";
  const THUMB = "1ThUmBAbCdEfGhIjKlMnOpQrStUvWx22";
  const b = bundle();
  const dv = { script: { learn: "x", segments: [] }, fingerprint: "f", updatedAt: "x" };
  b.lessons[0].demoVideos = {
    made: { ...dv, status: "ready", fileId: VIDEO, url: `https://drive.google.com/file/d/${VIDEO}/view`, thumbnailUrl: `https://drive.google.com/file/d/${THUMB}/view`, renderedFingerprint: "f" },
    running: { ...dv, status: "rendering", jobId: "job-1", startedAt: "x", renderingFingerprint: "f" },
  } as unknown as Lesson["demoVideos"];
  const ids = new Map<string, string>([[VIDEO, "NEWVIDEO"], [THUMB, "NEWTHUMB"]]);
  for (const id of recordIdsIn(b)) ids.set(id, `new-${id}`);
  const copy = buildCourseCopy(b, { ids, actor: "me@x.org", now: "2026-12-20", joinCode: "XYZ789", title: "Copy" });

  it("points made videos at the copied Drive files", () => {
    const made = copy.lessons[0].demoVideos!.made;
    expect(made).toMatchObject({ status: "ready", fileId: "NEWVIDEO", url: "https://drive.google.com/file/d/NEWVIDEO/view", thumbnailUrl: "https://drive.google.com/file/d/NEWTHUMB/view" });
  });

  it("doesn't carry over a render still running on the original", () => {
    const running = copy.lessons[0].demoVideos!.running;
    expect(running.status).toBe("draft");
    expect(running.jobId).toBeUndefined();
  });
});
