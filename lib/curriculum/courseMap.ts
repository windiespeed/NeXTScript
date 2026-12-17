/**
 * Course maps. A course holds modules, each one skill or topic with a code, outcome, evidence,
 * pass threshold and support level; a module holds the lessons that teach that skill. No weeks or
 * dates: lessons are self-paced, and a module's time is the sum of its lessons' minutes.
 * Subject-agnostic.
 *
 * The map lives on the course itself (Course.modules and a few CourseSettings fields). This file is
 * client-safe: the draft's shape and rules, helpers for the Course Map page, and how a draft is
 * laid over the modules a course already has. The AI call is in generateCourseMap.ts.
 */
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import type { CourseModule, ScaffoldLevel } from "@/types/course";
import type { LessonInput } from "@/types/lesson";

const text = (max: number) => z.string().trim().min(1).max(max);

export const CourseMapLessonSchema = z.object({
  code: text(20).describe('Lesson identifier shown to students, e.g. "3.2" for module 3, lesson 2.'),
  title: text(60),
  summary: text(240).describe("One or two sentences: what the student learns and does in this lesson."),
  minutes: z.number().int().min(15).max(600).describe("Estimated time for a student working alone, practice included."),
});

export const CourseMapModuleSchema = z.object({
  code: text(20).describe('Module identifier, e.g. "M03".'),
  title: text(60).describe("The module's skill, topic or project milestone."),
  outcome: text(300).describe('Starts "By the end of this module, you can" and names one measurable skill.'),
  scaffold: z.enum(["high", "medium", "low"]).describe("Support level for the module's lessons: high (full step-by-step detail), medium (steps named with brief guidance), low (goal and checklist only)."),
  phase: text(60).optional().describe("Optional group of modules that ends in a milestone. Use only for longer courses."),
  requiredEvidence: text(200).describe("What the student produces or demonstrates to show mastery."),
  threshold: text(200).describe('The pass rule, e.g. "Every checklist item met". Pass / not yet, never a percentage grade.'),
  lessons: z.array(CourseMapLessonSchema).min(1).max(7),
});

export const CourseMapSchema = z.object({
  /** Shown on the course's Start Here page. */
  prerequisites: text(300).describe("What a student needs before starting. \"None\" if nothing."),
  courseOutcomes: z.array(text(160)).min(2).max(6).describe("What a student can do after the whole course."),
  modules: z.array(CourseMapModuleSchema).min(1).max(60),
});

export type CourseMapLesson = z.infer<typeof CourseMapLessonSchema>;
export type CourseMapModule = z.infer<typeof CourseMapModuleSchema>;
export type CourseMap = z.infer<typeof CourseMapSchema>;

export interface MapRuleIssue {
  path: PropertyKey[];
  message: string;
}

const OUTCOME_START = /^by the end of this module, you can/i;

/**
 * Rules the schema can't express. They go back to the model in the repair turn; a draft that still
 * breaks one after the repair is returned with these as warnings, for the instructor to fix.
 */
export function courseMapIssues(map: CourseMap, input: { modules?: number }): MapRuleIssue[] {
  const issues: MapRuleIssue[] = [];
  if (input.modules && map.modules.length !== input.modules) {
    issues.push({ path: ["modules"], message: `The map has ${map.modules.length} modules; it must have exactly ${input.modules}.` });
  }
  const moduleCodes = new Set<string>();
  const lessonCodes = new Set<string>();
  map.modules.forEach((m, i) => {
    if (moduleCodes.has(m.code)) issues.push({ path: ["modules", i, "code"], message: `Module code "${m.code}" is used twice.` });
    moduleCodes.add(m.code);
    if (!OUTCOME_START.test(m.outcome)) {
      issues.push({ path: ["modules", i, "outcome"], message: 'Start the outcome with "By the end of this module, you can".' });
    }
    m.lessons.forEach((l, j) => {
      if (lessonCodes.has(l.code)) issues.push({ path: ["modules", i, "lessons", j, "code"], message: `Lesson code "${l.code}" is used twice.` });
      lessonCodes.add(l.code);
    });
  });
  return issues;
}

// ── Lessons and modules from a map ───────────────────────────────────────────

/** A lesson stub ready for store.create() or POST /api/lessons: title, summary, code and time; everything else empty. */
export function lessonStub(lesson: CourseMapLesson, courseId: string): LessonInput {
  return {
    title: lesson.title,
    subtitle: "",
    topics: "",
    deadline: "",
    tag: "",
    overview: "",
    learningTargets: "",
    vocabulary: "",
    warmUp: "",
    slideContent: "",
    guidedLab: "",
    selfPaced: "",
    submissionChecklist: "",
    checkpoint: "",
    industryBestPractices: "",
    devJournalPrompt: "",
    rubric: "",
    sources: "",
    courseId,
    released: false,
    sections: { lessonOverview: lesson.summary },
    structured: { code: lesson.code, minutes: lesson.minutes, reviewStatus: "draft" },
  };
}

/** The map fields of a map module, as stored on CourseModule. */
function mapFields(m: CourseMapModule): Pick<CourseModule, "title" | "code" | "outcome" | "scaffold" | "phase" | "requiredEvidence" | "threshold"> {
  return {
    title: m.title,
    code: m.code,
    outcome: m.outcome,
    scaffold: m.scaffold,
    phase: m.phase,
    requiredEvidence: m.requiredEvidence,
    threshold: m.threshold,
  };
}

/** The new module record for a map module, given the ids its lessons were created with. */
export function moduleFromMap(m: CourseMapModule, lessonIds: string[]): CourseModule {
  return toStoredModule({ id: uuidv4(), lessonIds, ...mapFields(m) });
}

/** A module as the Course Map page holds it: the stored module plus lessons to create on save. */
export interface MapModule extends CourseModule {
  plannedLessons?: CourseMapLesson[];
}

const sameCode = (a?: string, b?: string) => !!a?.trim() && !!b?.trim() && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Lays a map over the modules a course already has. Applying the same map twice changes nothing
 * the second time.
 *
 * - A map module matches the existing module with the same code. Failing that, it matches the
 *   existing module at the same position if that module has no code yet (a module written by hand
 *   before the map existed).
 * - A matched module takes the map's title and map fields and keeps its id and lessons. The map's
 *   lessons become planned lessons only when it has no lessons yet, so existing lessons are never
 *   duplicated or moved.
 * - Unmatched map modules are new, with all their lessons planned.
 * - The result is in map order, followed by existing modules the map didn't match, unchanged.
 */
export function overlayMap(existing: CourseModule[], map: CourseMap, newId: () => string = uuidv4): MapModule[] {
  const used = new Set<string>();
  const laid: MapModule[] = map.modules.map((m, i) => {
    let match = existing.find(e => !used.has(e.id) && sameCode(e.code, m.code));
    if (!match && existing[i] && !existing[i].code?.trim() && !used.has(existing[i].id)) match = existing[i];
    if (match) {
      used.add(match.id);
      return { ...match, ...mapFields(m), plannedLessons: match.lessonIds.length ? [] : m.lessons };
    }
    return { id: newId(), lessonIds: [], ...mapFields(m), plannedLessons: m.lessons };
  });
  return [...laid, ...existing.filter(e => !used.has(e.id))];
}

/** A module ready to store: planned lessons dropped, blank optional fields removed. */
export function toStoredModule(m: MapModule): CourseModule {
  const { plannedLessons: _planned, ...rest } = m;
  const out: CourseModule = { ...rest };
  for (const key of ["code", "outcome", "phase", "requiredEvidence", "threshold"] as const) {
    const v = out[key]?.trim();
    if (v) out[key] = v;
    else delete out[key];
  }
  if (!out.scaffold) delete out.scaffold;
  return out;
}

// ── Helpers for the Course Map page ──────────────────────────────────────────

/** The support level in force for a module: its own, else the nearest earlier module's, else "high". */
export function scaffoldLevelForModule(modules: Pick<CourseModule, "scaffold">[], index: number): ScaffoldLevel {
  for (let i = index; i >= 0; i--) {
    const level = modules[i]?.scaffold;
    if (level) return level;
  }
  return "high";
}

/** A module's estimated minutes: its lessons' structured.minutes plus any planned lessons. Lessons without a time count as 0. */
export function moduleMinutes(m: MapModule, lessonsById: Record<string, { structured?: { minutes?: number } } | undefined>): number {
  const saved = m.lessonIds.reduce((sum, id) => sum + (lessonsById[id]?.structured?.minutes ?? 0), 0);
  return saved + (m.plannedLessons ?? []).reduce((sum, p) => sum + p.minutes, 0);
}

/** "45 min", "2 h" or "7.5 h". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} h`;
}

// ── Pace guide ───────────────────────────────────────────────────────────────
// Courses have no weeks or dates. The pace guide turns module time into a suggested pace, so a
// self-paced student can tell whether they're on track: "at 10 hours a week, finish M03 by about
// week 4". Shown to students, so it uses plain words.

export interface PaceStep {
  /** Hours of work through the end of this module. */
  cumulativeHours: number;
  /** The week, at the planned pace, by which this module should be finished. */
  byWeek: number;
}

/** One step per module. Empty when no weekly study time is set. */
export function paceGuide(moduleMinutesList: number[], hoursPerWeek: number | undefined | null): PaceStep[] {
  if (!hoursPerWeek || hoursPerWeek <= 0) return [];
  let minutes = 0;
  return moduleMinutesList.map(m => {
    minutes += m;
    const hours = minutes / 60;
    return { cumulativeHours: Math.round(hours * 10) / 10, byWeek: Math.max(1, Math.ceil(hours / hoursPerWeek - 1e-9)) };
  });
}

/** "About 60 hours in all. At 10 hours a week, that's about 6 weeks, or about 1 module every 1.5 weeks." */
export function paceSummary(moduleMinutesList: number[], hoursPerWeek: number | undefined | null): string | null {
  const total = moduleMinutesList.reduce((s, m) => s + m, 0);
  if (!total) return null;
  const hours = Math.round((total / 60) * 10) / 10;
  const head = `About ${hours} hours in all.`;
  if (!hoursPerWeek || hoursPerWeek <= 0 || !moduleMinutesList.length) return head;
  const weeks = Math.max(1, Math.ceil(total / 60 / hoursPerWeek - 1e-9));
  const perModule = Math.round((total / 60 / hoursPerWeek / moduleMinutesList.length) * 10) / 10;
  const rate = perModule >= 1 ? `about 1 module every ${perModule} ${perModule === 1 ? "week" : "weeks"}` : `about ${Math.round((1 / perModule) * 10) / 10} modules a week`;
  return `${head} At ${hoursPerWeek} hours a week, that's about ${weeks} ${weeks === 1 ? "week" : "weeks"}, or ${rate}.`;
}

// ── Realism checks ───────────────────────────────────────────────────────────
// Warnings for the course builder when the time plan doesn't hold up. They never block saving, and
// they run on AI drafts the moment they're laid over the map, before anything is saved.

/** A lesson longer than this is too long for one sitting. */
export const MAX_LESSON_MINUTES = 240;
/** A lesson shorter than this is probably too thin to Learn, Practice and Demonstrate. */
export const MIN_LESSON_MINUTES = 20;
/** Weekly study time above this is unlikely for most self-paced students. */
export const MAX_REALISTIC_HOURS_PER_WEEK = 30;

export interface RealismInput {
  /** Per module, the minutes of each lesson in order (saved and planned). null = no time set. */
  lessonMinutes: (number | null)[][];
  paceHoursPerWeek?: number | null;
  targetWeeks?: number | null;
}

/** Where the time plan looks unrealistic. Module-level entries name the module by index. */
export function realismWarnings({ lessonMinutes, paceHoursPerWeek, targetWeeks }: RealismInput): MapGap[] {
  const out: MapGap[] = [];
  const totals = lessonMinutes.map(ls => ls.reduce<number>((s, m) => s + (m ?? 0), 0));
  const totalHours = totals.reduce((s, m) => s + m, 0) / 60;
  const fmtH = (h: number) => `${Math.round(h * 10) / 10} h`;

  lessonMinutes.forEach((ls, i) => {
    const long = ls.filter(m => m !== null && m > MAX_LESSON_MINUTES).length;
    if (long) out.push({ module: i, message: `${long === 1 ? "A lesson is" : `${long} lessons are`} longer than ${MAX_LESSON_MINUTES / 60} hours, too long for one sitting. Consider splitting.` });
    const thin = ls.filter(m => m !== null && m < MIN_LESSON_MINUTES).length;
    if (thin) out.push({ module: i, message: `${thin === 1 ? "A lesson is" : `${thin} lessons are`} under ${MIN_LESSON_MINUTES} minutes, short for Learn, Practice and Demonstrate.` });
    const missing = ls.filter(m => m === null).length;
    if (missing) out.push({ module: i, message: `${missing === 1 ? "A lesson has" : `${missing} lessons have`} no time estimate, so the module's hours and the pace guide are too low.` });
  });

  // A module far bigger than the typical one is usually two skills, or a time estimate gone wrong.
  const sized = totals.filter(t => t > 0).sort((a, b) => a - b);
  if (sized.length >= 3) {
    const median = sized[Math.floor(sized.length / 2)];
    totals.forEach((t, i) => {
      if (t > median * 2.5) out.push({ module: i, message: `About ${fmtH(t / 60)}, more than twice the typical module (${fmtH(median / 60)}). Check the estimates, or split it into two modules.` });
    });
  }

  if (paceHoursPerWeek && paceHoursPerWeek > MAX_REALISTIC_HOURS_PER_WEEK) {
    out.push({ module: null, message: `The pace guide assumes ${paceHoursPerWeek} study hours a week. Most self-paced students manage far less; over ${MAX_REALISTIC_HOURS_PER_WEEK} is unlikely.` });
  }
  if (targetWeeks && totalHours > 0) {
    const needed = totalHours / targetWeeks;
    if (paceHoursPerWeek && needed > paceHoursPerWeek * 1.1) {
      const weeks = Math.ceil(totalHours / paceHoursPerWeek);
      out.push({ module: null, message: `At ${paceHoursPerWeek} hours a week the course takes about ${weeks} weeks, not ${targetWeeks}. Finishing in ${targetWeeks} weeks needs about ${fmtH(needed)} a week. Cut content, raise the weekly hours, or allow more weeks.` });
    } else if (!paceHoursPerWeek && needed > MAX_REALISTIC_HOURS_PER_WEEK) {
      out.push({ module: null, message: `Finishing ${fmtH(totalHours)} of work in ${targetWeeks} weeks needs about ${fmtH(needed)} a week, more than most self-paced students manage.` });
    }
  }
  return out;
}

export interface MapGap {
  /** Index of the module in course order, or null for the whole course. */
  module: number | null;
  message: string;
}

/** What a map still lacks before lessons can be drafted from it. Empty when complete. */
export function mapGaps(modules: CourseModule[]): MapGap[] {
  const gaps: MapGap[] = [];
  if (!modules.length) gaps.push({ module: null, message: "Add at least one module." });
  const codes = new Map<string, number>();
  modules.forEach((m, i) => {
    const code = m.code?.trim();
    if (!code) gaps.push({ module: i, message: "Add a module code." });
    else if (codes.has(code.toLowerCase())) gaps.push({ module: i, message: `Module ${codes.get(code.toLowerCase())! + 1} also uses the code ${code}.` });
    else codes.set(code.toLowerCase(), i);
    if (!m.outcome?.trim()) gaps.push({ module: i, message: "Add the outcome (By the end of this module, you can …)." });
    if (!m.requiredEvidence?.trim()) gaps.push({ module: i, message: "Add the required evidence." });
    if (!m.threshold?.trim()) gaps.push({ module: i, message: "Add the pass threshold." });
  });
  return gaps;
}
