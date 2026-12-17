/**
 * Course maps: a course's weekly modules (code, outcome, weeks, phase, evidence, threshold) and the
 * lessons in each, following the MCA course layout plan (one module per instructional week, each
 * with a measurable outcome and evidence of mastery). Subject-agnostic.
 *
 * The map lives on the course itself (Course.modules and a few CourseSettings fields). This file is
 * client-safe: the draft's shape and rules, week arithmetic for the Course Map page, and how a
 * draft is laid over the modules a course already has. The AI call is in generateCourseMap.ts.
 */
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import type { CourseModule, ScaffoldBand, ScaffoldLevel } from "@/types/course";
import type { LessonInput } from "@/types/lesson";

const text = (max: number) => z.string().trim().min(1).max(max);

export const CourseMapLessonSchema = z.object({
  code: text(20).describe('Lesson identifier shown to students, e.g. "3.2" for week 3, lesson 2.'),
  title: text(60),
  summary: text(240).describe("One or two sentences: what the student learns and does in this lesson."),
  minutes: z.number().int().min(15).max(600).describe("Estimated time for a student working alone, practice included."),
});

export const CourseMapModuleSchema = z.object({
  code: text(20).describe('Module identifier, e.g. "M03".'),
  title: text(60).describe("The week's skill or project milestone."),
  outcome: text(300).describe('Starts "By the end of this week, you can" ("these weeks" for a longer module) and names one measurable skill.'),
  weeks: z.number().int().min(1).max(8).describe("Instructional weeks this module spans. Usually 1."),
  phase: text(60).optional().describe("Optional group of modules that ends in a milestone. Use only for longer courses."),
  requiredEvidence: text(200).describe("What the student produces or demonstrates to show mastery."),
  threshold: text(200).describe('The pass rule, e.g. "Every checklist item met". Pass / not yet, never a percentage grade.'),
  lessons: z.array(CourseMapLessonSchema).min(1).max(7),
});

export const CourseMapSchema = z.object({
  /** Shown on the course's Start Here page. */
  prerequisites: text(300).describe("What a student needs before starting. \"None\" if nothing."),
  courseOutcomes: z.array(text(160)).min(2).max(6).describe("What a student can do after the whole course."),
  modules: z.array(CourseMapModuleSchema).min(1).max(52),
});

export type CourseMapLesson = z.infer<typeof CourseMapLessonSchema>;
export type CourseMapModule = z.infer<typeof CourseMapModuleSchema>;
export type CourseMap = z.infer<typeof CourseMapSchema>;

export interface MapRuleIssue {
  path: PropertyKey[];
  message: string;
}

const OUTCOME_START = /^by the end of (this week|these (two |three |four |\d+ )?weeks|week \d+|weeks \d+)/i;

/**
 * Rules the schema can't express. They go back to the model in the repair turn; a draft that still
 * breaks one after the repair is returned with these as warnings, for the instructor to fix.
 */
export function courseMapIssues(map: CourseMap, input: { weeks: number }): MapRuleIssue[] {
  const issues: MapRuleIssue[] = [];
  const total = map.modules.reduce((n, m) => n + m.weeks, 0);
  if (total !== input.weeks) {
    issues.push({ path: ["modules"], message: `The modules' weeks add up to ${total}; they must add up to exactly ${input.weeks}.` });
  }
  const moduleCodes = new Set<string>();
  const lessonCodes = new Set<string>();
  map.modules.forEach((m, i) => {
    if (moduleCodes.has(m.code)) issues.push({ path: ["modules", i, "code"], message: `Module code "${m.code}" is used twice.` });
    moduleCodes.add(m.code);
    if (!OUTCOME_START.test(m.outcome)) {
      issues.push({ path: ["modules", i, "outcome"], message: 'Start the outcome with "By the end of this week, you can" ("these weeks" for a module longer than one week).' });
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
function mapFields(m: CourseMapModule): Pick<CourseModule, "title" | "code" | "outcome" | "weeks" | "phase" | "requiredEvidence" | "threshold"> {
  return {
    title: m.title,
    code: m.code,
    outcome: m.outcome,
    weeks: m.weeks,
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

/** A module ready to store: planned lessons dropped, blank optional fields and the default week span removed. */
export function toStoredModule(m: MapModule): CourseModule {
  const { plannedLessons: _planned, ...rest } = m;
  const out: CourseModule = { ...rest };
  for (const key of ["code", "outcome", "phase", "requiredEvidence", "threshold"] as const) {
    const v = out[key]?.trim();
    if (v) out[key] = v;
    else delete out[key];
  }
  if (!out.weeks || out.weeks === 1) delete out.weeks;
  return out;
}

// ── Week arithmetic for the Course Map page ──────────────────────────────────

export interface ModuleWeeks {
  /** First instructional week of the module, from 1. */
  start: number;
  /** Last instructional week, inclusive. */
  end: number;
}

/** Week spans for modules in course order. A module with no `weeks` counts as one week. */
export function moduleWeekRanges(modules: Pick<CourseModule, "weeks">[]): ModuleWeeks[] {
  let next = 1;
  return modules.map(m => {
    const span = Math.max(1, m.weeks ?? 1);
    const range = { start: next, end: next + span - 1 };
    next += span;
    return range;
  });
}

export function totalWeeks(modules: Pick<CourseModule, "weeks">[]): number {
  return modules.reduce((sum, m) => sum + Math.max(1, m.weeks ?? 1), 0);
}

/** "Week 3" or "Weeks 3–4". */
export function weekLabel(range: ModuleWeeks): string {
  return range.start === range.end ? `Week ${range.start}` : `Weeks ${range.start}–${range.end}`;
}

/** Adds days to a YYYY-MM-DD date in UTC, so no time zone shifts the day. Null for a malformed date. */
export function addDays(date: string, days: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days)).toISOString().slice(0, 10);
}

/** First and last day of a week span, counting week 1 from the course start date. Null without a valid start date. */
export function weekDates(startDate: string | undefined | null, range: ModuleWeeks): { from: string; to: string } | null {
  if (!startDate) return null;
  const from = addDays(startDate, (range.start - 1) * 7);
  const to = addDays(startDate, range.end * 7 - 1);
  return from && to ? { from, to } : null;
}

/** The scaffold level in force for a week: the band with the latest start on or before it. "high" when none applies. */
export function scaffoldLevelForWeek(bands: ScaffoldBand[] | undefined | null, week: number): ScaffoldLevel {
  let level: ScaffoldLevel = "high";
  let from = 0;
  for (const b of bands ?? []) {
    if (b.fromWeek <= week && b.fromWeek >= from) {
      level = b.level;
      from = b.fromWeek;
    }
  }
  return level;
}

export interface MapGap {
  /** Index of the module in course order, or null for the whole course. */
  module: number | null;
  message: string;
}

/** What a saved map still lacks before it can drive week pages. Empty when complete. */
export function mapGaps(modules: CourseModule[], startDate?: string | null): MapGap[] {
  const gaps: MapGap[] = [];
  if (!modules.length) gaps.push({ module: null, message: "Add at least one module." });
  if (!startDate) gaps.push({ module: null, message: "Set the start date so each week gets its dates." });
  const codes = new Map<string, number>();
  modules.forEach((m, i) => {
    const code = m.code?.trim();
    if (!code) gaps.push({ module: i, message: "Add a module code." });
    else if (codes.has(code.toLowerCase())) gaps.push({ module: i, message: `Module ${codes.get(code.toLowerCase())! + 1} also uses the code ${code}.` });
    else codes.set(code.toLowerCase(), i);
    if (!m.outcome?.trim()) gaps.push({ module: i, message: "Add the outcome (By the end of this week, you can …)." });
    if (!m.requiredEvidence?.trim()) gaps.push({ module: i, message: "Add the required evidence." });
    if (!m.threshold?.trim()) gaps.push({ module: i, message: "Add the pass threshold." });
  });
  return gaps;
}
