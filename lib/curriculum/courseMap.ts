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
/** How far the draft's total lesson time may stray from the requested course length. */
export const TOTAL_HOURS_TOLERANCE = 0.15;

export function courseMapIssues(map: CourseMap, input: { modules?: number; totalHours?: number }): MapRuleIssue[] {
  const issues: MapRuleIssue[] = [];
  if (input.modules && map.modules.length !== input.modules) {
    issues.push({ path: ["modules"], message: `The map has ${map.modules.length} modules; it must have exactly ${input.modules}.` });
  }
  if (input.totalHours) {
    const hours = map.modules.reduce((s, m) => s + m.lessons.reduce((t, l) => t + l.minutes, 0), 0) / 60;
    if (Math.abs(hours - input.totalHours) > input.totalHours * TOTAL_HOURS_TOLERANCE) {
      const rounded = Math.round(hours * 10) / 10;
      issues.push({
        path: ["modules"],
        message: `The lessons add up to ${rounded} hours; the course should total about ${input.totalHours} hours. ${hours > input.totalHours ? "Cut or shorten lessons" : "Add or lengthen lessons"} to get within ${Math.round(TOTAL_HOURS_TOLERANCE * 100)}%.`,
      });
    }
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

/**
 * Paces to offer when the map has lesson times but no pace yet (for example after an AI draft sized
 * from scope alone): the weeks it would take at a few common weekly study times. If the instructor
 * already chose study hours a week, only that one is offered.
 */
export function suggestPaces(totalMinutes: number, hoursPerWeek?: number | null): { hoursPerWeek: number; weeks: number }[] {
  if (totalMinutes <= 0) return [];
  const options = hoursPerWeek ? [hoursPerWeek] : [5, 10, 15];
  return options.map(h => ({ hoursPerWeek: h, weeks: Math.max(1, Math.ceil(totalMinutes / 60 / h - 1e-9)) }));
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

/** A lesson longer than this is too long for one sitting. Keep in step with the map prompt's 30–240 minutes. */
export const MAX_LESSON_MINUTES = 240;
/** A lesson shorter than this is probably too thin to Learn, Practice and Demonstrate. */
export const MIN_LESSON_MINUTES = 20;
/** Weekly study time above this is unlikely for most self-paced students. */
export const MAX_REALISTIC_HOURS_PER_WEEK = 30;

export interface RealismLesson {
  /** Lesson code shown to students, e.g. "2.3". */
  code?: string | null;
  title: string;
  /** null = no time estimate yet. */
  minutes: number | null;
}

export interface RealismInput {
  /** Per module in course order, its lessons in order (saved and planned). */
  modules: { code?: string | null; lessons: RealismLesson[] }[];
  paceHoursPerWeek?: number | null;
  targetWeeks?: number | null;
}

const hrs = (minutes: number) => `${Math.round((minutes / 60) * 10) / 10} h`;
const time = (minutes: number) => (minutes < 60 ? `${minutes} min` : hrs(minutes));
const lessonName = (l: RealismLesson) => (l.code?.trim() ? l.code.trim() : `"${l.title}"`);
const listNames = (ls: RealismLesson[]) =>
  ls.length === 1 ? lessonName(ls[0]) : `${ls.slice(0, -1).map(lessonName).join(", ")} and ${lessonName(ls[ls.length - 1])}`;
/** "3.4–3.6" for a run of coded lessons, else a list. */
const rangeNames = (ls: RealismLesson[]) =>
  ls.length > 2 && ls[0].code && ls[ls.length - 1].code ? `${ls[0].code}–${ls[ls.length - 1].code}` : listNames(ls);

/**
 * Where the time plan looks unrealistic, each with a concrete fix: which lesson to split or merge,
 * which lessons to move to a new module, or the weekly hours and weeks that would make it fit.
 */
export function realismWarnings({ modules, paceHoursPerWeek, targetWeeks }: RealismInput): MapGap[] {
  const out: MapGap[] = [];
  const totals = modules.map(m => m.lessons.reduce((s, l) => s + (l.minutes ?? 0), 0));
  const totalMinutes = totals.reduce((s, m) => s + m, 0);
  const timed = modules.flatMap(m => m.lessons).filter(l => l.minutes);
  const avgLesson = timed.length ? totalMinutes / timed.length : 0;

  modules.forEach((m, i) => {
    m.lessons.forEach((l, j) => {
      if (l.minutes !== null && l.minutes > MAX_LESSON_MINUTES) {
        const parts = Math.ceil(l.minutes / MAX_LESSON_MINUTES);
        out.push({ module: i, message: `Lesson ${lessonName(l)} (${time(l.minutes)}) is too long for one sitting. Split it into ${parts} lessons of about ${time(Math.round(l.minutes / parts))} each.` });
      }
      if (l.minutes !== null && l.minutes < MIN_LESSON_MINUTES) {
        const neighbour = m.lessons[j - 1] ?? m.lessons[j + 1];
        const fix = neighbour ? `Merge it into ${lessonName(neighbour)}, or add practice to bring it to at least ${MIN_LESSON_MINUTES} min.` : `Add practice to bring it to at least ${MIN_LESSON_MINUTES} min.`;
        out.push({ module: i, message: `Lesson ${lessonName(l)} (${time(l.minutes)}) is short for Learn, Practice and Demonstrate. ${fix}` });
      }
    });
    const missing = m.lessons.filter(l => l.minutes === null);
    if (missing.length) {
      out.push({ module: i, message: `${listNames(missing)} ${missing.length === 1 ? "has" : "have"} no time estimate, so this module's hours and the pace guide are too low. Add ${missing.length === 1 ? "a time" : "times"} to ${missing.length === 1 ? "it" : "them"}.` });
    }
  });

  // A module far bigger than the typical one is usually two skills, or a time estimate gone wrong.
  const sized = totals.filter(t => t > 0).sort((a, b) => a - b);
  if (sized.length >= 3) {
    const median = sized[Math.floor(sized.length / 2)];
    modules.forEach((m, i) => {
      const t = totals[i];
      if (t <= median * 2.5) return;
      // Keep lessons until the module reaches about the typical size; suggest moving the rest.
      let kept = 0;
      let cut = 0;
      while (cut < m.lessons.length && (cut === 0 || kept + (m.lessons[cut].minutes ?? 0) <= median * 1.25)) {
        kept += m.lessons[cut].minutes ?? 0;
        cut++;
      }
      const moved = m.lessons.slice(cut);
      const fix = moved.length
        ? `Move ${rangeNames(moved)} (about ${hrs(t - kept)}) to a new module, leaving ${m.code?.trim() || "this module"} at about ${hrs(kept)}.`
        : "Check the lesson estimates, or split its biggest lesson.";
      out.push({ module: i, message: `About ${hrs(t)}, more than twice the typical module (${hrs(median)}). ${fix}` });
    });
  }

  if (paceHoursPerWeek && paceHoursPerWeek > MAX_REALISTIC_HOURS_PER_WEEK && totalMinutes > 0) {
    const weeks = Math.ceil(totalMinutes / 60 / 15);
    out.push({ module: null, message: `The pace guide assumes ${paceHoursPerWeek} study hours a week, more than most self-paced students manage. At 15 hours a week the course takes about ${weeks} weeks.` });
  }
  if (targetWeeks && totalMinutes > 0) {
    const neededPerWeek = Math.ceil(totalMinutes / 60 / targetWeeks);
    if (paceHoursPerWeek && totalMinutes / 60 / targetWeeks > paceHoursPerWeek * 1.1) {
      const weeks = Math.ceil(totalMinutes / 60 / paceHoursPerWeek);
      const excess = totalMinutes - paceHoursPerWeek * 60 * targetWeeks;
      const lessonsToCut = avgLesson ? Math.ceil(excess / avgLesson) : 0;
      out.push({
        module: null,
        message:
          `At ${paceHoursPerWeek} h/week the course takes about ${weeks} weeks, not ${targetWeeks}. ` +
          `Raise the pace to ${neededPerWeek} h/week, allow ${weeks} weeks, or cut about ${hrs(excess)} of content${lessonsToCut ? ` (about ${lessonsToCut} ${lessonsToCut === 1 ? "lesson" : "lessons"})` : ""}.`,
      });
    } else if (!paceHoursPerWeek && neededPerWeek > MAX_REALISTIC_HOURS_PER_WEEK) {
      const weeks = Math.ceil(totalMinutes / 60 / 15);
      out.push({ module: null, message: `Finishing ${hrs(totalMinutes)} of work in ${targetWeeks} weeks needs about ${neededPerWeek} h/week, more than most self-paced students manage. Allow about ${weeks} weeks (15 h/week), or cut content.` });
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
