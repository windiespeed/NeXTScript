/**
 * Narrated coding demo videos, one per code block.
 *
 * A demo script is a list of segments. Each segment is a line of narration, optionally with a range of
 * the block's code lines to type while it's spoken, or clicks on the running app. The code itself is
 * never stored in the script, only line ranges, so the video always types exactly the block's code.
 * Claude drafts the script (or `fallbackDemoScript` writes a plain one without AI), the teacher edits
 * the narration, and the video worker (video-worker/) records it into an MP4 in the lesson's Drive folder.
 *
 * Pure: no Firestore, Drive or network, so it can be tested on its own and used in the browser.
 * Drafting with Claude is in generateDemoScript.ts.
 */
import { z } from "zod";
import { fnv1a, stableJson } from "./guide";
import type { Block } from "./schema";

export type CodeBlock = Extract<Block, { type: "code" }>;

const s = (max: number) => z.string().trim().min(1).max(max);

export const DemoSegmentSchema = z.object({
  say: s(500).describe("What the narrator says, spoken aloud. Plain words, no markdown, no code symbols read out letter by letter. At most 500 characters."),
  lines: z
    .object({ from: z.number().int().min(1), to: z.number().int().min(1) })
    .optional()
    .describe("The code lines typed while this is said, 1-based and inclusive. Leave out for narration with no typing."),
  click: z
    .object({
      selector: s(100).describe("CSS selector of the element to click in the running app, e.g. \"button\"."),
      times: z.number().int().min(1).max(6),
    })
    .optional()
    .describe("Only for html and react demos, after all code is typed: click something in the running app while this is said."),
});

export const DemoScriptSchema = z.object({
  learn: s(160).describe("One sentence for the title card: what the student will be able to do after watching. At most 160 characters."),
  segments: z.array(DemoSegmentSchema).min(2).max(16),
});

export type DemoSegment = z.infer<typeof DemoSegmentSchema>;
export type DemoScript = z.infer<typeof DemoScriptSchema>;

/** Stored on `Lesson.demoVideos[blockId]`. Server-written only. */
export interface DemoVideo {
  script: DemoScript;
  /** demoFingerprint() of the script and block when the script was last saved. */
  fingerprint: string;
  status: "draft" | "rendering" | "ready" | "failed";
  jobId?: string;
  startedAt?: string;
  error?: string;
  /** The MP4 in Drive. Re-making the video writes into the same file. */
  fileId?: string;
  url?: string;
  thumbnailUrl?: string;
  durationSec?: number;
  /** demoFingerprint() of what the render in progress is being made from. */
  renderingFingerprint?: string;
  /** demoFingerprint() of what the current file was made from. */
  renderedFingerprint?: string;
  renderedAt?: string;
  updatedAt: string;
}

// ── How each language is shown ───────────────────────────────────────────────

export type DemoStage = "html" | "react" | "console" | "code";

/** What appears beside the editor: a live page, a live React app, a console, or a terminal. */
export function demoStageFor(language: string): DemoStage {
  const l = language.trim().toLowerCase();
  if (["html", "htm", "html-css", "xhtml"].includes(l)) return "html";
  if (["jsx", "tsx", "react"].includes(l)) return "react";
  if (["javascript", "js", "node"].includes(l)) return "console";
  return "code";
}

const FILE_NAMES: Record<string, string> = {
  html: "index.html", htm: "index.html", "html-css": "index.html", css: "styles.css", javascript: "script.js", js: "script.js", node: "script.js",
  jsx: "App.jsx", react: "App.jsx", tsx: "App.tsx", typescript: "main.ts", ts: "main.ts", python: "main.py", py: "main.py",
  bash: "script.sh", shell: "script.sh", sh: "script.sh", json: "data.json", sql: "query.sql",
};

export function demoFileName(language: string): string {
  return FILE_NAMES[language.trim().toLowerCase()] ?? "main.txt";
}

const RUN_COMMANDS: Record<string, (file: string) => string> = {
  python: f => `python ${f}`, py: f => `python ${f}`, typescript: f => `npx tsx ${f}`, ts: f => `npx tsx ${f}`,
  bash: f => `bash ${f}`, shell: f => `bash ${f}`, sh: f => `bash ${f}`,
};

// ── Checking a script against its block ──────────────────────────────────────

/**
 * What's wrong with a script for this block, in words a teacher (or the model, on a retry) can act on.
 * Typed ranges must cover every code line once, in order, so the finished video shows the whole block.
 */
export function demoScriptIssues(script: DemoScript, block: CodeBlock): string[] {
  const issues: string[] = [];
  const total = block.lines.length;
  let next = 1;
  script.segments.forEach((seg, i) => {
    if (!seg.lines) return;
    const { from: a, to: b } = seg.lines;
    if (a !== next) issues.push(`Segment ${i + 1} types lines ${a}-${b}, but the next line to type is ${next}.`);
    if (b < a) issues.push(`Segment ${i + 1} ends (line ${b}) before it starts (line ${a}).`);
    if (b > total) issues.push(`Segment ${i + 1} types up to line ${b}, but the code has only ${total} lines.`);
    next = Math.max(next, b + 1);
  });
  if (next <= total) issues.push(`Lines ${next}-${total} are never typed.`);
  const stage = demoStageFor(block.language);
  const lastTyped = script.segments.findLastIndex(seg => seg.lines);
  script.segments.forEach((seg, i) => {
    if (!seg.click) return;
    if (stage !== "html" && stage !== "react") issues.push(`Segment ${i + 1} clicks, but ${block.language} demos have no app to click.`);
    else if (i < lastTyped) issues.push(`Segment ${i + 1} clicks before all the code is typed.`);
  });
  return issues;
}

/** Changes when anything the video shows changes: the code, its titles, or the script. */
export function demoFingerprint(block: CodeBlock, script: DemoScript, lessonTitle: string): string {
  return fnv1a(stableJson({ lessonTitle, title: block.title, language: block.language, lines: block.lines, output: block.output, script }));
}

// ── Status on the lesson page ────────────────────────────────────────────────

/** A render that hasn't called back in this long is treated as failed, so the teacher can retry. */
export const RENDER_TIMEOUT_MS = 20 * 60 * 1000;

export type DemoVideoState = "none" | "script" | "rendering" | "ready" | "outOfDate" | "failed";

export function demoVideoState(dv: DemoVideo | undefined, block: CodeBlock, lessonTitle: string, now = Date.now()): DemoVideoState {
  if (!dv) return "none";
  if (dv.status === "rendering") {
    return dv.startedAt && now - Date.parse(dv.startedAt) > RENDER_TIMEOUT_MS ? "failed" : "rendering";
  }
  if (dv.status === "failed") return "failed";
  if (!dv.fileId) return "script";
  return dv.renderedFingerprint === demoFingerprint(block, dv.script, lessonTitle) ? "ready" : "outOfDate";
}

// ── What the worker records ──────────────────────────────────────────────────

export interface DemoRenderSpec {
  title: string;
  learn: string;
  course?: string;
  lesson: string;
  stage: DemoStage;
  language: string;
  fileName: string;
  segments: { say: string; type?: string; click?: { selector: string; times: number } }[];
  output?: string[];
  runCommand?: string;
}

/** The worker's input: the script with each line range swapped for the code it types. */
export function toRenderSpec(
  block: CodeBlock,
  script: DemoScript,
  ctx: { lessonTitle: string; lessonCode?: string; courseTitle?: string },
): DemoRenderSpec {
  const stage = demoStageFor(block.language);
  const fileName = demoFileName(block.language);
  const run = RUN_COMMANDS[block.language.trim().toLowerCase()];
  return {
    title: block.title,
    learn: script.learn,
    course: ctx.courseTitle,
    lesson: ctx.lessonCode ? `${ctx.lessonCode} ${ctx.lessonTitle}` : ctx.lessonTitle,
    stage,
    language: block.language,
    fileName,
    segments: script.segments.map(seg => ({
      say: seg.say,
      ...(seg.lines ? { type: block.lines.slice(seg.lines.from - 1, seg.lines.to).map(l => `${l}\n`).join("") } : {}),
      ...(seg.click && (stage === "html" || stage === "react") ? { click: seg.click } : {}),
    })),
    ...(stage === "code" && block.output?.length ? { output: block.output, runCommand: run ? run(fileName) : "run" } : {}),
  };
}

// ── A plain script, without AI ───────────────────────────────────────────────

function sentence(t: string): string {
  const x = t.trim();
  return /[.!?]$/.test(x) ? x : `${x}.`;
}

/**
 * A usable script from the block alone: an intro, the code in chunks of up to four lines with the
 * block's "point out" notes as narration, and the expected result. For teachers without an AI key,
 * and a starting point to edit.
 */
export function fallbackDemoScript(block: CodeBlock): DemoScript {
  const total = block.lines.length;
  const chunks: { from: number; to: number }[] = [];
  const size = total <= 4 ? total : Math.ceil(total / Math.ceil(total / 4));
  for (let a = 1; a <= total; a += size) chunks.push({ from: a, to: Math.min(total, a + size - 1) });
  const points = block.pointOut;
  const segments: DemoSegment[] = [
    { say: sentence(`In this demo: ${block.title}`) + (block.caption ? ` ${sentence(block.caption)}` : "") },
    ...chunks.map((lines, i) => ({
      lines,
      say: points[i] ? sentence(points[i]) : i === chunks.length - 1 ? "And we finish the code." : "Let's keep going.",
    })),
  ];
  const extra = points.slice(chunks.length);
  const closing = [
    ...extra.map(sentence),
    block.expectedResult ? `When it works: ${sentence(block.expectedResult)}` : null,
    block.commonTypo ? `Watch out: ${sentence(block.commonTypo)}` : null,
  ].filter(Boolean).join(" ");
  segments.push({ say: closing || "Now try it yourself: type it out, run it, and check that you get the same result." });
  return { learn: sentence(block.caption ?? block.title).slice(0, 160), segments };
}
