import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import {
  CourseMapGenerationError,
  buildCourseMapMessage,
  courseMapIssues,
  courseMapSystemPrompt,
  generateCourseMap,
  lessonStub,
  moduleFromMap,
  type CourseMap,
} from "../courseMap";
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

  it("puts the course details and length in the request", () => {
    const msg = buildCourseMapMessage({ ...input, hoursPerWeek: 15, learnerTerm: "Technologist", notes: "Cover forms.", description: "Intro to the web.", sources: "https://developer.mozilla.org" });
    expect(msg).toContain("Course description:\nIntro to the web.");
    expect(msg).toContain("https://developer.mozilla.org");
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

  it("gives up after one repair", async () => {
    const { client } = fakeClient(["not json", "{}"]);
    await expect(generateCourseMap("key", input, client)).rejects.toBeInstanceOf(CourseMapGenerationError);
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
