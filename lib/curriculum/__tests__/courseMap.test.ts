import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import {
  courseMapIssues,
  formatMinutes,
  lessonStub,
  mapGaps,
  moduleFromMap,
  moduleMinutes,
  overlayMap,
  paceGuide,
  paceSummary,
  realismWarnings,
  suggestPaces,
  scaffoldLevelForModule,
  toStoredModule,
  type CourseMap,
} from "../courseMap";
import { CourseMapGenerationError, buildCourseMapMessage, courseMapSystemPrompt, generateCourseMap } from "../generateCourseMap";
import { CourseMapSchema } from "../courseMap";
import type { CourseModule } from "@/types/course";
import { lessonCreateSchema } from "@/lib/validation";

const lesson = (code: string) => ({ code, title: `Lesson ${code}`, summary: "Build a page and check it.", minutes: 180 });
const module_ = (n: number) => ({
  code: `M0${n}`,
  title: `Skill ${n}`,
  outcome: "By the end of this module, you can build an accessible form.",
  scaffold: "high" as const,
  requiredEvidence: "A form in a GitHub repo",
  threshold: "Every checklist item met",
  lessons: [lesson(`${n}.1`), lesson(`${n}.2`)],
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

const input = { courseTitle: "HTML & CSS", modules: 2, lessonsPerModule: 2 };

describe("course map rules", () => {
  it("accepts a map with the requested number of modules", () => {
    expect(courseMapIssues(MAP, { modules: 2 })).toEqual([]);
    expect(courseMapIssues(MAP, {})).toEqual([]);
  });

  it("has no weeks anywhere in the draft format or the prompt", () => {
    const schema = JSON.stringify(CourseMapSchema.shape.modules.element.shape);
    expect(schema).not.toMatch(/week/i);
    expect(courseMapSystemPrompt()).not.toMatch(/"weeks"|this week|per week/i);
  });

  it("flags the wrong module count, a weak outcome and repeated codes", () => {
    const bad: CourseMap = {
      ...MAP,
      modules: [{ ...module_(1), outcome: "By the end of this week, you can build forms." }, { ...module_(1) }],
    };
    const messages = courseMapIssues(bad, { modules: 3 }).map(i => i.message);
    expect(messages.some(m => m.includes("must have exactly 3"))).toBe(true);
    expect(messages.some(m => m.includes("By the end of this module"))).toBe(true);
    expect(messages.some(m => m.includes('Module code "M01" is used twice'))).toBe(true);
    expect(messages.some(m => m.includes('Lesson code "1.1" is used twice'))).toBe(true);
  });

  it("puts the course details and size in the request", () => {
    const msg = buildCourseMapMessage({
      ...input, totalHours: 12, learnerTerm: "Technologist", notes: "Cover forms.",
      description: "Build and publish accessible websites.", sources: "https://developer.mozilla.org",
      existingModules: [{ code: "M01", title: "Your first page" }],
    });
    expect(msg).toContain("Size: The whole course is about 12 student hours: the lessons' minutes must add up to within 15% of that. Exactly 2 modules. About 2 lessons per module.");
    expect(msg).toContain("Description: Build and publish accessible websites.");
    expect(msg).toContain("https://developer.mozilla.org");
    expect(msg).toContain("- M01 Your first page");
    expect(msg).toContain('"Technologist"');
    expect(msg).toContain("Cover forms.");
    expect(buildCourseMapMessage({ courseTitle: "X" })).toContain("Choose the number of modules the subject needs");
    expect(buildCourseMapMessage({ courseTitle: "X", totalHours: 60 })).toContain(
      "Size: The whole course is about 60 student hours: the lessons' minutes must add up to within 15% of that. Choose the number of modules and lessons that fits that time",
    );
  });

  it("checks the lessons add up to the course length", () => {
    // MAP is 2 modules × 2 lessons × 180 min = 12 h
    expect(courseMapIssues(MAP, { totalHours: 12 })).toEqual([]);
    expect(courseMapIssues(MAP, { totalHours: 13.5 })).toEqual([]);
    expect(courseMapIssues(MAP, { totalHours: 20 }).map(i => i.message)).toEqual([
      "The lessons add up to 12 hours; the course should total about 20 hours. Add or lengthen lessons to get within 15%.",
    ]);
    expect(courseMapIssues(MAP, { totalHours: 8 })[0].message).toContain("Cut or shorten lessons");
  });

  it("asks once for a fix when the draft doesn't fit the course length", async () => {
    const { client, calls } = fakeClient([JSON.stringify(MAP), JSON.stringify(MAP)]);
    const result = await generateCourseMap("key", { courseTitle: "HTML & CSS", totalHours: 40 }, client);
    expect(calls[1].messages.at(-1)!.content as string).toContain("should total about 40 hours");
    expect(result.warnings[0]).toContain("should total about 40 hours");
  });
});

describe("generateCourseMap", () => {
  it("returns a valid map from the first response", async () => {
    const { client, calls } = fakeClient([JSON.stringify(MAP)]);
    const result = await generateCourseMap("key", input, client);
    expect(result.attempts).toBe(1);
    expect(result.warnings).toEqual([]);
    expect(result.map.modules).toHaveLength(2);
    expect(calls).toHaveLength(1);
  });

  it("asks once for a fix when the module count is wrong", async () => {
    const short = { ...MAP, modules: [module_(1)] };
    const { client, calls } = fakeClient([JSON.stringify(short), JSON.stringify(MAP)]);
    const result = await generateCourseMap("key", input, client);
    expect(result.attempts).toBe(2);
    expect(calls[1].messages.at(-1)!.content as string).toContain("must have exactly 2");
  });

  it("gives up after one repair when the reply never fits the format", async () => {
    const { client } = fakeClient(["not json", "{}"]);
    await expect(generateCourseMap("key", input, client)).rejects.toBeInstanceOf(CourseMapGenerationError);
  });

  it("keeps a draft that still breaks a rule after the repair, with warnings", async () => {
    const short = { ...MAP, modules: [module_(1)] };
    const { client } = fakeClient([JSON.stringify(short), JSON.stringify(short)]);
    const result = await generateCourseMap("key", input, client);
    expect(result.map.modules).toHaveLength(1);
    expect(result.warnings[0]).toContain("must have exactly 2");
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
    const m = moduleFromMap({ ...module_(3), scaffold: "low" }, ["a", "b"]);
    expect(m).toMatchObject({ title: "Skill 3", code: "M03", scaffold: "low", lessonIds: ["a", "b"], threshold: "Every checklist item met" });
    expect(m).not.toHaveProperty("weeks");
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
    expect(laid[0]).toMatchObject({ id: "a", code: "M01", title: "Skill 1", lessonIds: ["x"], plannedLessons: [] });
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
  it("inherits the support level from the module before", () => {
    const mods = [{}, { scaffold: "medium" as const }, {}, { scaffold: "low" as const }];
    expect([0, 1, 2, 3].map(i => scaffoldLevelForModule(mods, i))).toEqual(["high", "medium", "medium", "low"]);
    expect(scaffoldLevelForModule(mods, -1)).toBe("high");
  });

  it("adds up a module's time from saved and planned lessons", () => {
    const m = { id: "a", title: "A", lessonIds: ["x", "y", "gone"], plannedLessons: [lesson("1.3")] };
    expect(moduleMinutes(m, { x: { structured: { minutes: 60 } }, y: {} })).toBe(240);
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(450)).toBe("7.5 h");
  });

  it("turns module time into a pace guide", () => {
    // 6 h, 6 h, 12 h at 10 hours a week
    expect(paceGuide([360, 360, 720], 10)).toEqual([
      { cumulativeHours: 6, byWeek: 1 },
      { cumulativeHours: 12, byWeek: 2 },
      { cumulativeHours: 24, byWeek: 3 },
    ]);
    expect(paceGuide([360], null)).toEqual([]);
    expect(paceSummary([360, 360, 720], 10)).toBe("About 24 hours in all. At 10 hours a week, that's about 3 weeks, or about 1.3 modules a week.");
    expect(paceSummary([600, 600], 5)).toBe("About 20 hours in all. At 5 hours a week, that's about 4 weeks, or about 1 module every 2 weeks.");
    expect(paceSummary([600], null)).toBe("About 10 hours in all.");
    expect(paceSummary([], 10)).toBeNull();
  });

  it("lists what a map still lacks", () => {
    const gaps = mapGaps([{ id: "a", title: "One", lessonIds: [], code: "M01" }, { id: "b", title: "Two", lessonIds: [], code: "m01" }]);
    expect(gaps.map(g => g.message).join(" | ")).toContain("Module 1 also uses the code m01");
    expect(gaps.filter(g => g.module === 0).map(g => g.message)).toEqual([
      "Add the outcome (By the end of this module, you can …).",
      "Add the required evidence.",
      "Add the pass threshold.",
    ]);
  });

  it("stores modules without planned lessons or blanks", () => {
    const stored = toStoredModule({ id: "a", title: "T", lessonIds: [], code: " M01 ", outcome: "  ", plannedLessons: [lesson("1.1")] });
    expect(stored).toEqual({ id: "a", title: "T", lessonIds: [], code: "M01" });
  });
});

describe("realismWarnings", () => {
  const msgs = (w: { message: string }[]) => w.map(x => x.message);
  let n = 0;
  const mod = (code: string, minutes: (number | null)[]) => ({
    code: `M0${code}`,
    lessons: minutes.map((m, i) => ({ code: `${code}.${i + 1}`, title: `Lesson ${++n}`, minutes: m })),
  });

  it("is quiet for a sensible plan", () => {
    expect(realismWarnings({ modules: [mod("1", [90, 120]), mod("2", [90, 120]), mod("3", [120, 120])], paceHoursPerWeek: 8, targetWeeks: 2 })).toEqual([]);
  });

  it("says which lesson to split, merge or time", () => {
    const w = realismWarnings({ modules: [mod("2", [60, 300, 10, null])] });
    expect(w.every(x => x.module === 0)).toBe(true);
    expect(msgs(w)).toEqual([
      "Lesson 2.2 (5 h) is too long for one sitting. Split it into 2 lessons of about 2.5 h each.",
      "Lesson 2.3 (10 min) is short for Learn, Practice and Demonstrate. Merge it into 2.2, or add practice to bring it to at least 20 min.",
      "2.4 has no time estimate, so this module's hours and the pace guide are too low. Add a time to it.",
    ]);
  });

  it("names the lessons to move out of an oversized module", () => {
    const w = realismWarnings({ modules: [mod("1", [120]), mod("2", [120]), mod("3", [120, 120, 120, 120, 120, 120])] });
    expect(w).toEqual([{ module: 2, message: "About 12 h, more than twice the typical module (2 h). Move 3.2–3.6 (about 10 h) to a new module, leaving M03 at about 2 h." }]);
  });

  it("gives the pace, weeks or cut that would meet the target", () => {
    // 30 h of work, 5 h a week, target 4 weeks
    const w = realismWarnings({ modules: [mod("1", [180, 180, 180]), mod("2", [180, 180, 180]), mod("3", [180, 180, 180]), mod("4", [180])], paceHoursPerWeek: 5, targetWeeks: 4 });
    expect(msgs(w)).toEqual(["At 5 h/week the course takes about 6 weeks, not 4. Raise the pace to 8 h/week, allow 6 weeks, or cut about 10 h of content (about 4 lessons)."]);
  });

  it("flags an unrealistic weekly load with a workable alternative", () => {
    expect(msgs(realismWarnings({ modules: [mod("1", [240, 240, 240, 240, 240])], paceHoursPerWeek: 40 }))[0]).toBe(
      "The pace guide assumes 40 study hours a week, more than most self-paced students manage. At 15 hours a week the course takes about 2 weeks.",
    );
    expect(msgs(realismWarnings({ modules: [mod("1", [240, 240, 240, 240, 240])], targetWeeks: 0.5 as number }))[0]).toContain("Allow about 2 weeks (15 h/week)");
  });
});

describe("suggestPaces", () => {
  it("offers common weekly study times for a map with no pace", () => {
    expect(suggestPaces(60 * 60)).toEqual([
      { hoursPerWeek: 5, weeks: 12 },
      { hoursPerWeek: 10, weeks: 6 },
      { hoursPerWeek: 15, weeks: 4 },
    ]);
  });
  it("keeps the instructor's weekly hours when set, and offers nothing for an empty map", () => {
    expect(suggestPaces(61 * 60, 8)).toEqual([{ hoursPerWeek: 8, weeks: 8 }]);
    expect(suggestPaces(0)).toEqual([]);
  });
});
