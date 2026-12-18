import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import type { LessonDraftContext } from "../lessonDraft";
import {
  ExerciseDraftError,
  buildExerciseMessage,
  canDraftExercises,
  exerciseSystemPrompt,
  generateExerciseDrafts,
} from "../generateExercises";

const EX = {
  title: "Label the email field",
  description: "Give the email input a visible label.",
  difficulty: "beginner",
  starterCode: "<form><input id=\"email\" type=\"email\"></form>",
  solution: "<form><label for=\"email\">Email</label><input id=\"email\" type=\"email\"></form>",
  tests: [
    { description: "There is a label", code: "assert($('label'), 'Add a label')" },
    { description: "It points at the input", code: "assert($('label[for=\"email\"]'), 'Set for=\"email\"')" },
  ],
  hints: ["Look at the for attribute."],
};

function fakeClient(responses: string[]) {
  const calls: Anthropic.MessageStreamParams[] = [];
  const client = {
    messages: {
      stream(params: Anthropic.MessageStreamParams) {
        calls.push(structuredClone(params));
        const t = responses.shift()!;
        return {
          finalMessage: async () => ({ usage: { input_tokens: 1, output_tokens: 2 }, stop_reason: "end_turn", content: [{ type: "text", text: t, citations: null }] }),
        };
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

describe("exercise drafting", () => {
  it("drafts only languages NeXTBox can run, with that runner's helpers in the prompt", () => {
    expect(canDraftExercises("html-css")).toBe(true);
    expect(canDraftExercises("python")).toBe(false);
    expect(exerciseSystemPrompt("html-css")).toMatch(/css\(selectorOrElement, property\)/);
  });

  it("builds the message from the lesson's objectives, lab and existing exercises", () => {
    const ctx = {
      courseTitle: "HTML & CSS", scaffold: "high",
      lesson: { title: "Forms", code: "2.1" },
      module: { title: "Forms", code: "M02", lessonTitles: ["Forms"] },
    } as unknown as LessonDraftContext;
    const msg = buildExerciseMessage(ctx, {
      objectives: [{ id: "labels", text: "Connect every input to a label" }],
      lab: { brief: "Build a sign-up form.", minutes: 30, tasks: ["Add a form", { text: "Label inputs", skill: "labels" }], doneWhen: ["It works"] },
    }, { count: 3, existingTitles: ["Old one"] });
    expect(msg).toContain("Connect every input to a label");
    expect(msg).toContain("2. Label inputs");
    expect(msg).toContain("- Old one");
    expect(msg).toContain("Write 3 exercises");
    expect(msg).toContain("Support level in this module: high.");
  });

  it("returns drafts, repairing a reply that breaks the schema once", async () => {
    const { client, calls } = fakeClient([JSON.stringify({ exercises: [{ ...EX, tests: [] }] }), JSON.stringify({ exercises: [EX] })]);
    const r = await generateExerciseDrafts("key", "html-css", "msg", {}, client);
    expect(r.exercises[0].title).toBe("Label the email field");
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1].messages.at(-1))).toMatch(/tests/);
  });

  it("gives up after one failed repair", async () => {
    const { client } = fakeClient(["not json", "{}"]);
    await expect(generateExerciseDrafts("key", "html-css", "msg", {}, client)).rejects.toBeInstanceOf(ExerciseDraftError);
  });
});
