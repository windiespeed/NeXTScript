import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import {
  courseMapIssues,
  lessonStub,
  mapGaps,
  moduleFromMap,
  moduleWeekRanges,
  overlayMap,
  scaffoldLevelForWeek,
  toStoredModule,
  weekDates,
  weekLabel,
  type CourseMap,
} from "../courseMap";
import { CourseMapGenerationError, buildCourseMapMessage, courseMapSystemPrompt, generateCourseMap } from "../generateCourseMap";
import type { CourseModule } from "@/types/course";
import { lessonCreateSchema } from "@/lib/validation";

const lesson = (code: string) => ({ code, title: `Lesson ${code}`, summary: "Build a page and check it.", minutes: 180 });
const module_ = (week: number, weeks = 1) => ({
  code: `M0${week}`,
  title: `Week ${week} skill`,
  outcome: "By the end of this week, you can build an accessible form.",
  weeks,
  requiredEvidence: "A form in a GitHub repo",
  threshold: "Every checklist item met",
  lessons: [lesson(`${week}.1`), lesson(`${week}.2`)],
});
const MAP: CourseMap = {
  prerequisites: "None",
  courseOutcomes: ["Build a multi-page site", "Publish it on GitHub Pages"],
  modules: [module_(1), module_(2)],
};

function fakeClient(responses: string[]) {
  const calls: Anthropic.MessageStreamParams[] = [];
  const client = {
    messages: {
      stream(params: Anthropic.MessageStreamParams) {
        calls.push(structuredClone(params));
        const t = responses.shift()!;
        return {
          finalMessage: async () => ({
            usage: { input_tokens: 10, output_tokens: 20 },
            stop_reason: "end_turn",
            content: [{ type: "text", text: t, citations: null }],
          }),
        };
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

const input = { courseTitle: "HTML & CSS", weeks: 2, lessonsPerWeek: 2 };

describe("course map rules", () => {
  it("accepts a map whose weeks add up", () => {
    expect(courseMapIssues(MAP, { weeks: 2 })).toEqual([]);
  });

  it("flags weeks that don't add up, a weak outcome and repeated lesson codes", () => {
    const bad: CourseMap = {
      ...MAP,
      modules: [{ ...module_(1), outcome: "Students understand forms." }, { ...module_(1), code: "M02" }],
    };
    const messages = courseMapIssues(bad, { weeks: 3 }).map(i => i.message);
    expect(messages.some(m => m.includes("add up to 2"))).toBe(true);
    expect(messages.some(m => m.includes("By the end of this week"))).toBe(true);
    expect(messages.some(m => m.includes("used twice"))).toBe(true);
  });

  it("accepts the multi-week outcome wording and flags repeated module codes", () => {
    const long: CourseMap = { ...MAP, modules: [{ ...module_(1, 2), outcome: "By the end of these weeks, you can lay out a page with Grid." }, { ...module_(2), code: "M01" }] };
    const messages = courseMapIssues(long, { weeks: 3 }).map(i => i.message);
    expect(messages).toEqual(['Module code "M01" is used twice.']);
  });

  it("puts the course details and length in the request", () => {
    const msg = buildCourseMapMessage({
      ...input, hoursPerWeek: 15, learnerTerm: "Technologist", notes: "Cover forms.",
      description: "Build and publish accessible websites.", sources: "https://developer.mozilla.org",
      existingModules: [{ code: "M01", title: "Your first page" }],
    });
    expect(msg).toContain("Description: Build and publish accessible websites.");
    expect(msg).toContain("https://developer.mozilla.org");
    expect(msg).toContain("- M01 Your first page");
    expect(msg).toContain("2 instructional weeks, 2 lessons per week, about 15 student hours per week");
    expect(msg).toContain('"Technologist"');
    expect(msg).toContain("Cover forms.");
    expect(courseMapSystemPrompt()).toContain("JSON Schema");
  });
});

describe("generateCourseMap", () => {
  it("returns a valid map from the first response", async () => {
    const { client, calls } = fakeClient([JSON.stringify(MAP)]);
    const result = await generateCourseMap("key", input, client);
    expect(result.attempts).toBe(1);
    expect(result.map.modules).toHaveLength(2);
    expect(calls).toHaveLength(1);
  });

  it("asks once for a fix when the weeks don't add up", async () => {
    const short = { ...MAP, modules: [module_(1)] };
    const { client, calls } = fakeClient([JSON.stringify(short), JSON.stringify(MAP)]);
    const result = await generateCourseMap("key", input, client);
    expect(result.attempts).toBe(2);
    const repair = calls[1].messages.at(-1)!.content as string;
    expect(repair).toContain("must add up to exactly 2");
  });

  it("gives up after one repair when the reply never fits the format", async () => {
    const { client } = fakeClient(["not json", "{}"]);
    await expect(generateCourseMap("key", input, client)).rejects.toBeInstanceOf(CourseMapGenerationError);
  });

  it("keeps a draft that still breaks a rule after the repair, with warnings", async () => {
    const short = { ...MAP, modules: [module_(1)] };
    const { client } = fakeClient([JSON.stringify(short), JSON.stringify(short)]);
    const result = await generateCourseMap("key", input, client);
    expect(result.attempts).toBe(2);
    expect(result.map.modules).toHaveLength(1);
    expect(result.warnings[0]).toContain("must add up to exactly 2");
  });

  it("returns no warnings for a draft that passes", async () => {
    const { client } = fakeClient([JSON.stringify(MAP)]);
    expect((await generateCourseMap("key", input, client)).warnings).toEqual([]);
  });
});

describe("applying a map", () => {
  it("makes lesson stubs the lesson create route accepts", () => {
    const stub = lessonStub(lesson("1.1"), "course-1");
    const parsed = lessonCreateSchema.safeParse(stub);
    expect(parsed.success).toBe(true);
    expect(stub.structured).toEqual({ code: "1.1", minutes: 180, reviewStatus: "draft" });
    expect(stub.sections).toEqual({ lessonOverview: "Build a page and check it." });
  });

  it("carries the course map fields onto the module", () => {
    const m = moduleFromMap(module_(3, 2), ["a", "b"]);
    expect(m).toMatchObject({ title: "Week 3 skill", code: "M03", weeks: 2, lessonIds: ["a", "b"], threshold: "Every checklist item met" });
    expect(m.id).toBeTruthy();
  });
});

describe("overlayMap", () => {
  const ids = () => { let n = 0; return () => `new-${++n}`; };

  it("makes every module new, with all lessons planned, on an empty course", () => {
    const laid = overlayMap([], MAP, ids());
    expect(laid.map(m => m.id)).toEqual(["new-1", "new-2"]);
    expect(laid[0].plannedLessons).toHaveLength(2);
    expect(laid[0]).toMatchObject({ code: "M01", outcome: MAP.modules[0].outcome, lessonIds: [] });
  });

  it("adds nothing when the same map is applied again", () => {
    const first = overlayMap([], MAP, ids()).map((m, i) => toStoredModule({ ...m, lessonIds: [`l${i}a`, `l${i}b`] }));
    const again = overlayMap(first, MAP, ids());
    expect(again).toHaveLength(2);
    expect(again.map(m => m.id)).toEqual(first.map(m => m.id));
    expect(again.every(m => m.plannedLessons?.length === 0)).toBe(true);
    expect(again[0].lessonIds).toEqual(["l0a", "l0b"]);
  });

  it("fills a hand-made module without a code at the same position and keeps its lessons", () => {
    const existing: CourseModule[] = [{ id: "a", title: "Module 1", lessonIds: ["x"] }];
    const laid = overlayMap(existing, MAP, ids());
    expect(laid[0]).toMatchObject({ id: "a", code: "M01", title: "Week 1 skill", lessonIds: ["x"], plannedLessons: [] });
    expect(laid[1].id).toBe("new-1");
  });

  it("matches by code before position, and keeps modules the map doesn't mention at the end", () => {
    const existing: CourseModule[] = [
      { id: "b", title: "Two", code: "m02", lessonIds: [] },
      { id: "z", title: "Extra", code: "X1", lessonIds: ["q"] },
    ];
    const laid = overlayMap(existing, MAP, ids());
    expect(laid.map(m => m.id)).toEqual(["new-1", "b", "z"]);
    expect(laid[1].plannedLessons).toHaveLength(2);
    expect(laid[2]).toEqual(existing[1]);
  });
});

describe("course map page helpers", () => {
  it("counts week spans and dates from the start date", () => {
    const ranges = moduleWeekRanges([{}, { weeks: 2 }, {}]);
    expect(ranges).toEqual([{ start: 1, end: 1 }, { start: 2, end: 3 }, { start: 4, end: 4 }]);
    expect(weekLabel(ranges[1])).toBe("Weeks 2–3");
    expect(weekDates("2027-01-14", ranges[0])).toEqual({ from: "2027-01-14", to: "2027-01-20" });
    expect(weekDates("2027-01-14", ranges[1])).toEqual({ from: "2027-01-21", to: "2027-02-03" });
    expect(weekDates("", ranges[0])).toBeNull();
  });

  it("picks the scaffold band in force for a week", () => {
    const bands = [{ fromWeek: 5, level: "medium" as const }, { fromWeek: 1, level: "high" as const }, { fromWeek: 9, level: "low" as const }];
    expect(scaffoldLevelForWeek(bands, 4)).toBe("high");
    expect(scaffoldLevelForWeek(bands, 5)).toBe("medium");
    expect(scaffoldLevelForWeek(bands, 12)).toBe("low");
    expect(scaffoldLevelForWeek(undefined, 3)).toBe("high");
  });

  it("lists what a map still lacks", () => {
    const gaps = mapGaps([{ id: "a", title: "One", lessonIds: [], code: "M01" }, { id: "b", title: "Two", lessonIds: [], code: "m01" }], "");
    const text = gaps.map(g => g.message).join(" | ");
    expect(text).toContain("start date");
    expect(text).toContain("Module 1 also uses the code m01");
    expect(gaps.filter(g => g.module === 0).map(g => g.message)).toEqual([
      "Add the outcome (By the end of this week, you can …).",
      "Add the required evidence.",
      "Add the pass threshold.",
    ]);
  });

  it("stores modules without planned lessons, blanks or the default week span", () => {
    const stored = toStoredModule({ id: "a", title: "T", lessonIds: [], code: " M01 ", outcome: "  ", weeks: 1, plannedLessons: [lesson("1.1")] });
    expect(stored).toEqual({ id: "a", title: "T", lessonIds: [], code: "M01" });
  });
});
