/**
 * Lesson files: lessons written as TypeScript or JSON files and imported into a course with
 * scripts/import-lessons.ts. This is how structured lessons are authored until the structured
 * editor exists in the lesson form.
 *
 * A file holds one lesson: the few plain Lesson fields that matter for a structured lesson, the
 * prose sections that have no structured home (vocabulary, opening activity, ...), and the
 * structured content itself. Everything here is pure (no Firestore), so it is tested directly.
 *
 * Two things the app's own save path would do silently are caught here instead:
 *  - Zod drops keys a schema doesn't list. A misspelt or retired field name in a file would vanish
 *    on import with no error, so every key the schemas would drop is reported as an error.
 *  - A prose section that structured content already derives (Learning Targets from objectives,
 *    and so on) would be stored twice. A file may not write one.
 */
import { z } from "zod";
import { StructuredLessonSchema } from "./schema";
import { DERIVABLE_SECTION_IDS } from "./derive";
import { lessonIssues, type LessonIssue } from "./issues";
import { lessonCreateSchema, lessonPatchSchema } from "@/lib/validation";
import { isBuiltinId } from "@/types/section";
import type { Course, CourseModule } from "@/types/course";
import type { Lesson } from "@/types/lesson";

// ── The file format ──────────────────────────────────────────────────────────

const derivable = new Set<string>(DERIVABLE_SECTION_IDS);

/** Prose sections a file may write: built-in sections with no structured source, and custom `s_…` sections. */
const ProseSectionsSchema = z
  .record(z.string(), z.string().max(200_000))
  .superRefine((sections, ctx) => {
    for (const id of Object.keys(sections)) {
      if (derivable.has(id)) {
        ctx.addIssue({
          code: "custom",
          path: [id],
          message: `"${id}" is generated from the structured content. Write it there, not as prose.`,
        });
      } else if (!isBuiltinId(id) && !id.startsWith("s_")) {
        ctx.addIssue({ code: "custom", path: [id], message: `"${id}" is not a lesson section id.` });
      }
    }
  });

export const LessonFileSchema = z.strictObject({
  /** The course module this lesson goes in: the module's `code` (e.g. "M02") or its exact title. */
  module: z.string().trim().min(1).max(200).optional(),
  title: z.string().trim().min(1).max(2_000),
  subtitle: z.string().max(2_000).optional(),
  topics: z.string().max(200_000).optional(),
  tag: z.string().max(2_000).optional(),
  deadline: z.string().max(2_000).optional(),
  lessonType: z.enum(["lesson", "practice", "project", "assessment", "review"]).optional(),
  studentLevel: z.enum(["beginner", "intermediate", "advanced"]).optional(),
  /** Reference URLs, one per line. */
  sources: z.string().max(200_000).optional(),
  /** Prose sections with no structured home, keyed by section id (lessonOverview, vocabulary, warmUp, ...). */
  sections: ProseSectionsSchema.optional(),
  /** `code` is required here: it is how a re-import finds the lesson it imported before. */
  structured: StructuredLessonSchema.extend({ code: z.string().trim().min(1).max(20) }),
});

export type LessonFile = z.input<typeof LessonFileSchema>;

/** Identity helper for lesson files written in TypeScript: `export default defineLesson({ ... })` type-checks the file as you write it. */
export function defineLesson(lesson: LessonFile): LessonFile {
  return lesson;
}

// ── Checking one file ────────────────────────────────────────────────────────

export interface CheckedLesson {
  file: string;
  lesson: z.output<typeof LessonFileSchema>;
  /** What the lesson still needs to run self-paced (lessonIssues). Warnings unless the import is strict. */
  warnings: LessonIssue[];
}

export type CheckResult = { ok: true; value: CheckedLesson } | { ok: false; file: string; errors: string[] };

/** Validates one file's contents. Unknown keys anywhere are errors, not silently dropped. */
export function checkLessonFile(file: string, raw: unknown): CheckResult {
  const parsed = LessonFileSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, file, errors: parsed.error.issues.map(i => `${i.path.join(".") || "(file)"}: ${i.message}`) };
  }
  const dropped = droppedKeys(raw, parsed.data);
  if (dropped.length) {
    return { ok: false, file, errors: dropped.map(p => `${p}: not a field of this schema (misspelt or renamed?)`) };
  }
  return { ok: true, value: { file, lesson: parsed.data, warnings: lessonIssues(parsed.data.structured) } };
}

/**
 * Paths present in `input` but missing from `output`: the keys a stripping Zod parse dropped.
 * Walks objects and arrays in step; anything else is compared no further.
 */
export function droppedKeys(input: unknown, output: unknown, path = ""): string[] {
  if (Array.isArray(input) && Array.isArray(output)) {
    return input.flatMap((v, i) => droppedKeys(v, output[i], path ? `${path}.${i}` : String(i)));
  }
  if (!isPlainObject(input) || !isPlainObject(output)) return [];
  const out: string[] = [];
  for (const [key, value] of Object.entries(input)) {
    const p = path ? `${path}.${key}` : key;
    if (value === undefined) continue;
    if (!(key in output)) out.push(p);
    else out.push(...droppedKeys(value, output[key], p));
  }
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// ── Planning an import into a course ─────────────────────────────────────────

/** The Lesson fields a file sets. Everything else on an existing lesson is left as it is. */
export function lessonFields(l: CheckedLesson["lesson"]): Partial<Lesson> {
  const { module: _module, sections, structured, ...plain } = l;
  void _module;
  return { ...plain, ...(sections ? { sections } : {}), structured };
}

/** Blank values for the plain Lesson fields a new lesson needs, matching a lesson made in the form. */
const NEW_LESSON_DEFAULTS: Partial<Lesson> = {
  subtitle: "", topics: "", deadline: "", tag: "", sources: "", notes: "",
  overview: "", learningTargets: "", vocabulary: "", warmUp: "", slideContent: "", guidedLab: "", selfPaced: "",
  submissionChecklist: "", checkpoint: "", industryBestPractices: "", devJournalPrompt: "", rubric: "",
  studentLevel: "beginner",
};

export interface PlannedLesson {
  file: string;
  code: string;
  title: string;
  /** The existing lesson this file updates, or absent for a new lesson. */
  existingId?: string;
  /** The module it goes in, when the file names one. */
  moduleId?: string;
  /** For a new lesson: the full create body. For an update: the patch. Both already passed the app's own save schema. */
  fields: Partial<Lesson>;
  warnings: LessonIssue[];
}

export type PlanResult = { ok: true; lessons: PlannedLesson[] } | { ok: false; errors: string[] };

/**
 * Matches each checked file to the course: an existing lesson with the same `structured.code`
 * is updated, anything else is created. Fails as a whole, before anything is written, on any
 * problem: duplicate codes, ambiguous matches, a module that doesn't exist, or fields the app's
 * save path would drop.
 */
export function planImport(course: Course, existing: Lesson[], files: CheckedLesson[]): PlanResult {
  const errors: string[] = [];

  const seen = new Map<string, string>();
  for (const f of files) {
    const code = f.lesson.structured.code;
    const prev = seen.get(code);
    if (prev) errors.push(`${f.file}: lesson code "${code}" is also used by ${prev}.`);
    else seen.set(code, f.file);
  }

  const byCode = new Map<string, Lesson[]>();
  for (const l of existing) {
    const code = l.structured?.code;
    if (code) byCode.set(code, [...(byCode.get(code) ?? []), l]);
  }

  const lessons: PlannedLesson[] = [];
  for (const f of files) {
    const { file, lesson, warnings } = f;
    const code = lesson.structured.code;

    const matches = byCode.get(code) ?? [];
    if (matches.length > 1) {
      errors.push(`${file}: ${matches.length} lessons in this course already have code "${code}" (${matches.map(m => m.id).join(", ")}). Give them distinct codes first.`);
      continue;
    }
    const match = matches[0];

    let moduleId: string | undefined;
    if (lesson.module) {
      const mod = findModule(course.modules ?? [], lesson.module);
      if ("error" in mod) {
        errors.push(`${file}: ${mod.error}`);
        continue;
      }
      moduleId = mod.module.id;
    }

    // Run the body through the same schema the app saves with, and refuse if it would drop anything.
    const fields = lessonFields(lesson);
    // On an update, sections the file doesn't mention (e.g. custom ones edited in the app) are kept.
    const body = match
      ? { ...fields, ...(fields.sections ? { sections: { ...(match.sections ?? {}), ...fields.sections } } : {}) }
      : { ...NEW_LESSON_DEFAULTS, ...fields, sections: fields.sections ?? {}, courseId: course.id };
    const schema = match ? lessonPatchSchema : lessonCreateSchema;
    const saved = schema.safeParse(body);
    if (!saved.success) {
      errors.push(...saved.error.issues.map(i => `${file}: ${i.path.join(".")}: the app would refuse this on save: ${i.message}`));
      continue;
    }
    const lost = droppedKeys(body, saved.data);
    if (lost.length) {
      errors.push(...lost.map(p => `${file}: ${p}: the app's save schema would drop this field (lib/validation.ts).`));
      continue;
    }

    lessons.push({
      file,
      code,
      title: lesson.title,
      ...(match ? { existingId: match.id } : {}),
      ...(moduleId ? { moduleId } : {}),
      fields: body,
      warnings,
    });
  }

  return errors.length ? { ok: false, errors } : { ok: true, lessons };
}

function findModule(modules: CourseModule[], ref: string): { module: CourseModule } | { error: string } {
  const byCode = modules.filter(m => m.code?.trim() === ref);
  const found = byCode.length ? byCode : modules.filter(m => m.title.trim() === ref);
  if (found.length === 1) return { module: found[0] };
  if (found.length > 1) return { error: `${found.length} modules match "${ref}". Give them distinct codes.` };
  const known = modules.map(m => m.code || m.title).join(", ") || "none";
  return { error: `no module with code or title "${ref}" in this course (modules: ${known}).` };
}

/**
 * The course's lesson order after the import. New lessons are appended to the course list in the
 * order given. A lesson whose file names a module is moved into that module (out of any other),
 * appended at its end if it wasn't already there; lessons already in place keep their position.
 */
export function placeLessons(
  course: Pick<Course, "lessonIds" | "modules">,
  placements: { lessonId: string; moduleId?: string }[],
): Pick<Course, "lessonIds" | "modules"> {
  const lessonIds = [...(course.lessonIds ?? [])];
  for (const p of placements) if (!lessonIds.includes(p.lessonId)) lessonIds.push(p.lessonId);

  if (!course.modules) return { lessonIds };
  const modules = course.modules.map(m => ({ ...m, lessonIds: [...(m.lessonIds ?? [])] }));
  for (const p of placements) {
    if (!p.moduleId) continue;
    for (const m of modules) {
      if (m.id !== p.moduleId) m.lessonIds = m.lessonIds.filter(id => id !== p.lessonId);
      else if (!m.lessonIds.includes(p.lessonId)) m.lessonIds.push(p.lessonId);
    }
  }
  return { lessonIds, modules };
}
