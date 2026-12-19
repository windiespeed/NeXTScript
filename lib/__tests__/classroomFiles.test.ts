import { describe, expect, it } from "vitest";
import { classroomFilesFor, formResponderUrl } from "@/lib/classroomFiles";
import { replaceItemsRequests } from "@/lib/google";
import type { Lesson } from "@/types/lesson";

const out = (fileId: string) => ({ url: `https://docs.google.com/x/d/${fileId}/edit`, fileId, fingerprint: "f", createdAt: "" });
const structured = { code: "1.1" } as unknown as Lesson["structured"];

describe("classroomFilesFor", () => {
  it("sends a structured lesson's Student Guide and Lesson Quiz, the quiz as its responder link", () => {
    const files = classroomFilesFor(
      { structured, generated: { guide: out("g1"), quiz: out("q1") }, overviewUrl: "https://docs.google.com/document/d/old/edit" },
      { url: "https://docs.google.com/forms/d/oldq/edit" },
    );
    expect(files).toEqual({ docUrl: out("g1").url, docLabel: "student guide", formUrl: formResponderUrl("q1") });
  });

  it("falls back to the older files where a structured lesson's new file isn't made yet", () => {
    const files = classroomFilesFor({ structured, generated: {}, overviewUrl: "ov" }, { url: "oldq" });
    expect(files).toEqual({ docUrl: "ov", docLabel: "overview doc", formUrl: "oldq" });
  });

  it("keeps the older files for a prose lesson", () => {
    const files = classroomFilesFor({ generated: { guide: out("g1"), quiz: out("q1") }, overviewUrl: "ov" }, undefined);
    expect(files).toEqual({ docUrl: "ov", docLabel: "overview doc", formUrl: undefined });
  });
});

describe("replaceItemsRequests", () => {
  it("deletes every existing item from the last, then adds the new ones", () => {
    const items = [{ createItem: { location: { index: 0 } } }];
    expect(replaceItemsRequests(3, items)).toEqual([
      { deleteItem: { location: { index: 2 } } },
      { deleteItem: { location: { index: 1 } } },
      { deleteItem: { location: { index: 0 } } },
      ...items,
    ]);
  });
});
