import { describe, it, expect } from "vitest";
import { requiredDocs, statusFromDocs, withStatus, docsSummary } from "@/lib/lessonStatus";
import type { Lesson } from "@/types/lesson";
import type { SavedProject } from "@/types/project";

const out = { url: "u", fileId: "f", fingerprint: "x", createdAt: "t" };
const base = { id: "L1" } as Lesson;
const structured = { ...base, structured: {} } as Lesson;
const deck = (extra: Partial<SavedProject> = {}): SavedProject =>
  ({ id: "d", userId: "u", type: "deck", title: "D", url: "https://slides", status: "generated", lessonId: "L1", createdAt: "t", ...extra });
const quiz = (extra: Partial<SavedProject> = {}): SavedProject =>
  ({ id: "q", userId: "u", type: "form", isQuiz: true, title: "Q", url: "https://form", status: "generated", lessonId: "L1", createdAt: "t", ...extra });

describe("lesson status from its documents", () => {
  it("is Draft with nothing made", () => {
    expect(withStatus(structured, []).status).toBe("draft");
    expect(withStatus(base, []).status).toBe("draft");
  });

  it("is In progress with only a deck (the old Done)", () => {
    expect(withStatus(structured, [deck()]).status).toBe("in_progress");
  });

  it("structured: Done needs deck, Student Guide and Lesson Quiz", () => {
    const partial = { ...structured, generated: { guide: out } } as Lesson;
    expect(withStatus(partial, [deck()]).status).toBe("in_progress");
    const full = { ...structured, generated: { guide: out, quiz: out } } as Lesson;
    expect(withStatus(full, [deck()]).status).toBe("done");
  });

  it("prose: Done needs deck, Overview Doc and a quiz (a multi-lesson one counts)", () => {
    const l = { ...base, overviewUrl: "https://doc" } as Lesson;
    expect(withStatus(l, [deck()]).status).toBe("in_progress");
    expect(withStatus(l, [deck(), quiz({ lessonId: undefined, lessonIds: ["L1", "L2"] })]).status).toBe("done");
  });

  it("ignores draft decks and quizzes, earlier deck versions, and other lessons' files", () => {
    const l = { ...base, overviewUrl: "https://doc" } as Lesson;
    const projects = [deck({ status: "draft", url: "" }), deck({ earlierVersion: true }), deck({ lessonId: "L2" }), quiz({ status: "draft", url: "" })];
    expect(requiredDocs(l, projects).filter(d => d.made).map(d => d.key)).toEqual(["overview"]);
  });

  it("counts a new-format deck exported from the lesson itself", () => {
    const l = { ...structured, deck: { renders: [{}] } } as unknown as Lesson;
    expect(requiredDocs(l, [])[0].made).toBe(true);
  });

  it("summarises what's missing", () => {
    const docs = requiredDocs(structured, [deck()]);
    expect(statusFromDocs(docs)).toBe("in_progress");
    expect(docsSummary(docs)).toBe("1 of 3 documents made · missing Student Guide, Lesson Quiz");
  });
});
