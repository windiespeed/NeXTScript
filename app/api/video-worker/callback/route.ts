import { NextResponse } from "next/server";
import { z } from "zod";
import { isFromVideoWorker } from "@/lib/videoWorker";
import { updateDemoVideo } from "@/lib/demoVideoStore";
import { serverError } from "@/lib/apiErrors";
import type { DemoVideo } from "@/lib/curriculum/demoVideo";

export const dynamic = "force-dynamic";

const driveId = z.string().regex(/^[A-Za-z0-9_-]{10,200}$/);

const bodySchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    jobId: z.string().min(1).max(100),
    lessonId: z.string().min(1).max(200),
    blockId: z.string().min(1).max(64),
    videoFileId: driveId,
    thumbnailFileId: driveId,
    durationSec: z.number().min(0).max(3600).optional(),
  }),
  z.object({
    status: z.literal("failed"),
    jobId: z.string().min(1).max(100),
    lessonId: z.string().min(1).max(200),
    blockId: z.string().min(1).max(64),
    error: z.string().max(1000).optional(),
  }),
]);

/**
 * The video worker reports a finished (or failed) render here. Authenticated by the shared secret,
 * not a user session. Only the render the lesson is waiting on (same jobId) is recorded, so a late
 * report from an older render can't overwrite a newer one.
 */
export async function POST(req: Request) {
  try {
    if (!isFromVideoWorker(req.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    let json: unknown;
    try { json = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: "Invalid report." }, { status: 400 });
    const r = parsed.data;
    const now = new Date().toISOString();

    let matched = false;
    await updateDemoVideo(r.lessonId, r.blockId, current => {
      if (!current || current.jobId !== r.jobId) return null;
      matched = true;
      const next: DemoVideo = r.status === "ready"
        ? {
            ...current,
            status: "ready",
            fileId: r.videoFileId,
            url: `https://drive.google.com/file/d/${r.videoFileId}/view`,
            thumbnailUrl: `https://drive.google.com/file/d/${r.thumbnailFileId}/view`,
            durationSec: r.durationSec !== undefined ? Math.round(r.durationSec) : undefined,
            renderedFingerprint: current.renderingFingerprint,
            renderedAt: now,
            error: undefined,
            updatedAt: now,
          }
        : { ...current, status: "failed", error: r.error ?? "The video couldn't be made.", updatedAt: now };
      return JSON.parse(JSON.stringify(next)) as DemoVideo;
    });
    return NextResponse.json({ ok: true, recorded: matched });
  } catch (err) {
    return serverError(err, "video worker callback");
  }
}
