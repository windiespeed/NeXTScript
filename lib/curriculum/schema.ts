/**
 * Structured lesson content — the single source for any lesson content it covers.
 *
 * A lesson keeps its prose sections (types/section.ts) for content this schema doesn't model
 * (vocabulary, opening activity, best practices, ...). Where a structured field exists, it is the
 * source and the matching prose section is derived from it at read time (lib/curriculum/derive.ts),
 * never stored. See getSectionContent() in lib/sections.ts.
 *
 * Subject-agnostic: nothing here is specific to coding. Code blocks are optional like any other.
 *
 * Every lesson is written to be completed self-paced, so `lessonIssues()` (lib/curriculum/issues.ts)
 * requires progress checks and troubleshooting on every lesson, not only on days without an instructor.
 *
 * Limits on anything that reaches a slide come from lib/deck/schema.ts LIMITS, so a block that
 * validates here always fits its slide. Fields that only reach the student guide are looser.
 */
import { z } from "zod";
import { LIMITS as L, CALLOUT_VARIANTS } from "@/lib/deck/schema";

const text = (max: number) => z.string().trim().min(1).max(max);

/** Short id used for cross-references (objectives, blocks, questions, criteria). */
export const IdSchema = z.string().regex(/^[a-z0-9-]+$/, "Use lowercase letters, digits and hyphens.").max(64);

// ── Objectives ───────────────────────────────────────────────────────────────

/** Something the student can do, checkable in the lab. Quiz questions and rubric criteria point at its id. */
export const ObjectiveSchema = z.object({
  id: IdSchema,
  text: text(L.objectives.text),
});

// ── Teaching blocks ──────────────────────────────────────────────────────────
// Each block becomes one slide (lessonToDeck) and one part of the student guide (lessonToGuide).

const blockBase = {
  id: IdSchema,
  /** Small label above the slide title, e.g. "Part 1 · Labels". */
  label: text(L.label).optional(),
  minutes: z.number().int().min(1).max(60).optional(),
  /** Speaker notes for this block's slide. Instructor-only; never in the guide. */
  notes: text(L.notes).optional(),
};

const titled = { ...blockBase, title: text(L.slideTitle) };

export const ConceptBlockSchema = z.object({
  ...titled,
  type: z.literal("concept"),
  lead: text(L.concept.lead).optional(),
  bullets: z.array(text(L.concept.bullet)).min(1).max(L.concept.bullets),
  aside: z.object({ label: text(L.concept.asideLabel), body: text(L.concept.asideBody) }).optional(),
});

export const CodeBlockSchema = z.object({
  ...titled,
  type: z.literal("code"),
  language: text(L.code.language),
  lines: z.array(z.string().max(L.code.lineChars)).min(1).max(L.code.lines),
  caption: text(L.code.caption).optional(),
  output: z.array(z.string().max(L.code.lineChars)).min(1).max(L.code.outputLines).optional(),
  pointOut: z.array(text(L.code.point)).min(1).max(L.code.pointOut),
  /** Guide: tell the student to type it rather than copy it. Default true. */
  typeItYourself: z.boolean().optional(),
  /** Guide only: what they should see when it works. */
  expectedResult: text(240).optional(),
  /** Guide only: the mistake students predictably make here. */
  commonTypo: text(200).optional(),
});

const compareSide = z.object({
  heading: text(L.compare.heading),
  points: z.array(text(L.compare.point)).min(1).max(L.compare.points),
});

/** Two legitimate options. Right versus wrong belongs in `pitfalls`. */
export const CompareBlockSchema = z.object({
  ...titled,
  type: z.literal("compare"),
  left: compareSide,
  right: compareSide,
});

export const CardsBlockSchema = z.object({
  ...titled,
  type: z.literal("cards"),
  cards: z
    .array(z.object({ tag: text(L.cards.tag).optional(), heading: text(L.cards.heading), body: text(L.cards.body) }))
    .min(2)
    .max(L.cards.cards),
});

export const StepsBlockSchema = z.object({
  ...titled,
  type: z.literal("steps"),
  steps: z.array(z.object({ title: text(L.steps.title), detail: text(L.steps.detail) })).min(2).max(L.steps.steps),
});

export const TableBlockSchema = z.object({
  ...titled,
  type: z.literal("table"),
  columns: z.array(z.string().trim().max(L.table.cell)).min(L.table.minColumns).max(L.table.columns),
  rows: z.array(z.array(z.string().trim().max(L.table.cell)).min(L.table.minColumns).max(L.table.columns)).min(1).max(L.table.rows),
});

/** Reserved for things that are actually wrong, never style preferences. */
export const PitfallsBlockSchema = z.object({
  ...titled,
  type: z.literal("pitfalls"),
  pairs: z
    .array(z.object({ wrong: text(L.pitfalls.text), right: text(L.pitfalls.text), why: text(L.pitfalls.text).optional() }))
    .min(1)
    .max(L.pitfalls.pairs),
});

/** One idea, full screen. */
export const CalloutBlockSchema = z.object({
  ...blockBase,
  type: z.literal("callout"),
  variant: z.enum(CALLOUT_VARIANTS).optional(),
  heading: text(L.callout.heading),
  body: text(L.callout.body).optional(),
});

export const BlockSchema = z.discriminatedUnion("type", [
  ConceptBlockSchema,
  CodeBlockSchema,
  CompareBlockSchema,
  CardsBlockSchema,
  StepsBlockSchema,
  TableBlockSchema,
  PitfallsBlockSchema,
  CalloutBlockSchema,
]);

// ── Progress checks and troubleshooting — what replaces the instructor circulating ──

/** A test the student runs on their own work, placed after a teaching block. */
export const ProgressCheckSchema = z.object({
  id: IdSchema,
  afterBlock: IdSchema,
  instruction: text(260),
  expected: text(200),
  /** What to do when it doesn't work, so a stuck student doesn't stall. */
  ifItFails: text(260),
  /** Later blocks depend on this working. Default true. */
  blocking: z.boolean().optional(),
});

/** Indexed by what the student notices, not by cause. */
export const TroubleshootSchema = z.object({
  symptom: text(110),
  cause: text(110),
  fix: text(240),
  /** "This is expected" — not actually broken. */
  notActuallyBroken: z.boolean().optional(),
});

// ── Lab and rubric ───────────────────────────────────────────────────────────

/** Pass / not yet. `auto` criteria name the script that checks them, e.g. "w3c-validate", "git-min-commits:10". */
export const RubricCriterionSchema = z
  .object({
    id: IdSchema,
    text: text(200),
    check: z.enum(["auto", "manual"]),
    checker: text(60).optional(),
    objectiveRef: IdSchema.optional(),
  });

/** A plain string, or a task tied to a course skill so its detail fades with repeated use. */
export const LabTaskSchema = z.union([
  text(160),
  z.object({
    text: text(160),
    skill: IdSchema.optional(),
    /** Overrides the detail level the skill fade would pick. */
    detail: z.enum(["full", "brief", "named"]).optional(),
  }),
]);

export const LabSchema = z.object({
  brief: text(240),
  minutes: z.number().int().min(5).max(240),
  /** Practice post: what the student needs before starting. */
  materials: z.array(text(160)).max(8).optional(),
  tasks: z.array(LabTaskSchema).min(1).max(12),
  /** Checkable by the student without asking anyone. Also the module's due checklist. */
  doneWhen: z.array(text(160)).min(1).max(8),
  /** Practice post: a description or link showing what a finished deliverable looks like. */
  sample: text(400).optional(),
  /** Submit post: where to turn it in, e.g. "GitHub repo link in Google Classroom". */
  submitTo: text(200).optional(),
  stretch: text(240).optional(),
  graded: z.boolean().optional(),
  rubric: z.array(RubricCriterionSchema).max(15).optional(),
});

// ── Quiz ─────────────────────────────────────────────────────────────────────

/** Every option carries its own explanation: on a self-paced day that explanation is the instructor. */
export const QuestionSchema = z.object({
  id: IdSchema,
  kind: z.enum(["predictOutput", "spotBug", "whichOne", "fillIn", "recall"]).optional(),
  stem: text(320),
  code: z.array(z.string().max(L.code.lineChars)).max(10).optional(),
  options: z.array(z.object({ id: IdSchema, text: text(160), explanation: text(240) })).min(2).max(5),
  answerId: IdSchema,
  objectiveRef: IdSchema.optional(),
});

export const LessonQuizSchema = z.object({
  /** 3–5 questions on this lesson: ungraded, instant feedback. */
  perLesson: z.array(QuestionSchema).max(5).optional(),
  /** 2–3 questions on the previous lesson. */
  spacedReview: z.array(QuestionSchema).max(3).optional(),
});

// ── Instructor notes — never reach the student guide ─────────────────────────

export const InstructorNotesSchema = z.object({
  facilitation: text(2000).optional(),
  /** What to demonstrate live, and what to deliberately break. */
  liveDemo: z.array(text(200)).max(5).optional(),
  /** Where students predictably get stuck. */
  commonStucks: z.array(text(200)).max(6).optional(),
});

// ── The lesson's structured content ──────────────────────────────────────────

/**
 * Stored on `Lesson.structured`. Every part is optional: a part that is present is the source for
 * its content, and a part that is absent leaves the lesson's prose in charge. `lessonIssues()` says
 * what a lesson still needs before it can run self-paced.
 */
export const StructuredLessonSchema = z.object({
  /** The original lesson identifier shown to students, e.g. "2.3". A label only; order comes from the course. */
  code: text(20).optional(),
  /** Estimated time for the whole lesson. Summed into the module's hours. */
  minutes: z.number().int().min(5).max(600).optional(),
  prerequisites: text(240).optional(),
  objectives: z.array(ObjectiveSchema).max(6).optional(),
  blocks: z.array(BlockSchema).max(12).optional(),
  progressChecks: z.array(ProgressCheckSchema).max(6).optional(),
  troubleshooting: z.array(TroubleshootSchema).max(8).optional(),
  lab: LabSchema.optional(),
  quiz: LessonQuizSchema.optional(),
  /** End-of-lesson retrieval questions. Not the Reflection Journal, which stays prose. */
  selfCheck: z.array(text(180)).max(5).optional(),
  /** The next lesson's title comes from course order; only the teaser is written here. */
  nextLessonTeaser: text(300).optional(),
  instructorNotes: InstructorNotesSchema.optional(),
  /** Content review state. Separate from `Lesson.status`, which tracks generation. */
  reviewStatus: z.enum(["draft", "reviewed", "published"]).optional(),
});

export type Objective = z.infer<typeof ObjectiveSchema>;
export type Block = z.infer<typeof BlockSchema>;
export type ProgressCheck = z.infer<typeof ProgressCheckSchema>;
export type Troubleshoot = z.infer<typeof TroubleshootSchema>;
export type RubricCriterion = z.infer<typeof RubricCriterionSchema>;
export type LabTask = z.infer<typeof LabTaskSchema>;
export type Lab = z.infer<typeof LabSchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type LessonQuiz = z.infer<typeof LessonQuizSchema>;
export type InstructorNotes = z.infer<typeof InstructorNotesSchema>;
export type StructuredLesson = z.infer<typeof StructuredLessonSchema>;

/** The text of a lab task, whichever form it was written in. */
export function labTaskText(task: LabTask): string {
  return typeof task === "string" ? task : task.text;
}
