import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import type { Course } from "@/types/course";
import type { Lesson } from "@/types/lesson";
import type { StructuredLesson } from "../schema";
import {
  LessonDraftSchema,
  checkStructured,
  courseLessonOrder,
  draftIssues,
  draftToLessonFile,
  fadeLevel,
  lessonDraftContext,
  mergeDraft,
  pendingFrom,
  presentParts,
  type LessonDraft,
} from "../lessonDraft";
import { LessonDraftError, buildLessonDraftMessage, generateLessonDraft, lessonDraftSystemPrompt } from "../generateLesson";
import { checkLessonFile } from "../lessonFile";

const q = (id: string, objectiveRef?: string) => ({
  id,
  stem: `Question ${id}?`,
  options: [
    { id: "a", text: "Right", explanation: "Because it is." },
    { id: "b", text: "Wrong", explanation: "Because it isn't." },
    { id: "c", text: "Also wrong", explanation: "Common mix-up." },
  ],
  answerId: "a",
  ...(objectiveRef ? { objectiveRef } : {}),
});

/** A complete draft as the model would return it. */
const DRAFT: LessonDraft = {
  minutes: 120,
  objectives: [
    { id: "labels", text: "Connect every input to a visible label" },
    { id: "types", text: "Pick the input type that matches the data" },
    { id: "submit", text: "Explain what happens when a form submits" },
  ],
  blocks: [
    { id: "why", type: "concept", title: "Why forms matter", bullets: ["Forms are how users talk back"] },
    { id: "label-code", type: "code", title: "A labelled input", language: "html", lines: ['<label for="e">Email</label>', '<input id="e">'], pointOut: ["for matches id"] },
    { id: "rule", type: "callout", heading: "Every input gets a label" },
  ],
  progressChecks: [{ id: "click", afterBlock: "label-code", instruction: "Click the label.", expected: "The cursor jumps in.", ifItFails: "Match for and id." }],
  troubleshooting: [
    { symptom: "Label click does nothing", cause: "for and id differ", fix: "Make them identical." },
    { symptom: "Page reloads", cause: "No action", fix: "Expected.", notActuallyBroken: true },
    { symptom: "Arrows on phone field", cause: "type=number", fix: "Use type=tel." },
  ],
  lab: {
    brief: "Build an accessible contact form.",
    minutes: 60,
    materials: ["Your portfolio repo"],
    tasks: ["Add contact.html", { text: "Commit and push.", skill: "git-commit-push" }],
    doneWhen: ["Every input passes the click test"],
    sample: "A three-field form where each label focuses its input.",
    submitTo: "Repo link in Google Classroom",
    rubric: [
      { id: "lab-labels", text: "Every input has a label", check: "manual", objectiveRef: "labels" },
      { id: "lab-types", text: "Inputs use matching types", check: "manual", objectiveRef: "types" },
    ],
  },
  quiz: { perLesson: [q("q1", "labels"), q("q2", "types"), q("q3", "submit")], spacedReview: [q("r1"), q("r2")] },
  selfCheck: ["What connects a label to its input?"],
  nextLessonTeaser: "Next you style the form.",
  instructorNotes: { facilitation: "Start with a broken form.", liveDemo: ["Remove the for attribute"], commonStucks: ["Mismatched ids"] },
};

function lesson(id: string, title: string, structured?: StructuredLesson, extra: Partial<Lesson> = {}): Lesson {
  return { id, title, courseId: "c1", structured, sections: {}, ...extra } as unknown as Lesson;
}

const COURSE = {
  id: "c1",
  title: "HTML & CSS",
  description: "Build and publish accessible websites.",
  lessonIds: ["l1", "l2", "l3", "loose"],
  settings: { scaffoldBands: [{ fromWeek: 1, level: "high" }, { fromWeek: 2, level: "medium" }], fadeDefault: { full: 1, brief: 1 }, learnerTerm: "Technologist", instructorTerm: "NeXTPert" },
  modules: [
    { id: "m1", title: "Your first page", code: "M01", outcome: "By the end of this week, you can publish a page.", requiredEvidence: "A live page", threshold: "Every checklist item met", lessonIds: ["l1"] },
    { id: "m2", title: "Forms", code: "M02", outcome: "By the end of this week, you can build an accessible form.", requiredEvidence: "A contact form", threshold: "Every checklist item met", lessonIds: ["l2", "l3"] },
  ],
} as unknown as Course;

const L1 = lesson("l1", "Hello HTML", {
  code: "1.1",
  minutes: 90,
  objectives: [{ id: "page", text: "Write a valid page" }],
  lab: { brief: "b", minutes: 30, tasks: [{ text: "Commit", skill: "git-commit-push" }, { text: "Validate", skill: "validate" }], doneWhen: ["x"] },
});
const L2 = lesson("l2", "Labels", { code: "2.1", minutes: 120 }, { sections: { lessonOverview: "Label every input." } });
const L3 = lesson("l3", "Input types", { code: "2.2", minutes: 90 });
const LOOSE = lesson("loose", "Extra");
const LESSONS = [L3, LOOSE, L1, L2];

describe("draft shape", () => {
  it("accepts a complete draft and requires every self-paced part", () => {
    expect(LessonDraftSchema.safeParse(DRAFT).success).toBe(true);
    const { troubleshooting: _t, ...noTrouble } = DRAFT;
    expect(LessonDraftSchema.safeParse(noTrouble).success).toBe(false);
    const noSample = { ...DRAFT, lab: { ...DRAFT.lab, sample: undefined } };
    expect(LessonDraftSchema.safeParse(noSample).success).toBe(false);
  });

  it("passes the import script's checks once the lesson's code is added", () => {
    const file = draftToLessonFile({ title: "Labels", structured: { code: "2.1" } }, "M02", { ...DRAFT, code: "2.1" });
    const checked = checkLessonFile("2.1.json", file);
    expect(checked.ok).toBe(true);
    expect(checked.ok && checked.value.warnings).toEqual([]);
  });

  it("the system prompt carries the draft's JSON Schema", () => {
    expect(lessonDraftSystemPrompt()).toContain('"progressChecks"');
    expect(lessonDraftSystemPrompt()).toContain("explanation");
  });
});

describe("context", () => {
  it("orders lessons by module, then loose lessons", () => {
    expect(courseLessonOrder(COURSE)).toEqual(["l1", "l2", "l3", "loose"]);
  });

  it("collects module, week, scaffold, neighbours and skill fade for a lesson", () => {
    const ctx = lessonDraftContext(COURSE, LESSONS, "l2");
    expect(ctx.module?.code).toBe("M02");
    expect(ctx.module?.lessonTitles).toEqual(["Labels", "Input types"]);
    expect(ctx.scaffold).toBe("medium");
    expect(ctx.lesson).toEqual({ code: "2.1", title: "Labels", summary: "Label every input.", minutes: 120 });
    expect(ctx.previous).toEqual({ code: "1.1", title: "Hello HTML", objectives: ["Write a valid page"] });
    expect(ctx.next?.title).toBe("Input types");
    expect(ctx.skillUses).toEqual([{ id: "git-commit-push", uses: 1 }, { id: "validate", uses: 1 }]);
    expect(ctx.existing).toEqual({});
  });

  it("uses unsaved drafts from the same run for the previous lesson and skill counts", () => {
    const pending = [pendingFrom("l2", DRAFT)];
    const ctx = lessonDraftContext(COURSE, LESSONS, "l3", { pending });
    expect(ctx.previous?.objectives).toEqual(DRAFT.objectives.map(o => o.text));
    expect(ctx.skillUses).toEqual([{ id: "git-commit-push", uses: 2 }, { id: "validate", uses: 1 }]);
  });

  it("puts the module, fade levels and kept parts in the request", () => {
    const withObjectives = lesson("l2", "Labels", { code: "2.1", minutes: 120, objectives: DRAFT.objectives });
    const ctx = lessonDraftContext(COURSE, [L1, withObjectives, L3], "l2");
    const msg = buildLessonDraftMessage(ctx, "Use a pizza order form.");
    expect(msg).toContain('Module M02 "Forms".');
    expect(msg).not.toMatch(/\bWeeks? \d/);
    expect(msg).toContain("Pass rule: Every checklist item met");
    expect(msg).toContain("2. Input types");
    expect(msg).toContain("Support level in this module: medium.");
    expect(msg).toContain("git-commit-push: used 1 time → brief");
    expect(msg).toContain('"Technologist"');
    expect(msg).toContain('"labels"');
    expect(msg).toContain("pizza order form");
  });

  it("knows the first lesson has nothing to review", () => {
    const ctx = lessonDraftContext(COURSE, LESSONS, "l1");
    expect(ctx.previous).toBeUndefined();
    expect(ctx.scaffold).toBe("high");
    expect(buildLessonDraftMessage(ctx)).toContain("no spaced-review questions");
  });

  it("fades a skill from full to brief to named", () => {
    const fade = { full: 2, brief: 1 };
    expect([0, 1, 2, 3].map(n => fadeLevel(n, fade))).toEqual(["full", "full", "brief", "named"]);
  });
});

describe("draft rules", () => {
  const ctx = { lesson: { title: "Labels", minutes: 120 }, previous: { title: "Hello HTML", objectives: [] } };

  it("passes a complete draft", () => {
    expect(draftIssues(DRAFT, ctx)).toEqual([]);
  });

  it("flags an oversized lab, missing review questions and unchecked objectives", () => {
    const bad: StructuredLesson = {
      ...DRAFT,
      lab: { ...DRAFT.lab, minutes: 200 },
      quiz: { perLesson: [q("q1", "labels")], spacedReview: [] },
    };
    const messages = draftIssues(bad, ctx).map(i => i.message);
    expect(messages.some(m => m.includes("200 minutes"))).toBe(true);
    expect(messages.some(m => m.includes("spaced-review"))).toBe(true);
    expect(messages.filter(m => m.includes("isn't checked")).length).toBe(1); // "submit"; "types" is in the rubric
  });

  it("wants no review questions in the first lesson", () => {
    expect(draftIssues(DRAFT, { lesson: ctx.lesson }).map(i => i.path)).toEqual(["quiz.spacedReview"]);
  });
});

describe("checks and saving", () => {
  it("refuses unknown keys instead of dropping them", () => {
    const check = checkStructured({ ...DRAFT, objectivs: [] });
    expect(check.structured).toBeNull();
    expect(check.errors[0]).toContain("objectivs");
  });

  it("fills only what a lesson lacks unless told to replace", () => {
    const existing: StructuredLesson = { code: "2.1", minutes: 90, reviewStatus: "published", objectives: [{ id: "mine", text: "My own objective" }] };
    const kept = mergeDraft(existing, { ...DRAFT, code: "x" });
    expect(kept.structured.objectives).toEqual(existing.objectives);
    expect(kept.structured.code).toBe("2.1");
    expect(kept.structured.minutes).toBe(90);
    expect(kept.structured.blocks).toEqual(DRAFT.blocks);
    expect(kept.structured.reviewStatus).toBe("draft");
    expect(kept.kept).toEqual(["objectives"]);
    expect(kept.replaced).toEqual([]);
    expect(kept.filled).toContain("lab");

    const swapped = mergeDraft(existing, DRAFT, ["objectives"]);
    expect(swapped.structured.objectives).toEqual(DRAFT.objectives);
    expect(swapped.replaced).toEqual(["objectives"]);
  });

  it("changes nothing when every part is kept", () => {
    const full: StructuredLesson = { ...DRAFT, code: "2.1", reviewStatus: "reviewed" };
    const r = mergeDraft(full, DRAFT);
    expect(r.filled).toEqual([]);
    expect(r.structured).toEqual(full);
    expect(presentParts(full)).toEqual(r.kept);
  });
});

function fakeClient(responses: string[]) {
  const calls: Anthropic.MessageStreamParams[] = [];
  const client = {
    messages: {
      stream(params: Anthropic.MessageStreamParams) {
        calls.push(structuredClone(params));
        const t = responses.shift()!;
        return {
          finalMessage: async () => ({ usage: { input_tokens: 10, output_tokens: 20 }, stop_reason: "end_turn", content: [{ type: "text", text: t, citations: null }] }),
        };
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

describe("generateLessonDraft", () => {
  const ctx = lessonDraftContext(COURSE, LESSONS, "l2");

  it("returns a passing draft with the lesson's code and minutes", async () => {
    const { client, calls } = fakeClient([JSON.stringify({ ...DRAFT, minutes: 45 })]);
    const r = await generateLessonDraft("key", ctx, {}, client);
    expect(r.attempts).toBe(1);
    expect(r.warnings).toEqual([]);
    expect(r.draft.code).toBe("2.1");
    expect(r.draft.minutes).toBe(120);
    expect(r.draft.reviewStatus).toBe("draft");
    expect(calls).toHaveLength(1);
  });

  it("repairs a draft that breaks a rule", async () => {
    const broken = { ...DRAFT, progressChecks: [{ ...DRAFT.progressChecks[0], afterBlock: "nope" }] };
    const { client, calls } = fakeClient([JSON.stringify(broken), JSON.stringify(DRAFT)]);
    const r = await generateLessonDraft("key", ctx, {}, client);
    expect(r.attempts).toBe(2);
    const repair = calls[1].messages[2].content as string;
    expect(repair).toContain('"nope"');
  });

  it("returns a still-imperfect draft with warnings after the retry", async () => {
    const thin = { ...DRAFT, quiz: { perLesson: DRAFT.quiz.perLesson } };
    const { client } = fakeClient([JSON.stringify(thin), JSON.stringify(thin)]);
    const r = await generateLessonDraft("key", ctx, {}, client);
    expect(r.warnings.some(w => w.includes("spaced-review"))).toBe(true);
  });

  it("gives up on a reply that never fits the format", async () => {
    const { client } = fakeClient(["not json", "{}"]);
    await expect(generateLessonDraft("key", ctx, {}, client)).rejects.toBeInstanceOf(LessonDraftError);
  });
});
