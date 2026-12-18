/**
 * AI drafting of a course map, with the caller's own Anthropic key.
 *
 * Same call shape as lib/deck/generate.ts: the JSON Schema goes in the system prompt, the reply is
 * checked against CourseMapSchema and courseMapIssues(), and a reply that breaks a rule gets one
 * repair turn. Drafting never saves anything: the instructor reviews and edits the draft on the
 * Course Map page first.
 */
import Anthropic from "@anthropic-ai/sdk";
import { toStructuredOutputSchema } from "@/lib/deck/wireSchema";
import { describeIssues, extractJson } from "@/lib/deck/generate";
import { DEFAULT_MODEL, getAiModel, type ClaudeModelId } from "@/lib/aiModels";
import { describeProgram, type ProgramContext } from "@/lib/programContext";
import { STUDENT_LEVEL_GUIDANCE, type StudentLevel } from "@/lib/studentLevel";
import { CourseMapSchema, TOTAL_HOURS_TOLERANCE, courseMapIssues, type CourseMap } from "./courseMap";

export interface CourseMapInput {
  courseTitle: string;
  program?: Partial<ProgramContext>;
  studentLevel?: StudentLevel;
  /** The course's Grade Level, e.g. "Adult learners". */
  audience?: string;
  /** The course description from Course Settings. */
  description?: string;
  /** Default Sources from Course Settings, one URL per line. */
  sources?: string;
  /** Modules the course already has, so the draft can keep their codes and topics. */
  existingModules?: { code?: string; title: string }[];
  /** Total student hours for the whole course. The model sizes modules and lessons to fit it. */
  totalHours?: number;
  /** Optional override: exact number of modules. Absent = sized from the total hours. */
  modules?: number;
  /** Optional override: typical lessons per module. Absent = the model decides. */
  lessonsPerModule?: number;
  /** What the course calls its students, e.g. "Technologist". */
  learnerTerm?: string;
  /** The instructor's own goals, required topics, source material or constraints. */
  notes?: string;
  model?: ClaudeModelId;
}

export const COURSE_MAP_SYSTEM_PROMPT = `You plan courses for a nonprofit academy. You draft a course map: the course's modules and the lessons in each. The course can be in any subject; take the subject, audience and level from what you're given and use that field's own vocabulary.

How the academy structures every course:
- A course holds modules. A module is one skill or topic. A module holds the lessons that teach that skill, in order.
- Courses are self-paced and have no weeks or dates. Never mention weeks, days, class sessions or deadlines.
- Each module has one measurable outcome, written "By the end of this module, you can …", naming a skill a person could watch the student do. Never "understand" or "learn about".
- Each module names its evidence of mastery (what the student produces or demonstrates) and a pass rule. Assessment is pass / not yet against a checklist, with unlimited resubmission. Never percentages or letter grades.
- Each module has a support level for its lessons: high (full step-by-step detail), medium (steps named with brief guidance), low (goal and checklist only). Start high and lower it as students gain skill; keep it level or falling through the course.
- Every lesson follows Learn → Practice → Demonstrate, and every lesson must work fully self-paced: a student alone, with no instructor, can complete it.
- Order modules so each builds on the last. Introduce a skill before any lab depends on it, and bring earlier skills back in later modules rather than practising them only once.
- The last module usually pulls the course together in a project the student can show. Longer courses can group modules into phases that each end in a milestone.
- Module codes are "M" plus a two-digit module number (M01, M02, …). Lesson codes are the module number, a dot and the lesson number (1.1, 1.2, 2.1).
- A lesson's minutes cover reading, practice and the lab for a student working alone. Keep each lesson to one sitting: 30 to 240 minutes. Keep modules of similar size; split a module that would be more than twice the size of the others.

Stay accurate and current for the subject. Match depth to the student level. If the instructor's notes name required topics or source material, cover them.`;

export function buildCourseMapMessage(input: CourseMapInput): string {
  const parts = [
    `Course: ${input.courseTitle}`,
    describeProgram(input.program) ? `Program: ${describeProgram(input.program)}` : null,
    input.audience ? `Audience: ${input.audience}` : null,
    input.description?.trim() ? `Description: ${input.description.trim()}` : null,
    input.studentLevel ? `Student level: ${input.studentLevel}. ${STUDENT_LEVEL_GUIDANCE[input.studentLevel]}` : null,
    describeSize(input),
    input.learnerTerm ? `Students are called "${input.learnerTerm}".` : null,
    input.existingModules?.length
      ? `The course already has these modules, in order. Keep their codes and topics where they fit:\n${input.existingModules.map(m => `- ${m.code ? `${m.code} ` : ""}${m.title}`).join("\n")}`
      : null,
    input.sources?.trim() ? `Reference sources:\n${input.sources.trim()}` : null,
    input.notes?.trim() ? `Instructor notes:\n<notes>\n${input.notes.trim()}\n</notes>` : null,
    "Draft the course map.",
  ];
  return parts.filter(Boolean).join("\n\n");
}

function describeSize(input: Pick<CourseMapInput, "totalHours" | "modules" | "lessonsPerModule">): string {
  const total = input.totalHours
    ? `The whole course is about ${input.totalHours} student hours: the lessons' minutes must add up to within ${Math.round(TOTAL_HOURS_TOLERANCE * 100)}% of that.`
    : null;
  const modules = input.modules
    ? `Exactly ${input.modules} ${input.modules === 1 ? "module" : "modules"}.`
    : input.totalHours
      ? "Choose the number of modules and lessons that fits that time and the subject at this level, with modules of similar size."
      : "Choose the number of modules the subject needs at this level.";
  const lessons = input.lessonsPerModule ? `About ${input.lessonsPerModule} lessons per module.` : null;
  return `Size: ${[total, modules, lessons].filter(Boolean).join(" ")}`;
}

export interface GenerateCourseMapResult {
  map: CourseMap;
  /** Rules the draft still breaks after the repair turn, for the instructor to fix while reviewing. Empty when it passed. */
  warnings: string[];
  model: ClaudeModelId;
  attempts: number;
  usage: { input: number; output: number };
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
): Promise<GenerateCourseMapResult> {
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
    if (parsed?.success && problems!.length === 0) return { map: parsed.data, warnings: [], model, attempts: attempt, usage };

    if (attempt === 2) {
      // A draft that fits the schema but still bends a rule (weeks off by one, an outcome worded
      // differently) is still worth reviewing: the instructor edits every field before saving.
      if (parsed?.success) return { map: parsed.data, warnings: problems!.map(p => p.message), model, attempts: attempt, usage };
      throw new CourseMapGenerationError("The course map still didn't match the format after a retry. Try again.", "invalid");
    }
    const list = problems ? describeIssues(problems, json) : "- The response wasn't valid JSON.";
    messages.push(
      { role: "assistant", content: message.content.filter(b => b.type === "text") },
      { role: "user", content: `Some fields break the rules:\n${list}\n\nReturn the whole course map again with only these fixed.` },
    );
  }
  throw new CourseMapGenerationError("Generation failed.", "invalid");
}
