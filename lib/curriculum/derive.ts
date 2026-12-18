/**
 * Prose sections derived from structured lesson content.
 *
 * When a lesson has the structured source for a built-in section, that section's text is generated
 * here at read time and never stored. Every prose reader (AI quiz context, quiz pages, Notes to
 * Slides seed, Overview Doc) goes through getSectionContent() in lib/sections.ts, which calls this
 * first, so they all keep working with no change of their own.
 */
import type { BuiltinSectionId } from "@/types/section";
import type { FormQuestion } from "@/types/form";
import { labTaskText, type Question, type StructuredLesson } from "./schema";

type Deriver = (s: StructuredLesson) => string | null;

const bullets = (items: string[]) => items.map(i => `• ${i}`).join("\n");

/** Built-in sections that a structured field replaces, and how each one's text is made. */
const DERIVERS: Partial<Record<BuiltinSectionId, Deriver>> = {
  learningTargets: s => (s.objectives?.length ? bullets(s.objectives.map(o => o.text)) : null),

  guidedLab: s => {
    const lab = s.lab;
    if (!lab) return null;
    const head = `${lab.brief} (about ${lab.minutes} minutes)`;
    const tasks = lab.tasks.map((t, i) => `${i + 1}. ${labTaskText(t)}`).join("\n");
    const materials = lab.materials?.length ? `\n\nYou need:\n${bullets(lab.materials)}` : "";
    const stretch = lab.stretch ? `\n\nStretch: ${lab.stretch}` : "";
    return `${head}${materials}\n\n${tasks}${stretch}`;
  },

  submissionChecklist: s => {
    const lab = s.lab;
    if (!lab) return null;
    const where = lab.submitTo ? `\n\nSubmit: ${lab.submitTo}` : "";
    return `${bullets(lab.doneWhen)}${where}`;
  },

  checkpoint: s =>
    s.troubleshooting?.length
      ? s.troubleshooting
          .map(t => `${t.symptom}: ${t.notActuallyBroken ? `This is expected. ${t.fix}` : t.fix}`)
          .join("\n")
      : null,

  rubric: s =>
    s.lab?.rubric?.length
      ? bullets(s.lab.rubric.map(c => (c.check === "auto" ? `${c.text} (checked automatically)` : c.text)))
      : null,
};

/** The built-in section ids a structured field can replace. */
export const DERIVABLE_SECTION_IDS = Object.keys(DERIVERS) as BuiltinSectionId[];

/**
 * The section's text generated from structured content, or null when the lesson has no structured
 * source for it (the prose section is then in charge).
 */
export function derivedSectionText(structured: StructuredLesson | undefined | null, sectionId: string): string | null {
  if (!structured) return null;
  const derive = DERIVERS[sectionId as BuiltinSectionId];
  return derive ? derive(structured) : null;
}

/** True when this section's content comes from the lesson's structured fields (the form shows it read-only). */
export function isDerivedSection(structured: StructuredLesson | undefined | null, sectionId: string): boolean {
  return derivedSectionText(structured, sectionId) !== null;
}

/** Which structured field a derived section comes from, for the note shown in place of its textbox. */
export const DERIVED_FROM: Partial<Record<BuiltinSectionId, string>> = {
  learningTargets: "the lesson's objectives",
  guidedLab: "the lesson's lab",
  submissionChecklist: "the lab's done-when list",
  checkpoint: "the lesson's troubleshooting entries",
  rubric: "the lab's rubric",
};

/**
 * Per-lesson quiz questions as Google Forms questions. The right option's explanation becomes the
 * feedback for a right answer; the wrong options' explanations, each named, the feedback for a wrong one.
 */
export function questionsToForm(questions: Question[]): FormQuestion[] {
  return questions.map(q => {
    const stem = q.code?.length ? `${q.stem}\n\n${q.code.join("\n")}` : q.stem;
    return {
      id: q.id,
      type: "multiple_choice",
      text: stem,
      options: q.options.map(o => o.text),
      correctAnswer: q.options.find(o => o.id === q.answerId)?.text ?? "",
      required: true,
      // Forms has one text for a right answer and one for a wrong one, so the wrong one names
      // each wrong option with its own explanation.
      feedback: {
        right: q.options.find(o => o.id === q.answerId)?.explanation,
        wrong: q.options
          .filter(o => o.id !== q.answerId)
          // One line per wrong option, so each explanation's own line breaks are flattened.
          .map(o => `${o.text}: ${o.explanation}`.replace(/\s*[\r\n]+\s*/g, " "))
          .join("\n"),
      },
    };
  });
}
