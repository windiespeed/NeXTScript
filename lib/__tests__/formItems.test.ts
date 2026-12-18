import { describe, expect, it } from "vitest";
import { formItemsFor, oneLine } from "@/lib/google";
import { questionsToForm } from "@/lib/curriculum/derive";

/** Every string Forms shows on one line, from a createItem request. */
function singleLineTexts(item: any): string[] {
  const q = item.createItem.item.questionItem.question;
  return [
    item.createItem.item.title,
    ...(q.choiceQuestion?.options ?? []).map((o: { value: string }) => o.value),
    ...(q.grading?.correctAnswers.answers ?? []).map((a: { value: string }) => a.value),
    q.grading?.whenRight?.text, q.grading?.whenWrong?.text,
  ].filter((t): t is string => typeof t === "string");
}

describe("formItemsFor", () => {
  const structured = questionsToForm([{
    id: "q1", stem: "What does this print?", code: ["let x = 1;", "console.log(x);"], answerId: "a",
    options: [
      { id: "a", text: "1", explanation: "x holds 1." },
      { id: "b", text: "x", explanation: "It prints the value,\nnot the name." },
      { id: "c", text: "undefined", explanation: "x was assigned." },
    ],
  }]);

  it("never sends a newline in titles, options, answers or feedback", () => {
    const pasted = [{ id: "p", type: "multiple_choice" as const, text: "Line one\nline two", options: ["A\nB", "C"], correctAnswer: "A\nB", required: true }];
    for (const item of formItemsFor([...structured, ...pasted])) {
      for (const t of singleLineTexts(item)) expect(t).not.toMatch(/[\r\n]/);
    }
  });

  it("puts code after the stem in the description, keeping its lines", () => {
    const item = formItemsFor(structured)[0].createItem.item;
    expect(item.title).toBe("What does this print?");
    expect(item.description).toBe("let x = 1;\nconsole.log(x);");
  });

  it("keeps the correct answer matching its option, with one-line feedback", () => {
    const pasted = [{ id: "p", type: "multiple_choice" as const, text: "Pick", options: ["A\nB", "C"], correctAnswer: "A\nB", required: true }];
    const q = formItemsFor(pasted)[0].createItem.item.questionItem.question;
    expect(q.grading.correctAnswers.answers[0].value).toBe("A B");
    expect(q.choiceQuestion.options.map((o: { value: string }) => o.value)).toContain("A B");
    const s = formItemsFor(structured)[0].createItem.item.questionItem.question.grading;
    expect(s.whenWrong.text).toBe("x: It prints the value, not the name. · undefined: x was assigned.");
  });

  it("oneLine collapses line breaks and surrounding space", () => {
    expect(oneLine("  a \n\n  b\r\nc ")).toBe("a b c");
  });
});
