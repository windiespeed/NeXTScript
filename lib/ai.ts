import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_MODEL, type ClaudeModelId } from "@/lib/aiModels";
import type { LessonInput } from "@/types/lesson";
import type { FormQuestion } from "@/types/form";
import { STUDENT_LEVEL_GUIDANCE } from "@/lib/studentLevel";
import { getSectionContent } from "@/lib/sections";
import { DEFAULT_SECTIONS, BUILTIN_AI_INSTRUCTIONS, isBuiltinId, type SectionDef } from "@/types/section";

interface CurriculumContext {
  /** The Claude model to use (the instructor's preference under Profile → Advanced). */
  model?: ClaudeModelId;
  industry?: string;
  subject?: string;
  sections?: SectionDef[];
}

interface AiFillResult {
  sections: Record<string, string>;
}

export async function fillLesson(
  apiKey: string,
  lesson: Partial<LessonInput>,
  ctx: CurriculumContext = {},
): Promise<AiFillResult> {
  const client = new Anthropic({ apiKey });

  const level = lesson.studentLevel ?? "beginner";
  const levelInstruction = STUDENT_LEVEL_GUIDANCE[level] ?? STUDENT_LEVEL_GUIDANCE.beginner;
  const sections = ctx.sections ?? DEFAULT_SECTIONS;
  const industryLine = ctx.industry ? `Industry: ${ctx.industry}` : "";
  const subjectLine = ctx.subject ? `Subject Area: ${ctx.subject}` : "";
  const programDesc = [ctx.industry, ctx.subject].filter(Boolean).join(" — ") || "an educational program";

  const sectionSchemaLines = sections
    .map(s => {
      const instruction = isBuiltinId(s.id)
        ? BUILTIN_AI_INSTRUCTIONS[s.id]
        : `Generate helpful content for the "${s.label}" section`;
      return `  "${s.id}": "${instruction} — label this section '${s.label}'"`;
    })
    .join(",\n");

  const prompt = `You are a curriculum designer for ${programDesc}. Generate content for a lesson with the following details:

Title: ${lesson.title || "Untitled"}
Subtitle: ${lesson.subtitle || ""}
Topics: ${lesson.topics || ""}
Sources: ${lesson.sources || ""}
Student Level: ${level}
${industryLine}
${subjectLine}

IMPORTANT — Student Level Guidance: ${levelInstruction}

Generate each of the following sections. Tailor ALL content to the student level and program above.

Return ONLY a valid JSON object with these exact keys (no markdown, no explanation):
{
${sectionSchemaLines}
}`;

  const message = await client.messages.create({
    model: ctx.model ?? (DEFAULT_MODEL.anthropic as ClaudeModelId),
    max_tokens: 16000,
    messages: [{ role: "user", content: prompt }],
  });

  const text = message.content[0].type === "text" ? message.content[0].text : "";
  // Strip markdown fences, then extract the outermost {...} block
  const stripped = text.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  const jsonStr = start !== -1 && end > start ? stripped.slice(start, end + 1) : stripped;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    // AI sometimes returns literal newlines inside JSON strings — normalize and retry
    const cleaned = jsonStr.replace(/:\s*"([\s\S]*?)"\s*([,}])/g, (_, val, tail) =>
      `: "${val.replace(/\n/g, "\\n").replace(/\r/g, "").replace(/"/g, '\\"')}"${tail}`
    );
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      throw new Error(`AI Fill failed to generate valid content. Please make sure the lesson has a title and try again.`);
    }
  }

  // Only keep keys that match a known section id — discards anything the model hallucinated.
  const knownIds = new Set(sections.map(s => s.id));
  const resultSections: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (knownIds.has(key) && typeof value === "string") resultSections[key] = value;
  }

  return {
    sections: resultSections,
  };
}

export async function generateQuizQuestions(
  apiKey: string,
  lesson: Partial<LessonInput>,
  ctx: CurriculumContext = {},
  mcCount = 8,
  saCount = 2
): Promise<FormQuestion[]> {
  const client = new Anthropic({ apiKey });
  const numQuestions = mcCount + saCount;

  const level = lesson.studentLevel ?? "beginner";
  const levelInstruction = STUDENT_LEVEL_GUIDANCE[level] ?? STUDENT_LEVEL_GUIDANCE.beginner;
  const programDesc = [ctx.industry, ctx.subject].filter(Boolean).join(" — ") || "an educational program";

  const quizSections = (ctx.sections ?? DEFAULT_SECTIONS).filter(s => s.includeInQuizContext !== false);
  const sectionContentLines = quizSections.map(s => `${s.label}:\n${getSectionContent(lesson, s.id)}`);

  // Build content block — works with just topics if full lesson content isn't available
  const hasFullContent = quizSections.some(s => getSectionContent(lesson, s.id)) || !!lesson.slideContent;
  const contentBlock = hasFullContent
    ? `--- LESSON CONTENT ---
${sectionContentLines.join("\n\n")}

Slide Content:
${lesson.slideContent || ""}
--- END LESSON CONTENT ---

Generate questions drawn directly from the lesson content above.`
    : `Generate questions based on the following topics: ${lesson.topics || lesson.title || "the subject matter"}.`;

  const prompt = `You are a curriculum designer for ${programDesc}. Generate a quiz for the following lesson.

Title: ${lesson.title || "Untitled"}
Subtitle: ${lesson.subtitle || ""}
Topics: ${lesson.topics || ""}
Student Level: ${level}

IMPORTANT — Student Level Guidance: ${levelInstruction}

${contentBlock}

Generate exactly ${numQuestions} quiz questions: ${mcCount} multiple choice and ${saCount} short answer, in that order.
For multiple choice, always include exactly 4 options and specify the correct answer.
For short answer, leave correctAnswer as an empty string.

Return ONLY a valid JSON array with no markdown, no explanation:
[
  {
    "type": "multiple_choice",
    "text": "Question text here?",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctAnswer": "Option A",
    "required": true
  },
  {
    "type": "short_answer",
    "text": "Question text here?",
    "options": [],
    "correctAnswer": "",
    "required": true
  }
]`;

  const message = await client.messages.create({
    model: ctx.model ?? (DEFAULT_MODEL.anthropic as ClaudeModelId),
    max_tokens: Math.max(2048, numQuestions * 300),
    messages: [{ role: "user", content: prompt }],
  });

  const text = message.content[0].type === "text" ? message.content[0].text : "[]";
  const jsonStr = text.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim();
  try {
    return JSON.parse(jsonStr) as FormQuestion[];
  } catch {
    return [];
  }
}
