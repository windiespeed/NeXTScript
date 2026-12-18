/**
 * AI drafting of one lesson's full structured content, with the caller's own Anthropic key.
 *
 * Same call shape as generateCourseMap.ts: the JSON Schema goes in the system prompt, the reply is
 * checked the way the lesson import script checks a lesson file (checkStructured) plus the draft's
 * own rules (draftIssues), and a reply that breaks a rule gets one repair turn. Drafting never saves
 * anything: the instructor reviews the draft and saving goes through mergeDraft().
 */
import Anthropic from "@anthropic-ai/sdk";
import { toStructuredOutputSchema } from "@/lib/deck/wireSchema";
import { describeIssues, extractJson } from "@/lib/deck/generate";
import { DEFAULT_MODEL, getAiModel, type ClaudeModelId } from "@/lib/aiModels";
import { describeProgram } from "@/lib/programContext";
import { STUDENT_LEVEL_GUIDANCE } from "@/lib/studentLevel";
import type { StructuredLesson } from "./schema";
import {
  LessonDraftSchema,
  checkStructured,
  draftIssues,
  fadeLevel,
  type LessonDraft,
  type LessonDraftContext,
} from "./lessonDraft";

export const LESSON_DRAFT_SYSTEM_PROMPT = `You write lessons for a nonprofit academy. You draft one lesson's full content from the course map: its objectives, teaching blocks, progress checks, troubleshooting, lab and quiz. The course can be in any subject; use that field's own vocabulary and current, accurate practice.

How the academy runs every lesson:
- Every lesson is completed fully self-paced: a student alone, with no instructor, must be able to finish it from what you write. An instructor may be present early in the course and teaches from the same material, using instructorNotes.
- Learn → Practice → Demonstrate. Teaching blocks are Learn (each block becomes one slide and one part of the student guide). The lab is Practice and Demonstrate.
- The lesson serves its module's outcome. Its lab produces part of, or practice toward, the module's required evidence, judged by the module's pass rule.
- Assessment is pass / not yet against a checklist, with unlimited resubmission. Never points, percentages or letter grades. Every rubric criterion is something a reviewer can see is met or not.

What each part must do:
- objectives: 3 to 5 things the student can do by the end, each one observable ("Connect every input to a visible label"), never "understand" or "learn about". Short lowercase-hyphen ids.
- blocks: 3 to 8 teaching blocks in teaching order. Use the block type that fits: concept for an idea, code for a worked example (only when the subject has code), steps for a procedure, compare for two legitimate options, pitfalls for things that are actually wrong, table, cards, callout for one key rule. Keep every slide-bound field within its stated limit.
- progressChecks: after the blocks where a student could go wrong, a test they run on their own work: what to do, what they should see, and what to do if they don't. afterBlock is the id of a block in this lesson.
- troubleshooting: 3 to 6 entries indexed by what the student notices (the symptom), then cause and fix. Mark notActuallyBroken for things that look wrong but are expected.
- lab: one lab. brief, minutes that fit inside the lesson's time, materials the student needs before starting, numbered tasks, doneWhen items the student can check alone, a sample describing what a finished deliverable looks like, submitTo saying what to submit and where, a rubric of pass / not yet criteria (check "manual" unless a script could check it; an "auto" criterion names its checker, and a criterion met by finishing the lesson's NeXTBox coding exercises is "auto" with checker "nextbox"), and an optional stretch.
- quiz.perLesson: 3 to 5 questions on this lesson. quiz.spacedReview: 2 or 3 questions on the previous lesson (none for the course's first lesson). Every option, right or wrong, has its own explanation: for a wrong option, why it's wrong and what the student likely misunderstood; for the right one, why it's right. On a self-paced day that explanation is the instructor. 3 or 4 options per question. answerId is the id of the right option. Vary which option is right.
- Point each objective at something that checks it: at least one quiz question or rubric criterion names it in objectiveRef.
- selfCheck: 2 to 4 end-of-lesson retrieval questions the student answers from memory.
- nextLessonTeaser: one or two sentences leading into the next lesson, when there is one.
- instructorNotes: facilitation notes, what to demonstrate live (and what to break on purpose), and where students predictably get stuck.
- minutes: the lesson's time, practice and lab included. A lesson is one sitting (30 to 240 minutes). Use the given time exactly when there is one, and size every part to fit it.

Support level (how much the materials give away in this module):
- high: walk through every step, show complete worked examples, give starter files.
- medium: show the pattern once, then give goals with hints; partial starter files.
- low: state the goal, constraints and doneWhen; the student decides the steps.

Skill fade: tag a lab task with a skill id (lowercase-hyphen, e.g. "link-stylesheet") when it practises a reusable skill. Reuse the course's existing skill ids where they fit. Write each tagged task at the detail level its skill has reached: "full" spells out every step, "brief" gives a one-line reminder, "named" names the skill only ("Link your stylesheet."). A new skill starts at "full".

Write to the student directly, in plain words. Do not invent links; refer to sources by name unless a URL was given.`;

let systemPrompt: string | undefined;
export function lessonDraftSystemPrompt(): string {
  systemPrompt ??= `${LESSON_DRAFT_SYSTEM_PROMPT}

Output format: reply with a single JSON object and nothing else (no prose, no markdown code fence). It must match this JSON Schema exactly, including every field marked required and the limits written in each description:
${JSON.stringify(toStructuredOutputSchema(LessonDraftSchema))}`;
  return systemPrompt;
}

export function buildLessonDraftMessage(ctx: LessonDraftContext, notes?: string): string {
  const m = ctx.module;
  const skills = ctx.skillUses.length
    ? `Skills this course has already tagged, with the detail level their next use gets:\n${ctx.skillUses
        .map(s => `- ${s.id}: used ${s.uses} time${s.uses === 1 ? "" : "s"} → ${fadeLevel(s.uses, ctx.fade)}`)
        .join("\n")}`
    : "No skills are tagged in earlier lessons yet; every skill starts at full detail.";
  const existing = Object.keys(ctx.existing).length
    ? `The lesson already has these parts, which will be kept. Write the other parts to fit them (progress checks follow these block ids if blocks are listed, quiz and rubric objectiveRefs use these objective ids if objectives are listed), and still return every part:\n${JSON.stringify(ctx.existing)}`
    : null;

  const parts = [
    `Course: ${ctx.courseTitle}`,
    ctx.description ? `Course description:\n${ctx.description}` : null,
    describeProgram(ctx.program) ? `Program: ${describeProgram(ctx.program)}` : null,
    ctx.audience ? `Audience: ${ctx.audience}` : null,
    ctx.studentLevel ? `Student level: ${ctx.studentLevel}. ${STUDENT_LEVEL_GUIDANCE[ctx.studentLevel]}` : null,
    ctx.learnerTerm || ctx.instructorTerm
      ? `The course calls students "${ctx.learnerTerm ?? "students"}" and instructors "${ctx.instructorTerm ?? "instructors"}".`
      : null,
    m
      ? [
          `Module ${m.code ? `${m.code} ` : ""}"${m.title}".`,
          m.outcome ? `Outcome: ${m.outcome}` : null,
          m.requiredEvidence ? `Required evidence: ${m.requiredEvidence}` : null,
          m.threshold ? `Pass rule: ${m.threshold}` : null,
          `Lessons in this module, in order:\n${m.lessonTitles.map((t, i) => `${i + 1}. ${t}${i === ctx.indexInModule ? "  ← this lesson" : ""}`).join("\n")}`,
        ]
          .filter(Boolean)
          .join("\n")
      : "This lesson isn't in a module yet.",
    `Support level in this module: ${ctx.scaffold}.`,
    [
      `This lesson: ${ctx.lesson.code ? `${ctx.lesson.code} ` : ""}"${ctx.lesson.title}".`,
      ctx.lesson.summary ? `Summary: ${ctx.lesson.summary}` : null,
      ctx.lesson.minutes ? `Time: ${ctx.lesson.minutes} minutes in total, practice and lab included.` : "Time: not set; estimate it.",
    ]
      .filter(Boolean)
      .join("\n"),
    ctx.previous
      ? `Previous lesson (for spaced review): ${ctx.previous.code ? `${ctx.previous.code} ` : ""}"${ctx.previous.title}"${
          ctx.previous.objectives.length ? `. Its objectives:\n${ctx.previous.objectives.map(o => `- ${o}`).join("\n")}` : "."
        }`
      : "This is the course's first lesson: no spaced-review questions.",
    ctx.next ? `Next lesson: ${ctx.next.code ? `${ctx.next.code} ` : ""}"${ctx.next.title}".` : "This is the course's last lesson: no next lesson teaser.",
    skills,
    existing,
    ctx.sources ? `Reference sources (one per line):\n${ctx.sources}` : null,
    notes?.trim() ? `Instructor notes:\n<notes>\n${notes.trim()}\n</notes>` : null,
    "Draft the lesson.",
  ];
  return parts.filter(Boolean).join("\n\n");
}

export interface GenerateLessonResult {
  /** The draft as it would be stored: the lesson's code and minutes applied. */
  draft: StructuredLesson;
  /** Rules the draft still breaks after the repair turn, for the instructor to fix while reviewing. Empty when it passed. */
  warnings: string[];
  model: ClaudeModelId;
  attempts: number;
  usage: { input: number; output: number };
}

export class LessonDraftError extends Error {
  constructor(message: string, readonly reason: "refusal" | "max_tokens" | "invalid") {
    super(message);
    this.name = "LessonDraftError";
  }
}

function textOf(message: Anthropic.Message): string {
  return message.content.map(b => (b.type === "text" ? b.text : "")).join("");
}

/** The draft with what comes from the course applied: the lesson's code and, when set, its minutes. */
function finish(draft: LessonDraft, ctx: LessonDraftContext): StructuredLesson {
  return {
    ...(ctx.lesson.code ? { code: ctx.lesson.code } : {}),
    ...draft,
    minutes: ctx.lesson.minutes ?? draft.minutes,
    reviewStatus: "draft",
  };
}

export async function generateLessonDraft(
  apiKey: string,
  ctx: LessonDraftContext,
  opts: { notes?: string; model?: ClaudeModelId } = {},
  client = new Anthropic({ apiKey }),
): Promise<GenerateLessonResult> {
  const model: ClaudeModelId = opts.model ?? (DEFAULT_MODEL.anthropic as ClaudeModelId);
  const effort = getAiModel(model).effort ?? "high";
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: buildLessonDraftMessage(ctx, opts.notes) }];
  const usage = { input: 0, output: 0 };

  for (let attempt = 1; attempt <= 2; attempt++) {
    const message = await client.messages
      .stream({ model, max_tokens: 64000, system: lessonDraftSystemPrompt(), output_config: { effort }, messages })
      .finalMessage();
    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;

    if (message.stop_reason === "refusal") throw new LessonDraftError("The model declined to draft this lesson. Try rewording the notes.", "refusal");
    if (message.stop_reason === "max_tokens") throw new LessonDraftError("The lesson was too long to finish. Try again with shorter notes.", "max_tokens");

    let json: unknown;
    try {
      json = JSON.parse(extractJson(textOf(message)));
    } catch {
      json = undefined;
    }

    // 1. The draft's own shape (every part present). 2. The checks the import script runs. 3. Draft rules.
    const shaped = json === undefined ? null : LessonDraftSchema.safeParse(json);
    let problems: { path: PropertyKey[]; message: string }[] | null = null;
    let draft: StructuredLesson | null = null;
    if (shaped?.success) {
      draft = finish(shaped.data, ctx);
      const check = checkStructured(draft);
      if (check.errors.length) {
        problems = check.errors.map(e => ({ path: [], message: e }));
        draft = null;
      } else {
        problems = [...check.warnings, ...draftIssues(draft, ctx)].map(i => ({ path: i.path.split("."), message: i.message }));
      }
    } else if (shaped) {
      problems = shaped.error.issues;
    }

    if (draft && problems!.length === 0) return { draft, warnings: [], model, attempts: attempt, usage };
    if (attempt === 2) {
      // A draft that fits the schema but still bends a rule is worth reviewing: the instructor edits it before saving.
      if (draft) return { draft, warnings: problems!.map(p => (p.path.length ? `${p.path.join(".")}: ${p.message}` : p.message)), model, attempts: attempt, usage };
      throw new LessonDraftError("The lesson still didn't match the format after a retry. Try again.", "invalid");
    }
    const list = problems ? describeIssues(problems, json) : "- The response wasn't valid JSON.";
    messages.push(
      { role: "assistant", content: message.content.filter(b => b.type === "text") },
      { role: "user", content: `Some fields break the rules:\n${list}\n\nReturn the whole lesson again with only these fixed.` },
    );
  }
  throw new LessonDraftError("Drafting failed.", "invalid");
}
