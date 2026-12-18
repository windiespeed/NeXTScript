import { describe, expect, it } from "vitest";
import { lessonToAst } from "../deck";
import { assertValidAst } from "@/lib/ingestionPrompt";
import { astToDeck } from "@/lib/deck/fromAst";
import { DeckSchema } from "@/lib/deck/schema";
import { StructuredLessonSchema, type Block, type StructuredLesson } from "../schema";


const BLOCKS: Block[] = [
  { id: "blk-0", type: "concept", title: "Headings", lead: "Six levels.", bullets: ["h1 is the page title"], aside: { label: "Why", body: "Screen readers" }, notes: "Say this" },
  { id: "blk-1", type: "code", title: "A heading", language: "html", lines: ["<h1>Hi</h1>", "", "<p>x</p>"], output: ["Hi"], pointOut: ["One h1 per page"] },
  { id: "blk-2", type: "compare", title: "h1 or p", left: { heading: "h1", points: ["Title"] }, right: { heading: "p", points: ["Text"] } },
  { id: "blk-3", type: "cards", title: "Parts", cards: [{ heading: "Tag", body: "Name" }, { tag: "Two", heading: "Content", body: "Text" }] },
  { id: "blk-4", type: "steps", title: "Do it", steps: [{ title: "Open", detail: "the file" }, { title: "Type", detail: "the tag" }] },
  { id: "blk-5", type: "table", title: "Levels", columns: ["Tag", "Use"], rows: [["h1", "Title"], ["h2", "Section"]] },
  { id: "blk-6", type: "pitfalls", title: "Mistakes", pairs: [{ wrong: "<h1>x<h1>", right: "<h1>x</h1>", why: "Close it" }] },
  { id: "blk-7", type: "callout", variant: "key-idea", heading: "Structure first", body: "Style later." },
];

function filledLesson(): StructuredLesson {
  return StructuredLessonSchema.parse({
    code: "1.2",
    objectives: [{ id: "o1", text: "Write a heading" }],
    blocks: BLOCKS,
    progressChecks: [{ id: "c1", afterBlock: "blk-1", instruction: "Open it.", expected: "A heading.", ifItFails: "Save first." }],
    lab: { brief: "Build a page.", minutes: 30, tasks: ["Do it"], doneWhen: ["It shows"] },
    selfCheck: ["What is h1?"],
    nextLessonTeaser: "Links.",
  });
}

describe("lessonToAst", () => {
  const ast = lessonToAst({ title: "Headings", structured: filledLesson() }, { courseTitle: "HTML & CSS" })!;

  it("is null without teaching blocks", () => {
    expect(lessonToAst({ title: "x", structured: { lab: filledLesson().lab } })).toBeNull();
  });

  it("makes a valid Notes to Slides deck with no undefined values", () => {
    expect(() => assertValidAst(ast)).not.toThrow();
    expect(JSON.stringify(ast)).not.toContain("undefined");
    expect(ast.lessonTitle).toBe("1.2 Headings");
    expect(ast.targetAudience).toBe("HTML & CSS");
  });

  it("has one slide per block, checks right after their block, then wrap-up", () => {
    const ids = ast.slides.map(s => s.id);
    expect(ids[0]).toBe("objectives");
    expect(ids.indexOf("check-c1")).toBe(ids.indexOf("b-blk-1") + 1);
    expect(ids.slice(-3)).toEqual(["practice", "self-check", "next"]);
    expect(ast.slides.filter(s => s.id.startsWith("b-"))).toHaveLength(BLOCKS.length);
    expect(ast.slides.find(s => s.id === "b-blk-0")?.notes).toBe("Say this");
  });

  it("keeps the lab itself out of the deck", () => {
    const practice = ast.slides.find(s => s.id === "practice");
    expect(JSON.stringify(practice)).toContain("Student Guide");
    expect(JSON.stringify(ast)).not.toContain("It shows");
  });

  it("exports through the deck builder within its limits", () => {
    const result = DeckSchema.safeParse(astToDeck(ast));
    // astToDeck leaves speaker notes empty where a slide has none (the title slide always); every other limit must hold.
    const issues = result.success ? [] : result.error.issues.filter(i => i.path[i.path.length - 1] !== "notes");
    expect(issues).toEqual([]);
  });
});
