/**
 * Exporting a course map as an outline: Start Here, the pace guide, then every module with its
 * outcome, what to hand in, pass rule, support level and time, and its lessons in order.
 *
 * One outline (courseMapOutline) feeds three formats: HTML for the Google Doc (Drive converts it)
 * and for printing, and Markdown for a download. Built from the saved course and lessons only, so
 * every format matches what's stored. Client-safe.
 */
import type { Course, ScaffoldLevel } from "@/types/course";
import type { Lesson } from "@/types/lesson";
import { formatMinutes, paceGuide, paceSummary, scaffoldLevelForModule } from "./courseMap";
import { fnv1a, stableJson } from "./guide";

export const SUPPORT_TEXT: Record<ScaffoldLevel, string> = {
  high: "Full step-by-step instructions",
  medium: "Steps named, with brief guidance",
  low: "The goal and a checklist; you work out the steps",
};

export type MapLesson = Pick<Lesson, "id" | "title" | "structured" | "sections" | "overview">;

export interface OutlineLesson {
  code?: string;
  title: string;
  minutes?: number;
  summary?: string;
}

export interface OutlineModule {
  code?: string;
  title: string;
  phase?: string;
  outcome?: string;
  requiredEvidence?: string;
  threshold?: string;
  support: ScaffoldLevel;
  minutes: number;
  /** Week by which a student at the planned pace finishes this module. */
  byWeek?: number;
  lessons: OutlineLesson[];
}

export interface CourseOutline {
  title: string;
  description?: string;
  prerequisites?: string;
  courseOutcomes: string[];
  retryPolicy?: string;
  pace?: string;
  modules: OutlineModule[];
}

const clean = (s?: string | null) => (s?.trim() ? s.trim() : undefined);

export function courseMapOutline(course: Pick<Course, "title" | "description" | "settings" | "modules">, lessonsById: Record<string, MapLesson | undefined>): CourseOutline {
  const mods = course.modules ?? [];
  const modules: OutlineModule[] = mods.map((m, i) => {
    const lessons = m.lessonIds
      .map(id => lessonsById[id])
      .filter((l): l is MapLesson => !!l)
      .map(l => ({
        code: clean(l.structured?.code),
        title: l.title,
        minutes: l.structured?.minutes,
        summary: clean(l.sections?.lessonOverview) ?? clean(l.overview),
      }));
    return {
      code: clean(m.code),
      title: m.title,
      phase: clean(m.phase),
      outcome: clean(m.outcome),
      requiredEvidence: clean(m.requiredEvidence),
      threshold: clean(m.threshold),
      support: scaffoldLevelForModule(mods, i),
      minutes: lessons.reduce((s, l) => s + (l.minutes ?? 0), 0),
      lessons,
    };
  });
  const minutes = modules.map(m => m.minutes);
  const pace = paceGuide(minutes, course.settings?.paceHoursPerWeek);
  pace.forEach((step, i) => (modules[i].byWeek = step.byWeek));
  return {
    title: course.title,
    description: clean(course.description),
    prerequisites: clean(course.settings?.prerequisites),
    courseOutcomes: (course.settings?.courseOutcomes ?? []).map(o => o.trim()).filter(Boolean),
    retryPolicy: clean(course.settings?.retryPolicy),
    pace: paceSummary(minutes, course.settings?.paceHoursPerWeek) ?? undefined,
    modules,
  };
}

/** Everything the exported outline shows, so the Course Map page can say when the Doc is out of date. */
export function courseMapFingerprint(outline: CourseOutline): string {
  return fnv1a(stableJson(outline));
}

const moduleHeading = (m: OutlineModule) => `${m.code ? `${m.code} · ` : ""}${m.title}`;
const lessonLine = (l: OutlineLesson) => `${l.code ? `${l.code} ` : ""}${l.title}${l.minutes ? ` (${formatMinutes(l.minutes)})` : ""}`;
const timeLine = (m: OutlineModule) =>
  [m.minutes ? `About ${formatMinutes(m.minutes)}` : null, m.byWeek ? `on pace, done by about week ${m.byWeek}` : null].filter(Boolean).join(", ");

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** HTML for the Google Doc and for printing. */
export function courseMapHtml(o: CourseOutline): string {
  const out: string[] = [`<h1>${esc(o.title)}: Course Map</h1>`];
  if (o.description) out.push(`<p>${esc(o.description)}</p>`);
  out.push("<h2>Start Here</h2>");
  if (o.courseOutcomes.length) out.push("<p><b>By the end of this course, you can:</b></p>", `<ul>${o.courseOutcomes.map(c => `<li>${esc(c)}</li>`).join("")}</ul>`);
  if (o.prerequisites) out.push(`<p><b>Before you start:</b> ${esc(o.prerequisites)}</p>`);
  if (o.pace) out.push(`<p><b>Pace:</b> ${esc(o.pace)}</p>`);
  if (o.retryPolicy) out.push(`<p><b>Grading and retries:</b> ${esc(o.retryPolicy)}</p>`);
  out.push("<h2>Modules</h2>");
  let phase: string | undefined;
  for (const m of o.modules) {
    if (m.phase && m.phase !== phase) out.push(`<h2>${esc(m.phase)}</h2>`);
    phase = m.phase;
    out.push(`<h3>${esc(moduleHeading(m))}</h3>`);
    if (m.outcome) out.push(`<p><b>${esc(m.outcome)}</b></p>`);
    const facts = [
      m.requiredEvidence ? `<li><b>What you hand in:</b> ${esc(m.requiredEvidence)}</li>` : "",
      m.threshold ? `<li><b>To pass:</b> ${esc(m.threshold)}</li>` : "",
      `<li><b>Support:</b> ${esc(SUPPORT_TEXT[m.support])}</li>`,
      timeLine(m) ? `<li><b>Time:</b> ${esc(timeLine(m))}</li>` : "",
    ].join("");
    out.push(`<ul>${facts}</ul>`);
    if (m.lessons.length) {
      out.push(`<ol>${m.lessons.map(l => `<li>${esc(lessonLine(l))}${l.summary ? `<br>${esc(l.summary)}` : ""}</li>`).join("")}</ol>`);
    }
  }
  return `<html><head><meta charset="utf-8"><title>${esc(o.title)}: Course Map</title></head><body>${out.join("\n")}</body></html>`;
}

/** Markdown for a download, or to paste anywhere that takes Markdown. */
export function courseMapMarkdown(o: CourseOutline): string {
  const out: string[] = [`# ${o.title}: Course Map`, ""];
  if (o.description) out.push(o.description, "");
  out.push("## Start Here", "");
  if (o.courseOutcomes.length) out.push("**By the end of this course, you can:**", "", ...o.courseOutcomes.map(c => `- ${c}`), "");
  if (o.prerequisites) out.push(`**Before you start:** ${o.prerequisites}`, "");
  if (o.pace) out.push(`**Pace:** ${o.pace}`, "");
  if (o.retryPolicy) out.push(`**Grading and retries:** ${o.retryPolicy}`, "");
  out.push("## Modules", "");
  let phase: string | undefined;
  for (const m of o.modules) {
    if (m.phase && m.phase !== phase) out.push(`## ${m.phase}`, "");
    phase = m.phase;
    out.push(`### ${moduleHeading(m)}`, "");
    if (m.outcome) out.push(`**${m.outcome}**`, "");
    if (m.requiredEvidence) out.push(`- **What you hand in:** ${m.requiredEvidence}`);
    if (m.threshold) out.push(`- **To pass:** ${m.threshold}`);
    out.push(`- **Support:** ${SUPPORT_TEXT[m.support]}`);
    if (timeLine(m)) out.push(`- **Time:** ${timeLine(m)}`);
    out.push("");
    m.lessons.forEach((l, i) => {
      out.push(`${i + 1}. ${lessonLine(l)}`);
      if (l.summary) out.push(`   ${l.summary}`);
    });
    if (m.lessons.length) out.push("");
  }
  return out.join("\n").trimEnd() + "\n";
}
