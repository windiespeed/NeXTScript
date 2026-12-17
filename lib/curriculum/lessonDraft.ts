/**
 * AI drafts of a lesson's full structured content, drafted from the course map.
 *
 * Client-safe: the draft's shape, the context a draft is written from (the lesson's module,
 * scaffold level, neighbours and the course's skill uses so far), the checks a draft must pass, and
 * how a reviewed draft is laid over what a lesson already has. The AI call is in generateLesson.ts.
 *
 * A draft is never saved by drafting. The instructor reviews it, and saving goes through
 * mergeDraft(), which fills only the parts the lesson doesn't have yet unless the instructor ticks
 * a part to replace. So existing content is never overwritten silently.
 */
import { z } from "zod";
import type { Course, CourseModule, ScaffoldLevel } from "@/types/course";
import type { Lesson } from "@/types/lesson";
import type { ProgramContext } from "@/lib/programContext";
import type { StudentLevel } from "@/lib/studentLevel";
import { lessonPatchSchema } from "@/lib/validation";
import { LabSchema, LessonQuizSchema, StructuredLessonSchema, type StructuredLesson } from "./schema";
import { lessonIssues, type LessonIssue } from "./issues";
import { droppedKeys } from "./lessonFile";
import { moduleWeekRanges, scaffoldLevelForWeek } from "./courseMap";

// ── The draft's shape ────────────────────────────────────────────────────────

/**
 * What the model returns: the structured lesson, minus what comes from the course (code, review
 * state), with every part a self-paced lesson needs made required so the model always writes it.
 * A draft that passes this also passes StructuredLessonSchema.
 */
export const LessonDraftSchema = StructuredLessonSchema.omit({ code: true, reviewStatus: true })
  .extend({
    lab: LabSchema.required({ materials: true, sample: true, submitTo: true, rubric: true }),
    quiz: LessonQuizSchema.required({ perLesson: true }),
  })
  .required({
    minutes: true,
    objectives: true,
    blocks: true,
    progressChecks: true,
    troubleshooting: true,
    selfCheck: true,
    instructorNotes: true,
  });

export type LessonDraft = z.infer<typeof LessonDraftSchema>;

/** The parts of a lesson a draft writes. Each one is kept or replaced as a whole when saving. */
export const DRAFT_PARTS = [
  "prerequisites",
  "objectives",
  "blocks",
  "progressChecks",
  "troubleshooting",
  "lab",
  "quiz",
  "selfCheck",
  "nextLessonTeaser",
  "instructorNotes",
] as const;
export type DraftPart = (typeof DRAFT_PARTS)[number];

export const DRAFT_PART_LABELS: Record<DraftPart, string> = {
  prerequisites: "Prerequisites",
  objectives: "Objectives",
  blocks: "Teaching blocks",
  progressChecks: "Progress checks",
  troubleshooting: "Troubleshooting",
  lab: "Lab",
  quiz: "Quiz",
  selfCheck: "Self-check",
  nextLessonTeaser: "Next lesson teaser",
  instructorNotes: "Instructor notes",
};

function hasPart(s: StructuredLesson | undefined | null, part: DraftPart): boolean {
  const v = s?.[part];
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  if (part === "quiz") return !!(s!.quiz?.perLesson?.length || s!.quiz?.spacedReview?.length);
  if (part === "instructorNotes") {
    const n = s!.instructorNotes!;
    return !!(n.facilitation?.trim() || n.liveDemo?.length || n.commonStucks?.length);
  }
  return true;
}

/** The draftable parts a lesson already has. Saving keeps these unless the instructor replaces them. */
export function presentParts(s: StructuredLesson | undefined | null): DraftPart[] {
  return DRAFT_PARTS.filter(p => hasPart(s, p));
}

// ── Context for one lesson ───────────────────────────────────────────────────

/** An unsaved draft from the same run, so later lessons can build on it before it is saved. */
export const PendingDraftSchema = z.object({
  lessonId: z.string().min(1).max(200),
  objectives: z.array(z.string().max(300)).max(10),
  skills: z.array(z.string().max(64)).max(40),
});
export type PendingDraft = z.infer<typeof PendingDraftSchema>;

export interface LessonDraftContext {
  courseTitle: string;
  description?: string;
  program?: Partial<ProgramContext>;
  studentLevel?: StudentLevel;
  audience?: string;
  sources?: string;
  learnerTerm?: string;
  instructorTerm?: string;
  module: {
    code?: string;
    title: string;
    outcome?: string;
    requiredEvidence?: string;
    threshold?: string;
    /** All lesson titles in the module, in order. */
    lessonTitles: string[];
  } | null;
  /** How much the materials give away in this lesson's module. */
  scaffold: ScaffoldLevel;
  lesson: { code?: string; title: string; summary?: string; minutes?: number };
  /** Index of the lesson within its module, from 0. */
  indexInModule: number;
  /** The lesson before this one in course order: the spaced-review questions are about it. */
  previous?: { code?: string; title: string; objectives: string[] };
  next?: { code?: string; title: string };
  /** Skills tagged on lab tasks in earlier lessons of this course, with how many times each was used. */
  skillUses: { id: string; uses: number }[];
  /** Skill fade within this course: uses at full detail, then at brief detail. */
  fade: { full: number; brief: number };
  /** Parts the lesson already has, which saving will keep by default. The draft must fit them. */
  existing: Partial<StructuredLesson>;
}

/** Lesson ids in course order: modules in order, then lessons in no module, in the course's list order. */
export function courseLessonOrder(course: Pick<Course, "lessonIds" | "modules">): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push(id);
  };
  for (const m of course.modules ?? []) {
    for (const id of m.lessonIds ?? []) add(id);
  }
  for (const id of course.lessonIds ?? []) add(id);
  return out;
}

/** The detail level a lab task on a skill gets, given how many times the course used it before. */
export function fadeLevel(usesBefore: number, fade: { full: number; brief: number }): "full" | "brief" | "named" {
  if (usesBefore < fade.full) return "full";
  if (usesBefore < fade.full + fade.brief) return "brief";
  return "named";
}

const DEFAULT_FADE = { full: 3, brief: 3 };

function skillsOf(s: StructuredLesson | undefined): string[] {
  return (s?.lab?.tasks ?? []).flatMap(t => (typeof t === "object" && t.skill ? [t.skill] : []));
}

/**
 * Everything a draft of one lesson is written from. Pure: the route loads the course and its
 * lessons and passes them in. `pending` holds unsaved drafts of earlier lessons from the same run;
 * they stand in for those lessons' saved content.
 */
export function lessonDraftContext(
  course: Course,
  lessons: Lesson[],
  lessonId: string,
  extra: {
    program?: Partial<ProgramContext>;
    studentLevel?: StudentLevel;
    audience?: string;
    sources?: string;
    pending?: PendingDraft[];
  } = {},
): LessonDraftContext {
  const byId = new Map(lessons.map(l => [l.id, l]));
  const lesson = byId.get(lessonId);
  if (!lesson) throw new Error("Lesson not found in this course.");
  const pending = new Map((extra.pending ?? []).map(p => [p.lessonId, p]));

  const modules = course.modules ?? [];
  const mi = modules.findIndex(m => m.lessonIds?.includes(lessonId));
  const mod: CourseModule | undefined = modules[mi];

  const order = courseLessonOrder(course).filter(id => byId.has(id));
  const at = order.indexOf(lessonId);
  const prevLesson = at > 0 ? byId.get(order[at - 1]) : undefined;
  const nextLesson = at >= 0 && at < order.length - 1 ? byId.get(order[at + 1]) : undefined;

  // Skill fade counts uses in earlier lessons of this course only.
  const uses = new Map<string, number>();
  for (const id of at > 0 ? order.slice(0, at) : []) {
    const p = pending.get(id);
    for (const skill of p ? p.skills : skillsOf(byId.get(id)?.structured)) uses.set(skill, (uses.get(skill) ?? 0) + 1);
  }

  const prevPending = prevLesson ? pending.get(prevLesson.id) : undefined;
  const existing: Partial<StructuredLesson> = {};
  for (const part of presentParts(lesson.structured)) (existing as Record<string, unknown>)[part] = lesson.structured![part];

  const s = course.settings;
  return {
    courseTitle: course.title,
    description: course.description?.trim() || undefined,
    program: extra.program,
    studentLevel: extra.studentLevel,
    audience: extra.audience,
    sources: extra.sources,
    learnerTerm: s?.learnerTerm,
    instructorTerm: s?.instructorTerm,
    module: mod
      ? {
          code: mod.code,
          title: mod.title,
          outcome: mod.outcome,
          requiredEvidence: mod.requiredEvidence,
          threshold: mod.threshold,
          lessonTitles: mod.lessonIds.map(id => byId.get(id)?.title).filter((t): t is string => !!t),
        }
      : null,
    scaffold: moduleScaffold(course, mi),
    lesson: {
      code: lesson.structured?.code,
      title: lesson.title,
      summary: lesson.sections?.lessonOverview?.trim() || lesson.overview?.trim() || undefined,
      minutes: lesson.structured?.minutes,
    },
    indexInModule: mod ? mod.lessonIds.indexOf(lessonId) : 0,
    previous: prevLesson
      ? {
          code: prevLesson.structured?.code,
          title: prevLesson.title,
          objectives: prevPending ? prevPending.objectives : (prevLesson.structured?.objectives ?? []).map(o => o.text),
        }
      : undefined,
    next: nextLesson ? { code: nextLesson.structured?.code, title: nextLesson.title } : undefined,
    skillUses: [...uses].map(([id, n]) => ({ id, uses: n })).sort((a, b) => a.id.localeCompare(b.id)),
    fade: s?.fadeDefault ?? DEFAULT_FADE,
    existing,
  };
}

/** The support (scaffold) level for the module at `index` in course order. "high" for a lesson in no module. */
export function moduleScaffold(course: Pick<Course, "modules" | "settings">, index: number): ScaffoldLevel {
  const modules = course.modules ?? [];
  if (index < 0 || index >= modules.length) return "high";
  return scaffoldLevelForWeek(course.settings?.scaffoldBands, moduleWeekRanges(modules)[index].start);
}

/** What a draft of this lesson sends ahead to later lessons in the same run. */
export function pendingFrom(lessonId: string, s: Pick<StructuredLesson, "objectives" | "lab">): PendingDraft {
  return { lessonId, objectives: (s.objectives ?? []).map(o => o.text), skills: skillsOf(s as StructuredLesson) };
}

// ── Checks ───────────────────────────────────────────────────────────────────

/**
 * Rules for a draft beyond lessonIssues(): fit with the lesson's time and neighbours, and every
 * objective actually checked somewhere. They go back to the model in the repair turn.
 */
export function draftIssues(d: StructuredLesson, ctx: Pick<LessonDraftContext, "previous" | "lesson">): LessonIssue[] {
  const issues: LessonIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });
  const minutes = ctx.lesson.minutes ?? d.minutes;

  if (d.lab && minutes && d.lab.minutes > minutes) add("lab.minutes", `The lab takes ${d.lab.minutes} minutes but the whole lesson is ${minutes}.`);
  if (d.lab && !d.lab.rubric?.length) add("lab.rubric", "Add a pass / not yet rubric to the lab.");

  const spaced = d.quiz?.spacedReview ?? [];
  if (!ctx.previous && spaced.length) add("quiz.spacedReview", "This is the course's first lesson, so leave spacedReview empty.");
  if (ctx.previous && spaced.length < 2) add("quiz.spacedReview", `Add 2 or 3 spaced-review questions on the previous lesson, "${ctx.previous.title}".`);

  const checked = new Set<string>([
    ...(d.quiz?.perLesson ?? []).flatMap(q => (q.objectiveRef ? [q.objectiveRef] : [])),
    ...(d.lab?.rubric ?? []).flatMap(c => (c.objectiveRef ? [c.objectiveRef] : [])),
  ]);
  (d.objectives ?? []).forEach((o, i) => {
    if (!checked.has(o.id)) add(`objectives.${i}`, `Objective "${o.id}" isn't checked by any quiz question or rubric criterion. Point one at it with objectiveRef.`);
  });

  (d.quiz?.perLesson ?? []).concat(spaced).forEach(q => {
    const ids = q.options.map(o => o.id);
    if (new Set(ids).size !== ids.length) add(`quiz.${q.id}`, `Question "${q.id}" has two options with the same id.`);
  });
  return issues;
}

export interface DraftCheck {
  /** The draft as it will be stored, or null when it can't be. */
  structured: StructuredLesson | null;
  /** Problems that stop it from being saved. */
  errors: string[];
  /** What it still needs to run self-paced. It can be saved with these, for later fixing. */
  warnings: LessonIssue[];
}

/**
 * The checks the lesson import script runs on a lesson file, on structured content: the schema,
 * no unknown keys (a stripping parse would drop them silently), the app's own save schema, and
 * lessonIssues() for what a self-paced lesson still needs.
 */
export function checkStructured(raw: unknown): DraftCheck {
  const parsed = StructuredLessonSchema.safeParse(raw);
  if (!parsed.success) {
    return { structured: null, errors: parsed.error.issues.map(i => `${i.path.join(".") || "(lesson)"}: ${i.message}`), warnings: [] };
  }
  const dropped = droppedKeys(raw, parsed.data);
  if (dropped.length) return { structured: null, errors: dropped.map(p => `${p}: not a field of the lesson schema (misspelt or renamed?)`), warnings: [] };
  const saved = lessonPatchSchema.safeParse({ structured: parsed.data });
  if (!saved.success) {
    return { structured: null, errors: saved.error.issues.map(i => `${i.path.join(".")}: the app would refuse this on save: ${i.message}`), warnings: [] };
  }
  return { structured: parsed.data, errors: [], warnings: lessonIssues(parsed.data) };
}

// ── Saving a reviewed draft ──────────────────────────────────────────────────

export interface MergeResult {
  structured: StructuredLesson;
  /** Parts the lesson didn't have, now taken from the draft. */
  filled: DraftPart[];
  /** Parts the lesson had, replaced because the instructor asked. */
  replaced: DraftPart[];
  /** Parts the lesson had and keeps, so the draft's version was not used. */
  kept: DraftPart[];
}

/**
 * Lays a reviewed draft over a lesson's structured content. A part the lesson already has is kept
 * unless it is listed in `replace`; a part it lacks is filled from the draft. The lesson's code
 * stays, its minutes stay when set, and any change puts the lesson back to review status "draft".
 */
export function mergeDraft(existing: StructuredLesson | undefined | null, draft: Partial<StructuredLesson>, replace: DraftPart[] = []): MergeResult {
  const out: StructuredLesson = { ...(existing ?? {}) };
  const filled: DraftPart[] = [];
  const replaced: DraftPart[] = [];
  const kept: DraftPart[] = [];
  for (const part of DRAFT_PARTS) {
    if (!hasPart(draft as StructuredLesson, part)) continue;
    const had = hasPart(existing, part);
    if (had && !replace.includes(part)) {
      kept.push(part);
      continue;
    }
    (out as Record<string, unknown>)[part] = draft[part];
    (had ? replaced : filled).push(part);
  }
  if (!out.minutes && draft.minutes) out.minutes = draft.minutes;
  if (filled.length || replaced.length) out.reviewStatus = "draft";
  return { structured: out, filled, replaced, kept };
}

/** A lesson file (scripts/import-lessons.ts format) for a draft, for editing outside the app. */
export function draftToLessonFile(lesson: Pick<Lesson, "title" | "structured">, moduleRef: string | undefined, structured: StructuredLesson) {
  return {
    ...(moduleRef ? { module: moduleRef } : {}),
    title: lesson.title,
    structured: { ...structured, code: structured.code ?? lesson.structured?.code ?? "" },
  };
}

