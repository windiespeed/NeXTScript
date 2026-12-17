/**
 * Course map drafting: the AI proposes a course's weekly modules and the lessons in each, following
 * the MCA course layout plan (one module per instructional week, each with a measurable outcome and
 * evidence of mastery; Learn → Practice → Demonstrate). Subject-agnostic: the course's own settings
 * say what it teaches.
 *
 * Drafting never saves anything. The instructor reviews the draft, then applies it, which appends
 * modules and lesson stubs to the course (planCourseMapApply below). Nothing existing is changed.
 *
 * Same call shape as lib/deck/generate.ts: the JSON Schema goes in the system prompt, the reply is
 * checked against CourseMapSchema, and a reply that breaks a rule gets one repair turn.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import { toStructuredOutputSchema } from "@/lib/deck/wireSchema";
import { describeIssues, extractJson } from "@/lib/deck/generate";
import { DEFAULT_MODEL, getAiModel, type ClaudeModelId } from "@/lib/aiModels";
import { describeProgram, type ProgramContext } from "@/lib/programContext";
import { STUDENT_LEVEL_GUIDANCE, type StudentLevel } from "@/lib/studentLevel";
import type { CourseModule } from "@/types/course";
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
  outcome: text(300).describe('Starts "By the end of this week, you can" and names one measurable skill.'),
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

export interface CourseMapInput {
  courseTitle: string;
  /** The course's own description. */
  description?: string;
  /** Course Settings' Default Sources: reference URLs, one per line. */
  sources?: string;
  program?: Partial<ProgramContext>;
  studentLevel?: StudentLevel;
  /** The course's Grade Level, e.g. "Adult learners". */
  audience?: string;
  /** Instructional weeks in the course. The modules' weeks must add up to this. */
  weeks: number;
  lessonsPerWeek: number;
  /** Student hours per week, live and independent together. */
  hoursPerWeek?: number;
  /** What the course calls its students, e.g. "Technologist". */
  learnerTerm?: string;
  /** The instructor's own goals, required topics, source material or constraints. */
  notes?: string;
  model?: ClaudeModelId;
}

export const COURSE_MAP_SYSTEM_PROMPT = `You plan courses for a nonprofit academy. You draft a course map: the course's weekly modules and the lessons in each. The course can be in any subject; take the subject, audience and level from what you're given and use that field's own vocabulary.

How the academy structures every course:
- One module per instructional week. A module may span more than one week only when its skill truly needs it; say so with "weeks". The modules' weeks must add up to exactly the course's number of weeks.
- Each module has one measurable outcome, written "By the end of this week, you can …", naming a skill a person could watch the student do. Never "understand" or "learn about".
- Each module names its evidence of mastery (what the student produces or demonstrates) and a pass rule. Assessment is pass / not yet against a checklist, with unlimited resubmission. Never percentages or letter grades.
- Every lesson follows Learn → Practice → Demonstrate, and every lesson must work fully self-paced: a student alone, with no instructor, can complete it.
- Order modules so each builds on the last. Introduce a skill before any lab depends on it, and bring earlier skills back in later weeks rather than practising them only once.
- The last week usually pulls the course together in a project the student can show.
- Lesson codes are "<week>.<lesson>" (for example 3.2). Module codes are "M" plus a two-digit week number (for example M03).
- Size lessons to the time given. A lesson's minutes cover reading, practice and the lab.

Stay accurate and current for the subject. Match depth to the student level. If the instructor's notes name required topics or source material, cover them.`;

export function buildCourseMapMessage(input: CourseMapInput): string {
  const parts = [
    `Course: ${input.courseTitle}`,
    input.description?.trim() ? `Course description:\n${input.description.trim()}` : null,
    describeProgram(input.program) ? `Program: ${describeProgram(input.program)}` : null,
    input.audience ? `Audience: ${input.audience}` : null,
    input.studentLevel ? `Student level: ${input.studentLevel}. ${STUDENT_LEVEL_GUIDANCE[input.studentLevel]}` : null,
    `Length: ${input.weeks} instructional weeks, ${input.lessonsPerWeek} lessons per week${input.hoursPerWeek ? `, about ${input.hoursPerWeek} student hours per week` : ""}.`,
    input.learnerTerm ? `Students are called "${input.learnerTerm}".` : null,
    input.sources?.trim() ? `Reference sources to base the course on (one per line):\n${input.sources.trim()}` : null,
    input.notes?.trim() ? `Instructor notes:\n<notes>\n${input.notes.trim()}\n</notes>` : null,
    "Draft the course map.",
  ];
  return parts.filter(Boolean).join("\n\n");
}

/** Rules the schema can't express. Returned as issues so the repair turn can name them. */
export function courseMapIssues(map: CourseMap, input: Pick<CourseMapInput, "weeks">): { path: PropertyKey[]; message: string }[] {
  const issues: { path: PropertyKey[]; message: string }[] = [];
  const total = map.modules.reduce((n, m) => n + m.weeks, 0);
  if (total !== input.weeks) {
    issues.push({ path: ["modules"], message: `The modules' weeks add up to ${total}; they must add up to exactly ${input.weeks}.` });
  }
  const codes = new Set<string>();
  map.modules.forEach((m, i) => {
    if (!/^by the end of this week, you can/i.test(m.outcome)) {
      issues.push({ path: ["modules", i, "outcome"], message: 'Start the outcome with "By the end of this week, you can".' });
    }
    m.lessons.forEach((l, j) => {
      if (codes.has(l.code)) issues.push({ path: ["modules", i, "lessons", j, "code"], message: `Lesson code "${l.code}" is used twice.` });
      codes.add(l.code);
    });
  });
  return issues;
}

export class CourseMapGenerationError extends Error {
  constructor(message: string, readonly reason: "refusal" | "max_tokens" | "invalid") {
    super(message);
    this.name = "CourseMapGenerationError";
  }
}

let systemPrompt: string | undefined;
export function courseMapSystemPrompt(): string {
  systemPrompt ??= `${COURSE_MAP_SYSTEM_PROMPT}

Output format: reply with a single JSON object and nothing else (no prose, no markdown code fence). It must match this JSON Schema exactly, including every field marked required and the limits written in each description:
${JSON.stringify(toStructuredOutputSchema(CourseMapSchema))}`;
  return systemPrompt;
}

function textOf(message: Anthropic.Message): string {
  return message.content.map(b => (b.type === "text" ? b.text : "")).join("");
}

export async function generateCourseMap(
  apiKey: string,
  input: CourseMapInput,
  client = new Anthropic({ apiKey }),
): Promise<{ map: CourseMap; model: ClaudeModelId; attempts: number; usage: { input: number; output: number } }> {
  const model: ClaudeModelId = input.model ?? (DEFAULT_MODEL.anthropic as ClaudeModelId);
  const effort = getAiModel(model).effort ?? "high";
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: buildCourseMapMessage(input) }];
  const usage = { input: 0, output: 0 };

  for (let attempt = 1; attempt <= 2; attempt++) {
    const message = await client.messages
      .stream({ model, max_tokens: 64000, system: courseMapSystemPrompt(), output_config: { effort }, messages })
      .finalMessage();
    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;

    if (message.stop_reason === "refusal") {
      throw new CourseMapGenerationError("The model declined to draft this course. Try rewording the notes.", "refusal");
    }
    if (message.stop_reason === "max_tokens") {
      throw new CourseMapGenerationError("The course map was too long to finish. Try fewer weeks or lessons per week.", "max_tokens");
    }

    let json: unknown;
    try {
      json = JSON.parse(extractJson(textOf(message)));
    } catch {
      json = undefined;
    }
    const parsed = json === undefined ? null : CourseMapSchema.safeParse(json);
    const problems = parsed?.success ? courseMapIssues(parsed.data, input) : parsed ? parsed.error.issues : null;
    if (parsed?.success && problems!.length === 0) return { map: parsed.data, model, attempts: attempt, usage };

    if (attempt === 2) {
      throw new CourseMapGenerationError("The course map still broke the rules after a retry. Try again.", "invalid");
    }
    const list = problems ? describeIssues(problems, json) : "- The response wasn't valid JSON.";
    messages.push(
      { role: "assistant", content: message.content.filter(b => b.type === "text") },
      { role: "user", content: `Some fields break the rules:\n${list}\n\nReturn the whole course map again with only these fixed.` },
    );
  }
  throw new CourseMapGenerationError("Generation failed.", "invalid");
}

// ── Applying a reviewed map to a course ─────────────────────────────────────

/** A lesson stub ready for store.create(): title, summary, code and time; everything else empty. */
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

/** The new module record for a map module, given the ids its lessons were created with. */
export function moduleFromMap(m: CourseMapModule, lessonIds: string[]): CourseModule {
  return {
    id: uuidv4(),
    title: m.title,
    lessonIds,
    code: m.code,
    outcome: m.outcome,
    weeks: m.weeks,
    ...(m.phase ? { phase: m.phase } : {}),
    requiredEvidence: m.requiredEvidence,
    threshold: m.threshold,
  };
}
