/**
 * A lesson's slide deck, made from its structured content (no AI).
 *
 * Client-safe. Produces a Notes to Slides deck (types/slideAst.ts), so the result opens in Notes to
 * Slides to review, edit and export onto the course template like any other deck.
 *
 * One slide per teaching block, each progress check as a "Check your work" slide right after its
 * block, and short closing slides. The lab itself stays in the student guide: the deck only points
 * students to it.
 */
import type { PresentationAST, SlideNode } from "@/types/slideAst";
import type { Block, StructuredLesson } from "./schema";

export interface DeckContext {
  courseTitle?: string;
}

function blockSlide(b: Block): SlideNode {
  const base = { id: `b-${b.id}`, label: b.label, notes: b.notes };
  switch (b.type) {
    case "concept":
      return {
        ...base, type: "standard", title: b.title,
        paragraphs: [b.lead, b.aside ? `${b.aside.label}: ${b.aside.body}` : undefined].filter((p): p is string => !!p),
        bulletPoints: b.bullets,
      };
    case "code":
      return {
        ...base, type: "code-explainer", title: b.title, subtitle: b.caption,
        language: b.language, codeSnippet: b.lines.join("\n"), explanationPoints: b.pointOut,
        ...(b.output?.length ? { output: b.output.join("\n") } : {}),
      };
    case "compare":
      return {
        ...base, type: "split-column", title: b.title,
        leftColumn: { heading: b.left.heading, content: b.left.points },
        rightColumn: { heading: b.right.heading, content: b.right.points },
      };
    case "cards":
      return { ...base, type: "card-row", title: b.title, cards: b.cards };
    case "steps":
      return {
        ...base, type: "step-grid", title: b.title,
        steps: b.steps.map((s, i) => ({ stepNumber: i + 1, title: s.title, description: s.detail })),
      };
    case "table":
      return { ...base, type: "table", title: b.title, columns: b.columns, rows: b.rows };
    case "pitfalls": {
      const withWhy = b.pairs.some(p => p.why);
      return {
        ...base, type: "table", title: b.title,
        columns: withWhy ? ["✗ Not this", "✓ This", "Why"] : ["✗ Not this", "✓ This"],
        rows: b.pairs.map(p => (withWhy ? [p.wrong, p.right, p.why ?? ""] : [p.wrong, p.right])),
      };
    }
    case "callout":
      return {
        ...base, type: "callout", title: b.heading,
        // Notes to Slides has no "key idea" style; a tip is the closest.
        variant: b.variant === "warning" || b.variant === "instructor-note" ? b.variant : "tip",
        content: b.body ?? b.heading,
      };
  }
}

/** The lesson's deck, or null when it has no teaching blocks to make slides from. */
export function lessonToAst(lesson: { title: string; subtitle?: string; structured?: StructuredLesson | null }, ctx: DeckContext = {}): PresentationAST | null {
  const s = lesson.structured;
  if (!s?.blocks?.length) return null;
  const slides: SlideNode[] = [];

  if (s.objectives?.length) {
    slides.push({ id: "objectives", type: "standard", title: "By the end of this lesson, you can", paragraphs: [], bulletPoints: s.objectives.map(o => o.text) });
  }

  for (const b of s.blocks) {
    slides.push(blockSlide(b));
    for (const c of s.progressChecks ?? []) {
      if (c.afterBlock !== b.id) continue;
      slides.push({
        id: `check-${c.id}`, type: "callout", variant: "tip", title: "Check your work",
        content: `${c.instruction} You should see: ${c.expected}`,
        notes: `If it doesn't work: ${c.ifItFails}`,
      });
    }
  }

  if (s.lab) {
    slides.push({
      id: "practice", type: "standard", title: "Your turn", label: "Practice",
      paragraphs: [s.lab.brief, "The steps, what done looks like, and where to submit are in your Student Guide."],
    });
  }
  if (s.selfCheck?.length) {
    slides.push({ id: "self-check", type: "standard", title: "Check your understanding", paragraphs: [], bulletPoints: s.selfCheck });
  }
  if (s.nextLessonTeaser) {
    slides.push({ id: "next", type: "standard", title: "Next time", paragraphs: [s.nextLessonTeaser] });
  }

  const ast: PresentationAST = {
    lessonTitle: s.code ? `${s.code} ${lesson.title}` : lesson.title,
    ...(lesson.subtitle ? { lessonSubtitle: lesson.subtitle } : {}),
    targetAudience: ctx.courseTitle ?? "Students",
    slides,
  };
  // Firestore rejects undefined values; optional fields left unset are dropped here.
  return JSON.parse(JSON.stringify(ast)) as PresentationAST;
}
