import { getDb } from "@/lib/firebase";
import { mergeDoc } from "@/lib/firestoreTx";
import type { Lesson } from "@/types/lesson";
import type { DemoVideo } from "@/lib/curriculum/demoVideo";

/**
 * Changes one block's demo video inside a transaction, so a worker callback for one block and a
 * teacher saving another block's narration can't overwrite each other. `change` returns the new
 * record, or null to leave the lesson as it is. Returns the record as saved (or the current one).
 */
export async function updateDemoVideo(
  lessonId: string,
  blockId: string,
  change: (current: DemoVideo | undefined, lesson: Lesson) => DemoVideo | null,
): Promise<DemoVideo | undefined> {
  let saved: DemoVideo | undefined;
  await mergeDoc<Lesson>(getDb().collection("lessons").doc(lessonId), lesson => {
    const current = lesson.demoVideos?.[blockId];
    const next = change(current, lesson);
    saved = next ?? current;
    if (!next) return lesson;
    return { ...lesson, demoVideos: { ...lesson.demoVideos, [blockId]: next } };
  });
  return saved;
}
