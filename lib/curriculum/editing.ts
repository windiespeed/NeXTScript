/**
 * Helpers for editing a lesson's structured content field by field (app/lessons/[id]/content).
 *
 * Client-safe. The form keeps blank inputs as "" so fields don't jump around while typing;
 * cleanStructured() turns the form's value back into what the schema expects before saving.
 */
import { StructuredLessonSchema, type Block, type StructuredLesson } from "./schema";

/** Code keeps its blank lines in the middle; only blank lines at the start and end go. */
const CODE_KEYS = new Set(["lines", "output", "code"]);

/** Drops blank strings, blank lines in string lists, empty arrays and empty objects, recursively. */
export function clean(value: unknown, key?: string): unknown {
  if (typeof value === "string") return value.trim() === "" ? undefined : value;
  if (Array.isArray(value)) {
    if (key && CODE_KEYS.has(key) && value.every(v => typeof v === "string")) {
      const lines = [...(value as string[])];
      while (lines.length && !lines[0].trim()) lines.shift();
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      return lines.length ? lines : undefined;
    }
    // Table rows are positional: a blank cell stays "" so columns don't shift.
    if (key === "rows" && value.every(Array.isArray)) {
      const rows = (value as unknown[][]).map(r => r.map(c => (typeof c === "string" ? c : ""))).filter(r => r.some(c => c.trim()));
      return rows.length ? rows : undefined;
    }
    if (key === "columns" && value.every(v => typeof v === "string")) {
      return (value as string[]).some(c => c.trim()) ? value : undefined;
    }
    const items = value.map(v => clean(v)).filter(v => v !== undefined);
    return items.length ? items : undefined;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const c = clean(v, k);
      if (c !== undefined) out[k] = c;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value;
}

export interface FieldError { path: string; message: string }

/** Cleans the form's value and checks it against the schema. */
export function cleanStructured(draft: unknown):
  | { ok: true; value: StructuredLesson }
  | { ok: false; errors: FieldError[] } {
  const cleaned = clean(draft) ?? {};
  const result = StructuredLessonSchema.safeParse(cleaned);
  if (result.success) return { ok: true, value: result.data };
  return {
    ok: false,
    errors: result.error.issues.map(i => ({ path: i.path.join("."), message: i.message })),
  };
}

/** A readable name for a schema path, e.g. "blocks.2.bullets" → "Teaching block 3 › bullets". */
export function describePath(path: string): string {
  const names: Record<string, string> = {
    objectives: "Objective", blocks: "Teaching block", progressChecks: "Progress check",
    troubleshooting: "Troubleshooting row", perLesson: "Question", spacedReview: "Review question",
    options: "Option", tasks: "Task", rubric: "Rubric row", cards: "Card", steps: "Step", pairs: "Pair",
  };
  const parts = path.split(".");
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const next = parts[i + 1];
    if (names[p] && next !== undefined && /^\d+$/.test(next)) {
      out.push(`${names[p]} ${Number(next) + 1}`);
      i++;
    } else if (!/^\d+$/.test(p)) {
      out.push(p);
    }
  }
  return out.join(" › ") || "Lesson";
}

/** An id like `base`, `base-2`, ... that isn't taken. */
export function uniqueId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "item";
  if (!used.has(slug)) return slug;
  for (let n = 2; ; n++) if (!used.has(`${slug}-${n}`)) return `${slug}-${n}`;
}

export const BLOCK_TYPE_LABELS: Record<Block["type"], string> = {
  concept: "Concept (bullets)",
  code: "Code example",
  compare: "Compare two options",
  cards: "Cards",
  steps: "Steps",
  table: "Table",
  pitfalls: "Wrong vs right",
  callout: "Callout (one idea)",
};

/** A blank block of the given type, with the fields its form shows. */
export function newBlock(type: Block["type"], takenIds: Iterable<string>): Record<string, unknown> {
  const id = uniqueId(type, takenIds);
  switch (type) {
    case "concept": return { id, type, title: "", lead: "", bullets: [""] };
    case "code": return { id, type, title: "", language: "html", lines: [""], pointOut: [""] };
    case "compare": return { id, type, title: "", left: { heading: "", points: [""] }, right: { heading: "", points: [""] } };
    case "cards": return { id, type, title: "", cards: [{ heading: "", body: "" }, { heading: "", body: "" }] };
    case "steps": return { id, type, title: "", steps: [{ title: "", detail: "" }, { title: "", detail: "" }] };
    case "table": return { id, type, title: "", columns: ["", ""], rows: [["", ""]] };
    case "pitfalls": return { id, type, title: "", pairs: [{ wrong: "", right: "" }] };
    case "callout": return { id, type, heading: "", body: "" };
  }
}
