import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { store } from "@/lib/store";
import { canAccessLesson } from "@/lib/access";
import { getDb } from "@/lib/firebase";
import { mergeDoc } from "@/lib/firestoreTx";
import { serverError } from "@/lib/apiErrors";
import { DRAFT_PARTS, checkStructured, mergeDraft, type MergeResult } from "@/lib/curriculum/lessonDraft";
import type { Lesson } from "@/types/lesson";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  /** The reviewed draft. Checked in full below, the same way the import script checks a lesson file. */
  draft: z.record(z.string(), z.unknown()),
  /** Parts the lesson already has that the instructor chose to replace. Anything else it has is kept. */
  replace: z.array(z.enum(DRAFT_PARTS)).max(DRAFT_PARTS.length).default([]),
});

/**
 * Saves a reviewed lesson draft. The draft fills the parts the lesson doesn't have yet; a part the
 * lesson already has is replaced only when named in `replace`. The merge runs inside a transaction
 * against the lesson as it is at save time, so content written since the draft was made is kept too.
 * The merged result must pass the same checks as an imported lesson file, or nothing is saved.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user?.email) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    const { id } = await params;
    const lesson = await store.getById(id);
    if (!lesson) return NextResponse.json({ error: "Not found." }, { status: 404 });
    if (!(await canAccessLesson(lesson, session.user.email))) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return NextResponse.json({ error: "Body must be JSON." }, { status: 400 });
    }
    const body = bodySchema.safeParse(raw);
    if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message ?? "Invalid body." }, { status: 400 });

    const draft = checkStructured(body.data.draft);
    if (!draft.structured) return NextResponse.json({ error: "The draft doesn't pass the lesson checks.", errors: draft.errors }, { status: 400 });

    let result: MergeResult | null = null;
    let errors: string[] = [];
    const updated = await mergeDoc<Lesson>(getDb().collection("lessons").doc(id), existing => {
      result = mergeDraft(existing.structured, draft.structured!, body.data.replace);
      const merged = checkStructured(result.structured);
      errors = merged.errors;
      if (errors.length) return existing;
      return { ...existing, structured: merged.structured!, updatedAt: new Date().toISOString() };
    });
    if (!updated) return NextResponse.json({ error: "Not found." }, { status: 404 });
    if (errors.length) return NextResponse.json({ error: "The merged lesson doesn't pass the lesson checks.", errors }, { status: 400 });

    const r = result as MergeResult | null;
    return NextResponse.json({
      lesson: updated,
      filled: r?.filled ?? [],
      replaced: r?.replaced ?? [],
      kept: r?.kept ?? [],
      warnings: checkStructured(updated.structured).warnings,
    });
  } catch (err) {
    return serverError(err, "lesson draft save");
  }
}
