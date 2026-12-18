import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { clean, cleanStructured, describePath, newBlock, uniqueId, BLOCK_TYPE_LABELS } from "../editing";
import StructuredEditor from "@/components/structured/StructuredEditor";
import type { Block } from "../schema";

describe("clean", () => {
  it("drops blanks, empty lists and empty objects", () => {
    expect(clean({ a: "", b: ["x", "", "  "], c: [], d: { e: "" }, f: 3, g: false })).toEqual({ b: ["x"], f: 3, g: false });
  });

  it("keeps blank lines inside code, trimming only the ends", () => {
    expect(clean({ lines: ["", "a {", "", "}", ""] })).toEqual({ lines: ["a {", "", "}"] });
  });

  it("keeps table cells in place", () => {
    expect(clean({ columns: ["A", ""], rows: [["1", ""], ["", ""]] })).toEqual({ columns: ["A", ""], rows: [["1", ""]] });
  });
});

describe("cleanStructured", () => {
  it("accepts a form with blank optional fields", () => {
    const r = cleanStructured({
      code: "1.1", prerequisites: "", minutes: 60,
      objectives: [{ id: "obj-1", text: "Write a heading" }],
      blocks: [{ ...newBlock("concept", []), title: "Headings", lead: "", bullets: ["h1 to h6", ""] }],
      lab: { brief: "Build it", minutes: 30, tasks: ["Do it", ""], doneWhen: ["It shows"], materials: [""] },
      quiz: { perLesson: [] },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.blocks?.[0]).toMatchObject({ type: "concept", bullets: ["h1 to h6"] });
      expect(r.value.lab?.materials).toBeUndefined();
      expect(r.value.quiz).toBeUndefined();
      expect(r.value.prerequisites).toBeUndefined();
    }
  });

  it("reports what's missing with readable paths", () => {
    const r = cleanStructured({ blocks: [{ ...newBlock("concept", []), title: "Headings" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map(e => describePath(e.path))).toContain("Teaching block 1 › bullets");
  });

  it("every new block validates once its text is filled in", () => {
    for (const type of Object.keys(BLOCK_TYPE_LABELS) as Block["type"][]) {
      const fill = (v: unknown): unknown =>
        typeof v === "string" ? (v === "" ? "x" : v)
        : Array.isArray(v) ? v.map(fill)
        : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "id" || k === "type" || k === "language" ? x : fill(x)]))
        : v;
      const r = cleanStructured({ blocks: [fill(newBlock(type, []))] });
      expect(r.ok, type).toBe(true);
    }
  });
});

describe("ids and paths", () => {
  it("uniqueId avoids taken ids", () => {
    expect(uniqueId("Code", ["code", "code-2"])).toBe("code-3");
    expect(uniqueId("!!", [])).toBe("item");
  });
  it("describePath names nested items", () => {
    expect(describePath("quiz.perLesson.1.options.0.explanation")).toBe("quiz › Question 2 › Option 1 › explanation");
  });
});

describe("StructuredEditor", () => {
  it("renders every part of a lesson", () => {
    const html = renderToStaticMarkup(
      <StructuredEditor onChange={() => {}} value={{
        blocks: (Object.keys(BLOCK_TYPE_LABELS) as Block["type"][]).map((t, i) => newBlock(t, [`x${i}`])),
        lab: { brief: "Build", minutes: 30, tasks: ["One", { text: "Two", skill: "git" }], doneWhen: ["Done"] },
        quiz: { perLesson: [{ id: "q", stem: "Why?", answerId: "a", options: [{ id: "a", text: "A", explanation: "Because" }] }] },
      }} />,
    );
    for (const s of ["Teaching blocks", "Progress checks", "Troubleshooting", "Lab", "Lesson quiz", "Instructor notes", "Because", "git"]) {
      expect(html).toContain(s);
    }
  });
});
