/**
 * AI drafting of NeXTBox coding exercises for one lesson, with the caller's own Anthropic key.
 *
 * Same call shape as generateLesson.ts: the JSON Schema goes in the system prompt and a reply that
 * doesn't fit gets one repair turn. Nothing is saved here. The Lesson page runs each draft in the
 * browser (the solution must pass its tests and the starter code must not) before the teacher saves it.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { toStructuredOutputSchema } from "@/lib/deck/wireSchema";
import { describeIssues, extractJson } from "@/lib/deck/generate";
import { DEFAULT_MODEL, getAiModel, type ClaudeModelId } from "@/lib/aiModels";
import type { ExerciseLanguage } from "@/types/exercise";
import type { StructuredLesson } from "./schema";
import { labTaskText } from "./schema";
import type { LessonDraftContext } from "./lessonDraft";

const s = (max: number) => z.string().trim().min(1).max(max);

export const ExerciseDraftSchema = z.object({
  title: s(80).describe("Short, names what the student builds, e.g. \"Label the email field\". At most 80 characters."),
  description: s(1200).describe("What to do, written to the student, 2 to 5 sentences. At most 1200 characters."),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
  starterCode: s(6000).describe("What the student starts from. It must NOT pass all the tests."),
  solution: s(8000).describe("A complete, correct answer that passes every test."),
  tests: z.array(z.object({
    description: s(160).describe("What the test checks, in student words, e.g. \"The email input has a label\"."),
    code: s(1200).describe("JavaScript test body. Throw via assert(condition, message) when it fails."),
  })).min(2).max(8),
  hints: z.array(s(300)).min(1).max(4).describe("From a nudge to nearly the answer, in order. Never the full solution."),
});

export const ExerciseDraftsSchema = z.object({
  exercises: z.array(ExerciseDraftSchema).min(1).max(4),
});

export type ExerciseDraft = z.infer<typeof ExerciseDraftSchema>;

const RUNNERS: Partial<Record<ExerciseLanguage, string>> = {
  "html-css": `HTML & CSS exercises. The student's code is a whole HTML page (with a <style> block for CSS). It is rendered in a sandboxed iframe, and after the page has loaded each test body runs as a function with these arguments:
- assert(condition, message): throws when condition is false. The message is shown to the student when the test fails, so write it as the fix ("Give the email input a label with a matching for attribute").
- $(selector): document.querySelector. $$(selector): an array of document.querySelectorAll.
- css(selectorOrElement, property): the computed value, e.g. css("h1", "color") === "rgb(0, 0, 128)", css("nav", "display") === "flex". Colors compute to rgb()/rgba(); lengths to px. Throws if nothing matches.
- text(selector): the trimmed text of the first match ("" when missing).
- html: the student's source as written, for checks the DOM can't show (e.g. /<!DOCTYPE html>/i.test(html)).
- document is available too.
Guard before reading properties: assert($("form"), "Add a <form>") before using $("form").something. Never depend on fonts, images, network or exact pixel layout.`,
  javascript: `JavaScript exercises. The student's code runs as a script, then each test body runs as a separate function with assert(condition, message) available. Tests can only see what the student's code puts on the global scope, so the starter declares the function the tests call (e.g. "function solution(...) {}") and the tests call it. console.log output is shown to the student.`,
};

export function canDraftExercises(language: ExerciseLanguage): boolean {
  return !!RUNNERS[language];
}

export function exerciseSystemPrompt(language: ExerciseLanguage): string {
  return `You write short coding practice exercises for a nonprofit academy's self-paced course. Students do them in NeXTBox, an in-browser editor that runs automatic tests and gives instant feedback, before or alongside the lesson's lab.

${RUNNERS[language]}

What makes a good exercise here:
- Each exercise practises one objective of this lesson, small enough for 5 to 20 minutes. Together they build toward the lab without doing the lab for the student.
- The starter code sets up everything except the skill being practised, at the module's support level: high support gives most of the page or function with a clear gap; low support gives little.
- 2 to 6 tests, each checking one observable thing, in the order the student will do them. Every test must pass on the solution and the whole set must fail on the starter code. Prefer checks that accept any correct answer over checks on one exact spelling.
- Hints go from a nudge to nearly the answer.
- Use current, standard, accessible practice. Write to the student in plain words.

Output format: reply with a single JSON object and nothing else (no prose, no markdown code fence). It must match this JSON Schema exactly:
${JSON.stringify(toStructuredOutputSchema(ExerciseDraftsSchema))}`;
}

export function buildExerciseMessage(
  ctx: LessonDraftContext,
  structured: StructuredLesson | undefined,
  opts: { count: number; notes?: string; existingTitles: string[] },
): string {
  const m = ctx.module;
  const lab = structured?.lab;
  const parts = [
    `Course: ${ctx.courseTitle}`,
    ctx.studentLevel ? `Student level: ${ctx.studentLevel}.` : null,
    m ? `Module ${m.code ? `${m.code} ` : ""}"${m.title}".${m.outcome ? ` Outcome: ${m.outcome}` : ""}` : null,
    `Support level in this module: ${ctx.scaffold}.`,
    `This lesson: ${ctx.lesson.code ? `${ctx.lesson.code} ` : ""}"${ctx.lesson.title}".${ctx.lesson.summary ? ` ${ctx.lesson.summary}` : ""}`,
    structured?.objectives?.length ? `Objectives:\n${structured.objectives.map(o => `- ${o.text}`).join("\n")}` : null,
    structured?.blocks?.length ? `What the lesson teaches, in order:\n${structured.blocks.map(b => `- ${"title" in b ? b.title : b.heading}`).join("\n")}` : null,
    lab ? `The lesson's lab: ${lab.brief}\nTasks:\n${lab.tasks.map((t, i) => `${i + 1}. ${labTaskText(t)}`).join("\n")}` : null,
    opts.existingTitles.length ? `Exercises this lesson already has (don't repeat them):\n${opts.existingTitles.map(t => `- ${t}`).join("\n")}` : null,
    opts.notes?.trim() ? `Instructor notes:\n<notes>\n${opts.notes.trim()}\n</notes>` : null,
    `Write ${opts.count} exercise${opts.count === 1 ? "" : "s"}, easiest first.`,
  ];
  return parts.filter(Boolean).join("\n\n");
}

export class ExerciseDraftError extends Error {
  constructor(message: string, readonly reason: "refusal" | "max_tokens" | "invalid") {
    super(message);
    this.name = "ExerciseDraftError";
  }
}

export async function generateExerciseDrafts(
  apiKey: string,
  language: ExerciseLanguage,
  userMessage: string,
  opts: { model?: ClaudeModelId } = {},
  client = new Anthropic({ apiKey }),
): Promise<{ exercises: ExerciseDraft[]; model: ClaudeModelId; usage: { input: number; output: number } }> {
  const model: ClaudeModelId = opts.model ?? (DEFAULT_MODEL.anthropic as ClaudeModelId);
  const effort = getAiModel(model).effort ?? "high";
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: userMessage }];
  const usage = { input: 0, output: 0 };
  const system = exerciseSystemPrompt(language);

  for (let attempt = 1; attempt <= 2; attempt++) {
    const message = await client.messages
      .stream({ model, max_tokens: 32000, system, output_config: { effort }, messages })
      .finalMessage();
    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;
    if (message.stop_reason === "refusal") throw new ExerciseDraftError("The model declined to draft these exercises.", "refusal");
    if (message.stop_reason === "max_tokens") throw new ExerciseDraftError("The exercises were too long to finish. Ask for fewer.", "max_tokens");

    const text = message.content.map(b => (b.type === "text" ? b.text : "")).join("");
    let json: unknown;
    try { json = JSON.parse(extractJson(text)); } catch { json = undefined; }
    const parsed = json === undefined ? null : ExerciseDraftsSchema.safeParse(json);
    if (parsed?.success) return { exercises: parsed.data.exercises, model, usage };
    if (attempt === 2) break;
    const list = parsed ? describeIssues(parsed.error.issues, json) : "- The response wasn't valid JSON.";
    messages.push(
      { role: "assistant", content: message.content.filter(b => b.type === "text") },
      { role: "user", content: `Some fields break the rules:\n${list}\n\nReturn the whole JSON again with only these fixed.` },
    );
  }
  throw new ExerciseDraftError("The exercises still didn't match the format after a retry. Try again.", "invalid");
}
