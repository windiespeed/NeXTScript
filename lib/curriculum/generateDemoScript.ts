/**
 * Drafting a demo video's narration with the caller's own Anthropic key (see demoVideo.ts).
 *
 * Same call shape as generateExercises.ts: the JSON Schema goes in the system prompt, and a reply that
 * doesn't fit, or whose line ranges don't cover the code, gets one repair turn.
 */
import Anthropic from "@anthropic-ai/sdk";
import { toStructuredOutputSchema } from "@/lib/deck/wireSchema";
import { describeIssues, extractJson } from "@/lib/deck/generate";
import { DEFAULT_MODEL, getAiModel, type ClaudeModelId } from "@/lib/aiModels";
import { DemoScriptSchema, demoScriptIssues, demoStageFor, type CodeBlock, type DemoScript } from "./demoVideo";

export function demoSystemPrompt(): string {
  return `You write narration for short screen-recorded coding demos in a nonprofit academy's self-paced course. In the video, the code is typed into an editor line by line while a text-to-speech voice reads your narration, with captions. Beside the editor the student sees: for html, the page updating live; for react (jsx), the running app; for javascript, the console output; for other languages, the program's output once all the code is typed.

How to write it:
- Start with one segment that says what we're about to build and why it matters, without typing.
- Then walk through the code in order. Each typing segment names 1 to 4 consecutive lines with "lines": { "from": first, "to": last }. Together they must type every line exactly once, in order, starting at line 1. Blank lines go with the chunk around them.
- The narration for a typing segment explains what those lines do and why, as they're typed. One to three short sentences. Say what the student will see change in the preview when that's useful.
- For html and react demos only, if the finished code has a button or something else interactive, you may add one segment after all the code is typed with "click": { "selector": "...", "times": 2-4 } to show it working.
- End with one segment that sums up and gives the student a small thing to try on their own.
- Write for speech: plain words, short sentences, no markdown. Don't spell out symbols (say "the h1 tag", not "less than h1 greater than"). Use the block's "point out" notes and common mistake where they fit.
- Speak to the student as "you". The student level and lesson are given; pitch it there.

Output format: reply with a single JSON object and nothing else (no prose, no markdown code fence). It must match this JSON Schema exactly:
${JSON.stringify(toStructuredOutputSchema(DemoScriptSchema))}`;
}

export function buildDemoMessage(
  block: CodeBlock,
  ctx: { courseTitle?: string; lessonTitle: string; studentLevel?: string; objectives?: string[]; notes?: string },
): string {
  const stage = demoStageFor(block.language);
  const parts = [
    ctx.courseTitle ? `Course: ${ctx.courseTitle}` : null,
    `Lesson: "${ctx.lessonTitle}"`,
    ctx.studentLevel ? `Student level: ${ctx.studentLevel}.` : null,
    ctx.objectives?.length ? `Lesson objectives:\n${ctx.objectives.map(o => `- ${o}`).join("\n")}` : null,
    `Code block: "${block.title}" (language: ${block.language}; shown as: ${stage})`,
    block.caption ? `Caption: ${block.caption}` : null,
    `Code, with line numbers:\n${block.lines.map((l, i) => `${String(i + 1).padStart(2)} | ${l}`).join("\n")}`,
    block.output?.length ? `Output when run:\n${block.output.join("\n")}` : null,
    `Point out:\n${block.pointOut.map(p => `- ${p}`).join("\n")}`,
    block.expectedResult ? `What the student should see when it works: ${block.expectedResult}` : null,
    block.commonTypo ? `The mistake students usually make here: ${block.commonTypo}` : null,
    ctx.notes?.trim() ? `Instructor notes:\n<notes>\n${ctx.notes.trim()}\n</notes>` : null,
    `The code has ${block.lines.length} lines. Write the demo script.`,
  ];
  return parts.filter(Boolean).join("\n\n");
}

export class DemoDraftError extends Error {
  constructor(message: string, readonly reason: "refusal" | "max_tokens" | "invalid") {
    super(message);
    this.name = "DemoDraftError";
  }
}

export async function generateDemoScript(
  apiKey: string,
  block: CodeBlock,
  userMessage: string,
  opts: { model?: ClaudeModelId } = {},
  client = new Anthropic({ apiKey }),
): Promise<{ script: DemoScript; model: ClaudeModelId; usage: { input: number; output: number } }> {
  const model: ClaudeModelId = opts.model ?? (DEFAULT_MODEL.anthropic as ClaudeModelId);
  const effort = getAiModel(model).effort ?? "high";
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: userMessage }];
  const usage = { input: 0, output: 0 };
  const system = demoSystemPrompt();

  for (let attempt = 1; attempt <= 2; attempt++) {
    const message = await client.messages
      .stream({ model, max_tokens: 16000, system, output_config: { effort }, messages })
      .finalMessage();
    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;
    if (message.stop_reason === "refusal") throw new DemoDraftError("The model declined to write this narration.", "refusal");
    if (message.stop_reason === "max_tokens") throw new DemoDraftError("The narration was too long to finish.", "max_tokens");

    const text = message.content.map(b => (b.type === "text" ? b.text : "")).join("");
    let json: unknown;
    try { json = JSON.parse(extractJson(text)); } catch { json = undefined; }
    const parsed = json === undefined ? null : DemoScriptSchema.safeParse(json);
    const problems = parsed?.success ? demoScriptIssues(parsed.data, block) : [];
    if (parsed?.success && problems.length === 0) return { script: parsed.data, model, usage };
    if (attempt === 2) break;
    const list = !parsed
      ? "- The response wasn't valid JSON."
      : !parsed.success
        ? describeIssues(parsed.error.issues, json)
        : problems.map(p => `- ${p}`).join("\n");
    messages.push(
      { role: "assistant", content: message.content.filter(b => b.type === "text") },
      { role: "user", content: `Some parts break the rules:\n${list}\n\nReturn the whole JSON again with only these fixed.` },
    );
  }
  throw new DemoDraftError("The narration still didn't fit the code after a retry. Try again.", "invalid");
}
