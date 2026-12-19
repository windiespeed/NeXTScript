import { describe, expect, it } from "vitest";
import { publicLessons } from "@/lib/publicLessons";
import type { Lesson } from "@/types/lesson";

const lesson = (id: string, extra: Partial<Lesson> = {}) => ({ id, title: id, released: true, deadline: "2027-01-20", ...extra }) as unknown as Lesson;
const out = (fileId: string) => ({ url: `https://docs.google.com/document/d/${fileId}/edit`, fileId, fingerprint: "f", createdAt: "" });

describe("publicLessons", () => {
  it("lists only released lessons, in course order, without due dates", () => {
    const course = { modules: [{ lessonIds: ["b", "a"] }], lessonIds: ["a", "b", "c"] } as never;
    const list = publicLessons(course, [lesson("a"), lesson("c"), lesson("hidden", { released: false }), lesson("b")]);
    expect(list.map(l => l.id)).toEqual(["b", "a", "c"]);
    expect(list[0]).not.toHaveProperty("deadline");
  });

  it("links a structured lesson's Student Guide and the quiz's responder link", () => {
    const structured = { code: "1.1", minutes: 45 } as unknown as Lesson["structured"];
    const [l] = publicLessons({ modules: [], lessonIds: [] } as never, [lesson("a", { structured, generated: { guide: out("g"), quiz: out("q") } })]);
    expect(l).toMatchObject({ code: "1.1", minutes: 45, guideUrl: out("g").url, quizUrl: "https://docs.google.com/forms/d/q/viewform" });
  });
});
