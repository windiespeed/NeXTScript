/**
 * The student guide: what a student works from on their own, built from a lesson's structured
 * content (lessonToGuideHtml). Uploaded to Drive as a Google Doc (Drive converts the HTML).
 *
 * Follows the MCA week-post order inside one lesson: Learn (teaching blocks, with each progress
 * check placed after the block it follows), Practice (the lab), Submit (done-when, rubric, retry
 * rules), then troubleshooting, self-check questions and what's next.
 *
 * Instructor-only content (instructor notes, each block's speaker notes) never appears here.
 *
 * Also: fingerprints of the content each output is built from, so the lesson page can say when a
 * guide or quiz is out of date.
 */
import type { Lesson } from "@/types/lesson";
import type { Block, ProgressCheck, StructuredLesson } from "./schema";
import { labTaskText } from "./schema";

export interface GuideContext {
  courseTitle?: string;
  /** Course Settings: how grading, retries and completion work. */
  retryPolicy?: string;
  /** Title of the next lesson in course order. */
  nextLessonTitle?: string;
  /** Link to this lesson's quiz, when one has been made. */
  quizUrl?: string;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const p = (s: string) => `<p>${esc(s)}</p>`;
const ul = (items: string[]) => (items.length ? `<ul>${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul>` : "");
const ol = (items: string[]) => (items.length ? `<ol>${items.map(i => `<li>${esc(i)}</li>`).join("")}</ol>` : "");
const pre = (lines: string[]) =>
  `<pre style="font-family:'Courier New',monospace;background:#f3f4f6;padding:8px">${lines.map(esc).join("\n")}</pre>`;
const label = (name: string, text: string) => `<p><b>${esc(name)}</b> ${esc(text)}</p>`;

/** One teaching block as guide HTML. */
export function blockHtml(b: Block): string {
  const heading = b.type === "callout" ? "" : `<h3>${esc(b.title)}</h3>`;
  switch (b.type) {
    case "concept":
      return [
        heading,
        b.lead ? p(b.lead) : "",
        ul(b.bullets),
        b.aside ? label(`${b.aside.label}:`, b.aside.body) : "",
      ].join("");
    case "code":
      return [
        heading,
        b.typeItYourself !== false ? label("Type it yourself.", "Don't copy and paste: typing it is how it sticks.") : "",
        pre(b.lines),
        b.caption ? p(b.caption) : "",
        b.output ? `<p><b>Output:</b></p>${pre(b.output)}` : "",
        b.pointOut.length ? `<p><b>Notice:</b></p>${ul(b.pointOut)}` : "",
        b.expectedResult ? label("When it works:", b.expectedResult) : "",
        b.commonTypo ? label("Watch for:", b.commonTypo) : "",
      ].join("");
    case "compare":
      return [
        heading,
        `<p><b>${esc(b.left.heading)}</b></p>${ul(b.left.points)}`,
        `<p><b>${esc(b.right.heading)}</b></p>${ul(b.right.points)}`,
      ].join("");
    case "cards":
      return heading + b.cards.map(c => label(`${c.heading}:`, c.body)).join("");
    case "steps":
      return heading + ol(b.steps.map(s => `${s.title}: ${s.detail}`));
    case "table":
      return (
        heading +
        `<table border="1" cellpadding="4" style="border-collapse:collapse"><tr>${b.columns.map(c => `<th>${esc(c)}</th>`).join("")}</tr>` +
        b.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("") +
        "</table>"
      );
    case "pitfalls":
      return (
        heading +
        b.pairs
          .map(x => `<p>✗ <s>${esc(x.wrong)}</s><br>✓ ${esc(x.right)}${x.why ? `<br><i>${esc(x.why)}</i>` : ""}</p>`)
          .join("")
      );
    case "callout":
      return `<h3>${esc(b.heading)}</h3>${b.body ? p(b.body) : ""}`;
  }
}

function checkHtml(c: ProgressCheck): string {
  return [
    `<p><b>✔ Check your work:</b> ${esc(c.instruction)}</p>`,
    label("You should see:", c.expected),
    label("If not:", c.ifItFails),
    c.blocking !== false ? p("Get this working before you go on: the next part builds on it.") : "",
  ].join("");
}

/** The whole guide as one HTML document. */
export function lessonToGuideHtml(lesson: Pick<Lesson, "title" | "structured">, ctx: GuideContext = {}): string {
  const s: StructuredLesson = lesson.structured ?? {};
  const title = s.code ? `${s.code} ${lesson.title}` : lesson.title;
  const out: string[] = [];

  out.push(`<h1>${esc(title)}</h1>`);
  out.push(p(["Student guide", ctx.courseTitle, s.minutes ? `about ${s.minutes} minutes` : ""].filter(Boolean).join(" · ")));
  if (s.prerequisites) out.push(label("Before you start:", s.prerequisites));
  if (s.objectives?.length) out.push(`<p><b>By the end of this lesson, you can:</b></p>${ul(s.objectives.map(o => o.text))}`);

  // Learn
  if (s.blocks?.length) {
    out.push("<h2>Learn</h2>");
    const checksAfter = new Map<string, ProgressCheck[]>();
    s.progressChecks?.forEach(c => checksAfter.set(c.afterBlock, [...(checksAfter.get(c.afterBlock) ?? []), c]));
    for (const b of s.blocks) {
      out.push(blockHtml(b));
      checksAfter.get(b.id)?.forEach(c => out.push(checkHtml(c)));
    }
  }

  // Practice
  const lab = s.lab;
  if (lab) {
    out.push("<h2>Practice</h2>");
    out.push(p(`${lab.brief} About ${lab.minutes} minutes.`));
    if (lab.materials?.length) out.push(`<p><b>You need:</b></p>${ul(lab.materials)}`);
    out.push(ol(lab.tasks.map(labTaskText)));
    if (lab.sample) out.push(label("What finished looks like:", lab.sample));
    if (lab.stretch) out.push(label("Stretch:", lab.stretch));

    // Submit & demonstrate
    out.push("<h2>Submit</h2>");
    out.push(`<p><b>You're done when:</b></p>${ul(lab.doneWhen.map(d => `☐ ${d}`))}`);
    if (lab.submitTo) out.push(label("Submit:", lab.submitTo));
    if (lab.rubric?.length) {
      out.push(`<p><b>How it's checked</b> (every item must be met: pass or not yet):</p>`);
      out.push(ul(lab.rubric.map(c => (c.check === "auto" ? `${c.text} (checked automatically)` : c.text))));
    }
    if (ctx.retryPolicy) out.push(label("Not yet?", ctx.retryPolicy));
  }

  if (s.troubleshooting?.length) {
    out.push("<h2>If something goes wrong</h2>");
    out.push(
      `<table border="1" cellpadding="4" style="border-collapse:collapse"><tr><th>What you see</th><th>Why</th><th>What to do</th></tr>` +
        s.troubleshooting
          .map(t => `<tr><td>${esc(t.symptom)}</td><td>${esc(t.cause)}</td><td>${esc(t.notActuallyBroken ? `This is expected. ${t.fix}` : t.fix)}</td></tr>`)
          .join("") +
        "</table>",
    );
  }

  if (s.selfCheck?.length || ctx.quizUrl) {
    out.push("<h2>Check your understanding</h2>");
    if (s.selfCheck?.length) out.push(ol(s.selfCheck));
    if (ctx.quizUrl) out.push(`<p><b>Quiz:</b> <a href="${esc(ctx.quizUrl)}">${esc(ctx.quizUrl)}</a></p>`);
  }

  if (ctx.nextLessonTitle || s.nextLessonTeaser) {
    out.push("<h2>Next</h2>");
    if (ctx.nextLessonTitle) out.push(`<p><b>${esc(ctx.nextLessonTitle)}</b></p>`);
    if (s.nextLessonTeaser) out.push(p(s.nextLessonTeaser));
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>${out.join("\n")}</body></html>`;
}

// ── Out-of-date detection ────────────────────────────────────────────────────

/** JSON with object keys sorted, so the same content always gives the same string. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .sort()
      .filter(k => (v as Record<string, unknown>)[k] !== undefined)
      .map(k => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/** FNV-1a, 32-bit, as hex. Not for security: just "did this content change". Same result in browser and server. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Everything the student guide shows. Instructor notes and review status don't count. */
export function guideFingerprint(lesson: Pick<Lesson, "title" | "structured">): string {
  const { instructorNotes: _notes, reviewStatus: _status, quiz: _quiz, ...rest } = lesson.structured ?? {};
  return fnv1a(stableJson({ title: lesson.title, ...rest }));
}

/** Everything the lesson's quiz Form shows. */
export function quizFingerprint(lesson: Pick<Lesson, "title" | "structured">): string {
  return fnv1a(stableJson({ title: lesson.title, perLesson: lesson.structured?.quiz?.perLesson ?? [] }));
}
